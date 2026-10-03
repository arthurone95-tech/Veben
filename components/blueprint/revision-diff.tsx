import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { GitCompareIcon } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { projectHref } from "@/lib/utils/project-paths";
import type { getRevisionAction } from "@/lib/actions/blueprint";

type RevisionRow = NonNullable<Awaited<ReturnType<typeof getRevisionAction>>>;

/**
 * Why the True North intent changed, as recorded when a Blueprint was replaced.
 *
 * Project identity comes from the URL, so this renders the diff itself and
 * nothing about which project is selected.
 */
export function RevisionDiff({
  projectId,
  revisionRow,
}: {
  projectId: string;
  revisionRow: RevisionRow | null;
}) {
  if (!revisionRow) {
    return (
      <div className="space-y-3">
        <h1 className="font-sans text-lg font-semibold tracking-tight">Revision Diff</h1>
        <EmptyState
          icon={<GitCompareIcon className="size-6" />}
          title="Revision not found"
          description="The revision you opened could not be found for this project."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-sans text-lg font-semibold tracking-tight">Revision Diff</h1>
        <a
          href={projectHref(projectId, "blueprint/revisions")}
          className="text-sm font-medium underline underline-offset-2"
        >
          All revisions
        </a>
      </div>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-lg font-medium">Why the True North intent changed</CardTitle>
            <Badge variant="outline">{new Date(revisionRow.createdAt).toLocaleString()}</Badge>
          </div>
          <CardDescription>
            Changes archived when the previous Blueprint was replaced. Long lines wrap;
            scroll each side vertically to compare long content.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-base leading-relaxed text-foreground">{revisionRow.reason}</p>
        </CardContent>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="flex min-w-0 flex-col">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Previous Blueprint
            </p>
            <Badge variant="outline">Archived</Badge>
          </div>
          <div
            className={cn(
              "markdown-body h-[28rem] overflow-y-auto overflow-x-hidden rounded-lg border border-border bg-background/50 px-5 py-4 lg:h-[calc(100vh-19rem)]",
            )}
          >
            {revisionRow.previousContent ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                {revisionRow.previousContent}
              </ReactMarkdown>
            ) : (
              <p className="text-sm text-muted-foreground">
                No previous content (this was the initial Blueprint).
              </p>
            )}
          </div>
        </section>

        <section className="flex min-w-0 flex-col">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              New Blueprint
            </p>
            <Badge variant="outline">Current</Badge>
          </div>
          <div
            className={cn(
              "markdown-body h-[28rem] overflow-y-auto overflow-x-hidden rounded-lg border border-border bg-background/50 px-5 py-4 lg:h-[calc(100vh-19rem)]",
            )}
          >
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
              {revisionRow.newContent}
            </ReactMarkdown>
          </div>
        </section>
      </div>
    </div>
  );
}