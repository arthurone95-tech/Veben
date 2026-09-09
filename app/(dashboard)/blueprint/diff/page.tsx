import { redirect } from "next/navigation";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { ArrowLeftIcon, GitCompareIcon } from "lucide-react";
import { cn } from "cn";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { getRevisionAction } from "@/lib/actions/blueprint";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { ProjectPicker } from "@/components/dashboard/project-picker";

// The app's current thin vertical scrollbar treatment (same as the Revision
// Log and previous diff dialog): slim webkit thumb over a transparent track,
// plus the Firefox thin colorized variant.
const SCROLLBAR =
  "[&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent " +
  "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border";

const SCROLLBAR_STYLE: React.CSSProperties = {
  scrollbarColor: "hsl(var(--border)) transparent",
  scrollbarWidth: "thin",
};

export default async function RevisionDiffRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string; revision?: string }>;
}) {
  const { ws, project, revision } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId =
    ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/blueprint/diff");

  const projects = workspaceId ? await listProjectsAction(workspaceId) : [];
  const projectId = project && projects.some((p) => p.id === project) ? project : null;
  const projectName = projects.find((p) => p.id === projectId)?.name ?? null;
  const revisionRow = projectId && revision ? await getRevisionAction(projectId, revision) : null;

  if (!workspaceId) {
    return (
      <EmptyState
        icon={<GitCompareIcon className="size-6" />}
        title="No workspace yet"
        description="Create a workspace and a project before comparing Blueprint revisions."
      />
    );
  }

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/blueprint?project=${projectId ?? ""}`} />}>
          <ArrowLeftIcon />
          Back to Blueprint
        </Button>
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Revision Diff</h1>
        {projectName ? <Badge variant="outline">{projectName}</Badge> : null}
      </div>
      <ProjectPicker projects={projects.map((p) => ({ id: p.id, name: p.name }))} value={projectId} basePath="/blueprint" />
    </div>
  );

  return (
    <div className="space-y-6">
      {header}

      {!projectId ? (
        <EmptyState
          icon={<GitCompareIcon className="size-6" />}
          title="Select a project"
          description="Choose a project to view its revision differences."
        />
      ) : !revisionRow ? (
        <EmptyState
          icon={<GitCompareIcon className="size-6" />}
          title="Revision not found"
          description="The revision you opened could not be found for this project."
          action={
            <Button variant="outline" nativeButton={false} render={<Link href={`/blueprint?project=${projectId}`} />}>
              <ArrowLeftIcon />
              Back to Blueprint
            </Button>
          }
        />
      ) : (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-lg font-medium">Why the True North intent changed</CardTitle>
                <Badge variant="outline">{new Date(revisionRow.createdAt).toLocaleString()}</Badge>
              </div>
              <CardDescription>
                Changes archived when the previous Blueprint was replaced. Scroll each side
                independently to compare long content.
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
                  "markdown-body h-[28rem] overflow-y-auto rounded-lg border border-border bg-background/50 px-5 py-4 lg:h-[calc(100vh-19rem)]",
                  SCROLLBAR,
                )}
                style={SCROLLBAR_STYLE}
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
                  "markdown-body h-[28rem] overflow-y-auto rounded-lg border border-border bg-background/50 px-5 py-4 lg:h-[calc(100vh-19rem)]",
                  SCROLLBAR,
                )}
                style={SCROLLBAR_STYLE}
              >
                <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                  {revisionRow.newContent}
                </ReactMarkdown>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}