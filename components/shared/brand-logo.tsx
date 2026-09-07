import Image from "next/image";
import { cn } from "cn";

/** Brand mark: Veben icon + wordmark (sibling row on auth screens, sidebar masthead). */
export function BrandLogo({ className, iconClassName }: { className?: string; iconClassName?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <Image
        src="/Veben-icon.png"
        alt=""
        width={24}
        height={24}
        className={cn("size-6 shrink-0", iconClassName)}
      />
      <span className="font-sans text-lg font-semibold tracking-tight text-foreground">Veben</span>
    </div>
  );
}