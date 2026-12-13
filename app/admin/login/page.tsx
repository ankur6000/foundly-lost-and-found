import { AuthForm } from "@/components/auth-form";

export const metadata = { title: "Administrator sign in · Foundly" };

export default function AdminLoginPage() {
  return <AuthForm mode="login" adminMode />;
}
