import { SettingsIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";

/** Minimal Phase 4 Settings destination (protected by the dashboard layout). */
export function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="font-sans text-2xl font-semibold tracking-tight">Settings</h1>
      <p className="text-sm text-muted-foreground">
        Settings are coming in a later phase.
Account and workspace preferences will be available here as Veben evolves.
      </p>
      <EmptyState
        icon={<SettingsIcon className="size-5" />}
        title="Settings arrive in a later phase"
        description="Billing and subscription options live under Upgrade to Pro in the sidebar."
      />
    </div>
  );
}