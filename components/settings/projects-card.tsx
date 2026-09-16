"use client";

import * as React from "react";
import {
  readStoredDefaultProject,
  writeStoredDefaultProject,
} from "@/components/shared/project-default";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusBanner } from "@/components/shared/status-banner";

const NO_DEFAULT = "__no_default__";

/** Settings → Projects: pick which project Veben opens by default when there
 *  is no last-selected project yet (Settings plan §4). */
export function ProjectsCard({
  projects,
}: {
  projects: { id: string; name: string }[];
}) {
  const [selected, setSelected] = React.useState<string>(NO_DEFAULT);
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    const stored = readStoredDefaultProject();
    setSelected(stored && projects.some((p) => p.id === stored) ? stored : NO_DEFAULT);
    // Listed projects are stable during the component's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = projects.find((p) => p.id === selected) ?? null;

  function handleChange(id: string | null) {
    const next = id === NO_DEFAULT || id === null ? null : id;
    setSelected(id ?? NO_DEFAULT);
    writeStoredDefaultProject(next);
    setSaved(true);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-medium">Default project</CardTitle>
        <CardDescription>
          Choose which project Veben opens by default when you have not selected a project yet.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {saved ? <StatusBanner tone="success">Default project updated.</StatusBanner> : null}
        <div className="space-y-2">
          <Select value={selected} onValueChange={handleChange}>
            <SelectTrigger id="default-project" className="w-72" aria-label="Default project">
              <SelectValue placeholder="Select a project">{current?.name}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_DEFAULT}>No default project</SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            When you open Blueprint, Drift, As-Built, or History and have not selected a project
            recently, Veben opens your default project instead of showing the picker.
          </p>
        </div>
      </CardContent>
      {!projects.length ? (
        <CardFooter>
          <p className="text-sm text-muted-foreground">
            Create a project first, then come back to set a default.
          </p>
        </CardFooter>
      ) : null}
    </Card>
  );
}