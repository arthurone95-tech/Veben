"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Compact workspace switcher used in the projects page header. */
export function WorkspaceSwitcherInline({
  workspaces,
  value,
  onChange,
}: {
  workspaces: { id: string; name: string }[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const current = workspaces.find((w) => w.id === value) ?? null;
  return (
    <Select value={current?.id ?? ""} onValueChange={(v) => v && v !== "none" && onChange(v)}>
      <SelectTrigger className="w-52" aria-label="Switch workspace">
        <SelectValue placeholder="Select workspace">{current?.name}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {workspaces.map((w) => (
          <SelectItem key={w.id} value={w.id}>
            {w.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}