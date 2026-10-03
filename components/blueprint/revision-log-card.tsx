"use client";

import { useRouter } from "next/navigation";
import { Maximize2Icon } from "lucide-react";
import type { BlueprintRevision } from "@/lib/actions/blueprint";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { projectHref } from "@/lib/utils/project-paths";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/** Immutable change history for a project's Blueprint (docs/15 §2.2). Used on
 *  the Blueprint page (compact, `tall` false) and the dedicated
 *  /blueprint/revisions page (`tall` true). When `expandHref` is set, a
 *  maximize affordance is shown at the container's bottom-right. */
export function RevisionLogCard({
  revisions,
  projectId,
  tall = false,
  expandHref,
}: {
  revisions: BlueprintRevision[];
  projectId: string;
  tall?: boolean;
  expandHref?: string;
}) {
  const router = useRouter();

  function openDiff(revisionId: string) {
    router.push(`${projectHref(projectId, "blueprint/diff")}?revision=${encodeURIComponent(revisionId)}`);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-medium">Revision Log</CardTitle>
        <CardDescription>
          Immutable record of every change to the True North.
          {revisions.length > 0 ? ` ${revisions.length} total.` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {revisions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No revisions yet.</p>
        ) : (
          <div
            className={
              (tall ? "max-h-[calc(100vh-18rem)]" : "max-h-[26rem]") +
              " overflow-y-auto rounded-md " +
              "[&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent " +
              "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border"
            }
            style={{ scrollbarColor: "hsl(var(--border)) transparent", scrollbarWidth: "thin" }}
          >
            <Table className="table-fixed">
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  <TableHead className="w-[55%]">Reason</TableHead>
                  <TableHead className="w-[25%]">Changed</TableHead>
                  <TableHead className="w-[20%] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {revisions.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-0">
                      <button
                        type="button"
                        onClick={() => openDiff(r.id)}
                        title={r.reason}
                        className="block w-full cursor-pointer truncate text-left underline-offset-2 hover:text-foreground hover:underline"
                      >
                        {r.reason}
                      </button>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs leading-tight text-muted-foreground">
                      <span className="block">
                        {new Date(r.createdAt).toLocaleDateString(undefined, {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                      <span className="block">
                        {new Date(r.createdAt).toLocaleTimeString(undefined, {
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => openDiff(r.id)}>
                        View diff
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {expandHref ? (
          <div className="mt-1 flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              nativeButton={false}
              render={<a href={expandHref} />}
              className="px-2"
              aria-label="View all revisions"
              title="View all revisions"
            >
              <Maximize2Icon className="size-4" />
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}