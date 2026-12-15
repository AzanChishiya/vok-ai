import AuthForm from "@/components/AuthForm";
import { ToastProvider } from "@/components/ui";

export const metadata = { title: "Create account — VOK.AI" };

export default function SignupPage() {
  return (
    <ToastProvider>
      <AuthForm mode="signup" />
    </ToastProvider>
  );
}
