import * as React from "react";
import { cn } from "cn";

/**
 * A scrollbar thumb that stays invisible until a scroll is actively happening,
 * then fades back out ~700ms after it stops — used by the Blueprint editors so
 * the writing surface stays clean while scrolling remains discoverable.
 */
export function useAutoHideScrollbar() {
  const [scrolling, setScrolling] = React.useState(false);
  const timeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const onScroll = React.useCallback(() => {
    setScrolling(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setScrolling(false), 700);
  }, []);

  React.useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  return { scrolling, onScroll };
}

/** Tailwind classes for a thin, auto-hiding webkit scrollbar (see onScroll timing). */
export function scrollbarThumbClass(scrolling: boolean) {
  return cn(
    "[&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent",
    "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:transition-colors",
    scrolling
      ? "[&::-webkit-scrollbar-thumb]:bg-border"
      : "[&::-webkit-scrollbar-thumb]:bg-transparent",
  );
}

/** Firefox/standard scrollbar counterpart of scrollbarThumbClass. */
export function scrollbarThumbStyle(scrolling: boolean): React.CSSProperties {
  return {
    scrollbarWidth: "thin",
    scrollbarColor: scrolling ? "hsl(var(--border)) transparent" : "transparent transparent",
  };
}