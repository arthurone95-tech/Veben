import { ThemeToggle } from "@/components/shared/theme-toggle";
import { BrandLogo } from "@/components/shared/brand-logo";

/** Centered auth shell: brand mark + theme toggle, no sidebar (design §3.1). */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col bg-background text-foreground">
      <div className="flex items-center justify-between px-5 py-4">
        <BrandLogo />
        <ThemeToggle />
      </div>
      <div className="flex flex-1 items-center justify-center px-6 pb-16">{children}</div>
    </main>
  );
}