import { redirect, notFound } from "next/navigation";
import { Planner } from "@/components/Planner";
export default async function Page({
  params,
}: {
  params: Promise<{ path?: string[] }>;
}) {
  const { path } = await params;
  if (!path) redirect("/today");
  const route = path.join("/");
  if (
    ![
      "today",
      "week",
      "tasks",
      "settings",
      "settings/favorites",
      "settings/recurring",
    ].includes(route) &&
    !/^timer\/[0-9a-f-]{36}$/.test(route)
  )
    notFound();
  return <Planner />;
}
