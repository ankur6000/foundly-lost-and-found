import { redirect } from "next/navigation";
import { AdminDashboard } from "@/components/dashboards";
import { getAuthUser } from "@/lib/auth";

export const metadata = { title: "Admin console · Foundly" };

export default async function AdminPage() {
  const user = await getAuthUser();
  if (!user) redirect("/admin/login");
  if (user.role !== "ADMIN") redirect("/dashboard");
  return <AdminDashboard />;
}
