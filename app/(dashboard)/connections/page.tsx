import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { getConnectionAction } from "@/lib/actions/sync";
import { ConnectionsPage } from "@/components/connections/connections-page";

export default async function ConnectionsRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string }>;
}) {
  const { ws } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId =
    ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/connections");

  const connection = workspaceId ? await getConnectionAction(workspaceId) : null;

  return (
    <ConnectionsPage
      workspaces={workspaces.map((w) => ({ id: w.id, name: w.name }))}
      workspaceId={workspaceId}
      connection={connection}
    />
  );
}