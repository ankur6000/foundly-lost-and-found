import { redirect } from "next/navigation";
import { UserDashboard } from "@/components/dashboards";
import { getAuthUser } from "@/lib/auth";

export const metadata = { title: "My dashboard · Foundly" };

export default async function DashboardPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");
  if (user.role === "ADMIN") redirect("/admin");
  return <UserDashboard />;
}
