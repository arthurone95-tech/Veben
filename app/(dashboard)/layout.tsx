import { redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { AppShell } from "@/components/dashboard/app-shell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getUser();
  if (!user) redirect("/login");

  const workspaceId = await listWorkspacesAction().then((workspaces) => workspaces[0]?.id ?? null);

  return (
    <AppShell workspaceId={workspaceId} userEmail={user.email ?? ""}>
      {children}
    </AppShell>
  );
}