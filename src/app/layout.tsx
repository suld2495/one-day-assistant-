import type { Metadata } from "next";
import localFont from "next/font/local";
import { PlannerShell } from "@/components/Planner";
import { Provider } from "@/components/Provider";
import "react-day-picker/style.css";
import "./globals.css";
import "./workspace.css";
const pretendard = localFont({
  src: "../../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2",
  display: "swap",
  variable: "--haru-font",
});
export const metadata: Metadata = {
  title: "하루비서 · HaruFlow",
  manifest: "/manifest.json",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  description: "오늘과 이번 주의 일정을 한눈에 정리하는 개인 일정 비서",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={pretendard.variable}>
      <body>
        <Provider>
          <PlannerShell>{children}</PlannerShell>
        </Provider>
      </body>
    </html>
  );
}
