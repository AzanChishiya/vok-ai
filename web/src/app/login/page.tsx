import AuthForm from "@/components/AuthForm";
import { ToastProvider } from "@/components/ui";

export const metadata = { title: "Sign in — VOK.AI" };

export default function LoginPage() {
  return (
    <ToastProvider>
      <AuthForm mode="login" />
    </ToastProvider>
  );
}
