import { Badge } from "@/components/ui/badge";
import { cn } from "cn";
import type { DeviationBand } from "@/lib/utils/deviation-band";

/** Semantic Deviation band pill (amber = deviation, emerald = on track, rose = major drift). */
export function DeviationBadge({
  band,
  score,
  className,
}: {
  band: DeviationBand;
  score?: number | null;
  className?: string;
}) {
  return (
    <Badge
      className={cn(
        band === "major" && "bg-destructive/15 text-destructive",
        band === "minor" && "bg-deviation/15 text-deviation",
        band === "on-track" && "bg-on-track/15 text-on-track",
        className,
      )}
    >
      {band === "major" ? "Major" : band === "minor" ? "Minor" : "On Track"}
      {typeof score === "number" ? ` · ${Math.round(score * 100)}%` : ""}
    </Badge>
  );
}