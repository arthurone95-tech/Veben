const PATH = "m12 1.608 12 20.784H0Z";

export function VercelMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className ?? "size-4"}>
      <path d={PATH} />
    </svg>
  );
}