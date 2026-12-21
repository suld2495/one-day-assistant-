"use client";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast, Toaster } from "sonner";
import { cloud, read, write, type Snapshot } from "@/lib/repository";
import { refreshAutomatic } from "@/lib/capture";
import { type Data } from "@/lib/model";
import { LoadingScreen } from "./LoadingScreen";

export type Change = (draft: Data) => void;
const Context = createContext<{
  data: Data;
  draftKey: string;
  change: (f: Change, prepared?: boolean) => Promise<boolean>;
} | null>(null);
export function usePlanner() {
  const c = useContext(Context);
  if (!c) throw Error("Planner not ready");
  return c;
}
function Session({ children }: { children: ReactNode }) {
  const qc = useQueryClient(),
    queue = useRef(Promise.resolve()),
    [ready, setReady] = useState(!cloud),
    [user, setUser] = useState(""),
    [email, setEmail] = useState("");
  useEffect(() => {
    if (!cloud) return;
    const { data } = cloud.auth.onAuthStateChange((_, session) => {
      setUser(session?.user.id || "");
      setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const queryKey = ["planner", user];
  const query = useQuery({
    queryKey,
    queryFn: read,
    enabled: ready && (!cloud || !!user),
    networkMode: cloud ? "online" : "always",
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: "always",
    refetchInterval: cloud ? 30000 : 8000,
    refetchOnReconnect: "always",
  });
  useEffect(() => {
    const invalidate = () => {
      void queue.current.then(() =>
        qc.invalidateQueries({ queryKey: ["planner", user] }),
      );
    };
    const channel =
      cloud && user
        ? cloud
            .channel("planner-" + user)
            .on(
              "postgres_changes",
              {
                event: "*",
                schema: "public",
                table: "user_settings",
                filter: "user_id=eq." + user,
              },
              invalidate,
            )
            .subscribe()
        : null;
    return () => {
      if (channel) void cloud?.removeChannel(channel);
    };
  }, [qc, user]);
  function change(f: Change, prepared = false) {
    const op = queue.current.then(async () => {
      const prev = qc.getQueryData<Snapshot>(queryKey);
      if (!prev) return false;
      const data = structuredClone(prev.data);
      try {
        f(data);
        if (!prepared) refreshAutomatic(data, new Date());
        await qc.cancelQueries({ queryKey });
        qc.setQueryData(queryKey, { ...prev, data });
        qc.setQueryData(queryKey, await write(prev, data));
        return true;
      } catch (e) {
        qc.setQueryData(queryKey, prev);
        toast.error(
          e instanceof Error
            ? e.message
            : "저장할 수 없어요. 다시 시도해 주세요.",
        );
        await qc.invalidateQueries({ queryKey });
        return false;
      }
    });
    queue.current = op.then(() => {});
    return op;
  }
  if (ready && cloud && !user)
    return (
      <main className="login card">
        <h1>하루비서</h1>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await cloud!.auth.signInWithOtp({
              email,
              options: { emailRedirectTo: location.origin + "/today" },
            });
            toast(
              r.error
                ? r.error.message
                : "이메일에서 로그인 링크를 확인해 주세요.",
            );
          }}
        >
          <label>
            이메일
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <button className="primary">로그인 링크 받기</button>
        </form>
      </main>
    );
  if (query.error && !query.data)
    return (
      <main className="login card">
        <h2>일정을 불러올 수 없어요</h2>
        <p>{query.error.message}</p>
        <button onClick={() => query.refetch()}>다시 시도</button>
      </main>
    );
  if (!query.data) return <LoadingScreen />;
  return (
    <Context.Provider
      value={{
        data: query.data.data,
        change,
        draftKey: "haru.draft." + (user || "local"),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function Provider({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Session>{children}</Session>
      <Toaster
        position="bottom-center"
        visibleToasts={1}
        mobileOffset={{
          top: 68,
          bottom: "calc(151px + env(safe-area-inset-bottom))",
        }}
        richColors
      />
    </QueryClientProvider>
  );
}
