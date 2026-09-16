import { redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { SettingsPage } from "@/components/settings/settings-page";

export default async function SettingsRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string }>;
}) {
  const user = await getUser();
  if (!user) redirect("/login");

  const { ws } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspace =
    (ws && workspaces.find((w) => w.id === ws)) || workspaces[0] || null;

  const projects = workspace ? await listProjectsAction(workspace.id) : [];

  const profile = {
    name: (user.user_metadata?.full_name as string) || "",
    email: user.email ?? "",
    avatarUrl: (user.user_metadata?.avatar_url as string) || null,
    createdAt: user.created_at ?? "",
    provider: (user.app_metadata?.provider as string) || (user.identities?.[0]?.provider as string) || "unknown",
  };
  const hasPassword = (user.identities ?? []).some((i) => i.provider === "email");

  return (
    <SettingsPage
      profile={profile}
      hasPassword={hasPassword}
      workspace={
        workspace
          ? {
              id: workspace.id,
              name: workspace.name,
              createdAt: workspace.createdAt,
              ownerEmail: profile.email,
            }
          : null
      }
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
    />
  );
}