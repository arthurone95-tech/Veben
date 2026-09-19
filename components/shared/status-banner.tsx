import { AlertTriangleIcon, CheckCircle2Icon, CircleAlertIcon } from "lucide-react";
import { cn } from "cn";

/** Inline status banner with the fixed rate-limit copy (design §3.6). */
export function StatusBanner({
  tone = "error",
  children,
  className,
}: {
  tone?: "error" | "success" | "warning" | "info";
  children: React.ReactNode;
  className?: string;
}) {
  const Icon =
    tone === "success" ? CheckCircle2Icon : tone === "warning" ? AlertTriangleIcon : CircleAlertIcon;
  return (
    <div
      role={tone === "error" ? "alert" : tone === "success" || tone === "warning" || tone === "info" ? "status" : undefined}
      className={cn(
        "flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm",
        tone === "error" && "border-destructive/30 bg-destructive/10 text-destructive",
        tone === "success" && "border-on-track/30 bg-on-track-soft text-on-track",
        tone === "warning" && "border-deviation/30 bg-deviation-soft text-deviation",
        tone === "info" && "border-border bg-muted text-muted-foreground",
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}