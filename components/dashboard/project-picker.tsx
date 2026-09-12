"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";

/** Project selector used by Blueprint / Drift / As-Built / History pages (scope = selected workspace). */
export function ProjectPicker({
  projects,
  value,
  basePath,
}: {
  projects: { id: string; name: string }[];
  value: string | null;
  basePath: "/blueprint" | "/drift" | "/as-built" | "/history";
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const current = projects.find((p) => p.id === value) ?? null;
  return (
    <div className="flex items-center gap-3">
      <Label htmlFor="project-picker" className="shrink-0 text-sm text-muted-foreground">
        Project
      </Label>
      <Select
        value={current ? value : undefined}
        onValueChange={(id) => {
          if (!id) return;
          const params = new URLSearchParams(searchParams.toString());
          params.set("project", id);
          router.push(`${basePath}?${params.toString()}`);
        }}
      >
        <SelectTrigger id="project-picker" className="w-64" aria-label="Select project">
          <SelectValue placeholder="Select a project">{current?.name}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {projects.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}