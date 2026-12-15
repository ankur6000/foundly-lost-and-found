import { AuthForm } from "@/components/auth-form";

export const metadata = { title: "Sign in or create account · Foundly" };

export default function AccountPage() {
  return <AuthForm mode="login" />;
}
