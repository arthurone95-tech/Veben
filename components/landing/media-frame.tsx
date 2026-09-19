"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "cn";

export function MediaFrame({
  kind,
  src,
  alt = "",
  label,
  hint,
  className,
  chrome = true,
}: {
  kind: "image" | "video";
  src: string;
  alt?: string;
  label: string;
  hint: string;
  className?: string;
  /** Set false to drop the browser-window bar, for brand illustrations rather than product screenshots. */
  chrome?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-xl border border-white/15 bg-[#0d2f5e] shadow-2xl shadow-black/40 motion-reduce:transition-none",
        chrome && "aspect-video",
        className
      )}
    >
      {chrome && (
        <div className="flex h-7 items-center gap-1.5 border-b border-white/10 bg-white/5 px-3">
          <span className="size-2 rounded-full bg-white/15" />
          <span className="size-2 rounded-full bg-white/15" />
          <span className="size-2 rounded-full bg-white/15" />
        </div>
      )}
      <div className={cn("absolute inset-0", chrome && "top-7")}>
        {failed ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-6 text-center">
            <p className="text-xs font-medium tracking-wide text-[#e6a32f]">{label}</p>
            <p className="max-w-xs text-xs text-white/45">
              {process.env.NODE_ENV === "production" ? "Preview coming soon." : hint}
            </p>
          </div>
        ) : kind === "image" ? (
          <Image
            src={src}
            alt={alt}
            fill
            unoptimized
            sizes="(min-width: 768px) 50vw, 100vw"
            className="object-contain object-top"
            onError={() => setFailed(true)}
          />
        ) : (
          <video
            src={src}
            className="h-full w-full object-contain object-top"
            autoPlay
            muted
            loop
            playsInline
            preload="none"
            onError={() => setFailed(true)}
          />
        )}
      </div>
    </div>
  );
}