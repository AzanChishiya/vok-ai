import AppShell from "@/components/AppShell";
import { ToastProvider } from "@/components/ui";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <AppShell>{children}</AppShell>
    </ToastProvider>
  );
}
