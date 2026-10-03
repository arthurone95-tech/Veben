import { redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { getDashboardShellContext } from "@/lib/utils/dashboard-shell-context";
import { AppShell } from "@/components/dashboard/app-shell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getUser();
  if (!user) redirect("/login");

  const shell = await getDashboardShellContext();

  return (
    <AppShell
      workspaceId={shell.workspaceId}
      activeProjectId={shell.activeProjectId}
      projects={shell.projects}
      userEmail={user.email ?? ""}
    >
      {children}
    </AppShell>
  );
}