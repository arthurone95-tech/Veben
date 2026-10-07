"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { projectHref, withProjectInPath } from "@/lib/utils/project-paths";

/** `usePathname` is null for the brief window before hydration settles. */
function usePathnameSafe(): string {
  return usePathname() ?? "";
}

/**
 * The one place the active project can be changed.
 *
 * Selecting a project rewrites only the project segment of the current URL, so
 * the section underneath it is preserved: `Drift → Project A` becomes
 * `Drift → Project B` rather than dropping the user back to the project
 * directory. Query parameters ride along unchanged, which keeps a selected
 * inspection or revision attached to the new project.
 *
 * The project lives in the path rather than in component state, so there is no
 * second copy of it to fall out of step with the URL.
 */
export function ProjectSwitcher({
  projects,
  projectId,
  className,
}: {
  projects: { id: string; name: string }[];
  projectId: string;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathnameSafe();
  const searchParams = useSearchParams();
  const [pending, startTransition] = React.useTransition();

  const current = projects.find((p) => p.id === projectId) ?? null;

  function select(nextId: string | null) {
    if (!nextId || nextId === projectId) return;
    const nextPath = pathname ? withProjectInPath(pathname, nextId) : projectHref(nextId);
    const query = searchParams.toString();
    startTransition(() => {
      router.push(query ? `${nextPath}?${query}` : nextPath);
    });
  }

  return (
    <Select value={projectId} onValueChange={select} disabled={pending}>
      <SelectTrigger
        className={className ?? "w-64"}
        aria-label="Current project"
        data-pending={pending ? "true" : undefined}
      >
        <SelectValue placeholder="Select a project">
          {current?.name ?? "Select a project"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {projects.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Convenience link to the project directory, for the "no project" state. */
export function ChooseProjectLink({ className }: { className?: string }) {
  return (
    <Link href="/projects" className={className}>
      Choose a project
    </Link>
  );
}