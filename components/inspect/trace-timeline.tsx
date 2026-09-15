import type { TraceItem, TraceNode } from "@/lib/engine/trace";
import { Badge } from "@/components/ui/badge";

export type TraceReasoning = { text: string; attachedAt: string } | null;

const STATUS_DOT: Record<TraceNode["status"], string> = {
  ok: "var(--on-track)",
  warning: "var(--deviation)",
  empty: "var(--muted-foreground)",
  info: "var(--muted-foreground)",
};

const PROMPT_EVIDENCE_LABEL = "Prompt evidence";

/** Items for the Reason/Evidence node: prompt evidence lives inside the node,
 *  not as a separate concept. Attached reasoning replaces the
 *  "No prompt evidence captured." placeholder. */
function reasonEvidenceItems(node: TraceNode, reasoning: TraceReasoning): TraceItem[] {
  const items = node.items ?? [];
  const placeholder: TraceItem = { label: PROMPT_EVIDENCE_LABEL, value: "No prompt evidence captured." };
  const index = items.findIndex((i) => i.label === PROMPT_EVIDENCE_LABEL);
  if (reasoning) {
    const attached: TraceItem = { label: PROMPT_EVIDENCE_LABEL, value: reasoning.text };
    if (index >= 0) {
      const copy = [...items];
      copy[index] = attached;
      return copy;
    }
    return [...items, attached];
  }
  if (index >= 0) return items;
  return [...items, placeholder];
}

function renderItems(items?: TraceItem[] | null) {
  if (!items || items.length === 0) return null;
  return (
    <ul className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-2.5">
      {items.map((item, i) => {
        const isPatch = item.value.startsWith("```diff");
        return (
          <li key={`${i}`} className="text-xs">
            <span className="font-medium text-foreground/80">{item.label}: </span>
            {item.href ? (
              <a
                href={item.href}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2 hover:text-primary"
              >
                {item.value}
              </a>
            ) : isPatch ? (
              <pre className="mt-1 max-h-40 overflow-y-auto overflow-x-hidden break-words rounded-md bg-muted/60 p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap text-foreground/80">
                {item.value.slice("```diff\n".length, item.value.length - "\n```".length)}
              </pre>
            ) : (
              <span className="text-foreground/70">{item.value}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Vertical causal trace: Intent → Reason/Evidence → Code → Deployment → Runtime
 *  Error (docs/15 §3.3). Rendered both inside the inspect dialog and on the
 *  dedicated inspect page. */
export function TraceTimeline({
  nodes,
  reasoning,
}: {
  nodes: TraceNode[];
  reasoning?: TraceReasoning;
}) {
  return (
    <ol className="space-y-0">
      {nodes.map((node, index) => (
        <li key={node.key} className="relative flex gap-3 pb-4 last:pb-0">
          {index < nodes.length - 1 ? (
            <span className="absolute left-[5px] top-4 h-[calc(100%-1rem)] w-px bg-border" aria-hidden />
          ) : null}
          <span
            className="relative mt-1.5 size-[11px] shrink-0 rounded-full ring-4 ring-background"
            style={{ backgroundColor: STATUS_DOT[node.status] }}
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {node.label}
              <Badge variant="outline" className="text-[10px] normal-case">
                {node.status}
              </Badge>
            </p>
            <p className="text-xs text-muted-foreground">{node.description}</p>
            {renderItems(node.key === "reason" ? reasonEvidenceItems(node, reasoning ?? null) : node.items)}
          </div>
        </li>
      ))}
    </ol>
  );
}