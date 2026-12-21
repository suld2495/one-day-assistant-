import { redirect, notFound } from "next/navigation";
import { Planner } from "@/components/Planner";
import { plannerRoutes } from "@/lib/planner-routes";

export function generateStaticParams() {
  return plannerRoutes.map((route) => ({ path: route.split("/") }));
}

export default async function Page({
  params,
}: {
  params: Promise<{ path?: string[] }>;
}) {
  const { path } = await params;
  if (!path) redirect("/today");
  const route = path.join("/");
  if (route === "tomorrow") redirect("/upcoming");
  if (!plannerRoutes.includes(route) && !/^timer\/[0-9a-f-]{36}$/.test(route))
    notFound();
  return <Planner />;
}
