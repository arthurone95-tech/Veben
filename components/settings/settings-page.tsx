import { ProfileCard, type ProfileData } from "@/components/settings/profile-card";
import { AppearanceCard } from "@/components/settings/appearance-card";
import { WorkspaceCard, type WorkspaceInfo } from "@/components/settings/workspace-card";
import { ProjectsCard } from "@/components/settings/projects-card";
import { SecurityCard } from "@/components/settings/security-card";
import { DataPrivacyCard } from "@/components/settings/data-privacy-card";
import { AboutVebenCard } from "@/components/settings/about-veben-card";

/**
 * Settings destination (protected by the dashboard layout). Sections are delivered
 * one at a time per the Settings plan; Account, Appearance, Security, Workspace,
 * Projects, Data & Privacy, and About Veben are now delivered sections.
 */
export function SettingsPage({
  profile,
  workspace,
  projects,
  hasPassword = true,
}: {
  profile: ProfileData;
  workspace: WorkspaceInfo | null;
  projects: { id: string; name: string }[];
  hasPassword?: boolean;
}) {
  return (
    <div className="space-y-6">
      <h1 className="font-sans text-2xl font-semibold tracking-tight">Settings</h1>
      <section className="space-y-3">
        <h2 className="font-sans text-lg font-semibold tracking-tight">Account</h2>
        <ProfileCard profile={profile} />
      </section>
      <section className="space-y-3">
        <h2 className="font-sans text-lg font-semibold tracking-tight">Appearance</h2>
        <AppearanceCard />
      </section>
      <section className="space-y-3">
        <h2 className="font-sans text-lg font-semibold tracking-tight">Security</h2>
        <SecurityCard hasPassword={hasPassword} provider={profile.provider} />
      </section>
      {workspace ? (
        <section className="space-y-3">
          <h2 className="font-sans text-lg font-semibold tracking-tight">Workspace</h2>
          <WorkspaceCard workspace={workspace} />
        </section>
      ) : null}
      {workspace ? (
        <section className="space-y-3">
          <h2 className="font-sans text-lg font-semibold tracking-tight">Projects</h2>
          <ProjectsCard projects={projects} />
        </section>
      ) : null}
      <section className="space-y-3">
        <h2 className="font-sans text-lg font-semibold tracking-tight">Data & Privacy</h2>
        <DataPrivacyCard />
      </section>
      <section className="space-y-3">
        <h2 className="font-sans text-lg font-semibold tracking-tight">About Veben</h2>
        <AboutVebenCard />
      </section>
    </div>
  );
}