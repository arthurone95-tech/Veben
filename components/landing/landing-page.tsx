import {
  ActivityIcon,
  BoxesIcon,
  CrosshairIcon,
  FileCheck2Icon,
  Link2Icon,
  LineChartIcon,
  LockIcon,
  ShieldAlertIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/shared/brand-logo";
import { GitHubMark } from "@/components/shared/github-mark";
import { Reveal } from "@/components/landing/reveal";
import { MediaFrame } from "@/components/landing/media-frame";
import { APP_DESCRIPTION } from "@/config/constants";

function VercelMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className ?? "size-4"}
    >
      <path d="M12 2 24 21H0L12 2Z" />
    </svg>
  );
}

function SentryMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className ?? "size-4"}
    >
      <path d="M13.275 2.329a1.36 1.36 0 0 0-2.444 0L8.125 6.79l.838.416a9.68 9.68 0 0 1 4.655 5.92 1.36 1.36 0 0 0 2.626-.683A12.4 12.4 0 0 0 10.5 5.33l.996-1.731L14.6 8.02a9.6 9.6 0 0 1 1.11 5.53 1.36 1.36 0 0 0 2.711.148A12.32 12.32 0 0 0 14.49 6.32l-1.215-3.99Z" />
      <path d="M7.447 9.161a1.36 1.36 0 0 0-1.86.49L1.93 15.61a1.35 1.35 0 0 0-.105 1.27 1.36 1.36 0 0 0 1.15.76l4.05.094a1.36 1.36 0 0 0 1.36-1.32 12.16 12.16 0 0 1 .77-4.1 1.36 1.36 0 0 0-1.004-1.84l-.705-.31Z" />
      <path d="M5.228 12.842a1.36 1.36 0 0 0-1.802.552c-.465.794-.848 1.64-1.142 2.523a1.36 1.36 0 0 0 1.258 1.82l3.558.08a1.36 1.36 0 0 0 1.36-1.357 4.73 4.73 0 0 1 1.424-3.703l.093-.08-.438-1.22a1.36 1.36 0 0 0-1.25-.87l-3.96.15a1.36 1.36 0 0 0-1.101.6l-.683-.393.938-1.63.682.393Z" />
      <path d="M8.68 18.46a3.3 3.3 0 1 0 0 .001Zm1.36-3.395a1.36 1.36 0 1 1-2.72 0 1.36 1.36 0 0 1 2.72 0Z" />
    </svg>
  );
}

const FEATURES = [
  {
    icon: LockIcon,
    title: "Blueprint",
    body: "Lock your intent in plain English as the immutable True North.",
  },
  {
    icon: ActivityIcon,
    title: "Drift Radar",
    body: "Measure the gap between your Blueprint and what actually ships.",
  },
  {
    icon: BoxesIcon,
    title: "As-Built",
    body: "See exactly what's live right now, not what you meant months ago.",
  },
  {
    icon: CrosshairIcon,
    title: "Inspect",
    body: "Trace a bug back through code, release, and reason to the prompt that caused it.",
  },
  {
    icon: LineChartIcon,
    title: "Trend",
    body: "Watch Deviation over time so drift never surprises you.",
  },
  {
    icon: ShieldAlertIcon,
    title: "Foundation",
    body: "Set non-negotiable rules that alert the moment they're broken.",
  },
];

const WORKFLOW = [
  { step: "Blueprint", note: "Write and lock the intent behind the project." },
  { step: "Build", note: "Your team ships to GitHub as usual." },
  { step: "As-Built", note: "Veben captures what is actually live." },
  { step: "Deviation", note: "Intent and reality are compared." },
  { step: "Inspect", note: "Trace a gap back to its reason." },
  { step: "Revise", note: "Update intent formally, with a reason." },
  { step: "Trend", note: "Deviation history, tracked over time." },
];

const AUDIENCE = [
  {
    title: "Founders & product managers",
    body: "Know if the product drifts from the vision, by the numbers, not by vibes.",
  },
  {
    title: "Software engineers",
    body: "Debug intent, not just stack traces.",
  },
  {
    title: "Security & compliance",
    body: "Audit why autonomous agents made the decisions they made.",
  },
];

export function LandingPage() {
  return (
    <div className="veben-landing flex min-h-svh flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 md:px-6">
          <BrandLogo iconClassName="size-5" />
          <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
            <a href="#features" className="transition-colors hover:text-foreground">
              Features
            </a>
            <a href="#how" className="transition-colors hover:text-foreground">
              How it works
            </a>
            <a href="#who" className="transition-colors hover:text-foreground">
              Who it's for
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              nativeButton={false}
              render={<a href="/login" />}
            >
              Sign in
            </Button>
            <Button nativeButton={false} render={<a href="/signup" />}>
              Get started
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section id="top" className="relative overflow-hidden">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center px-4 pt-20 pb-16 text-center md:px-6 md:pt-28 md:pb-20">
            <h1 className="max-w-3xl animate-[veben-rise_0.7s_cubic-bezier(0.22,1,0.36,1)_both] font-sans text-4xl font-semibold tracking-tight text-balance md:text-6xl">
              Build what you meant to build.
            </h1>
            <p className="mt-5 max-w-2xl animate-[veben-rise_0.7s_cubic-bezier(0.22,1,0.36,1)_0.08s_both] text-pretty text-base text-muted-foreground md:text-lg">
              {APP_DESCRIPTION}
            </p>
            <p className="mt-6 animate-[veben-rise_0.7s_cubic-bezier(0.22,1,0.36,1)_0.16s_both] text-sm text-muted-foreground">
              Works with GitHub · Vercel · Sentry
            </p>
          </div>
        </section>

        <section className="border-y border-border bg-card/40">
          <Reveal className="mx-auto flex w-full max-w-6xl flex-col items-center gap-6 px-4 py-10 md:px-6">
            <p className="text-sm text-muted-foreground">
              Bridges your existing stack, not another tool in it.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4 text-sm text-foreground">
              <span className="flex items-center gap-2">
                <GitHubMark className="size-4" /> GitHub
              </span>
              <span className="flex items-center gap-2">
                <VercelMark className="size-3.5" /> Vercel
              </span>
              <span className="flex items-center gap-2">
                <SentryMark className="size-4" /> Sentry
              </span>
              <span className="text-muted-foreground">OpenAI · NVIDIA</span>
              <span className="text-muted-foreground">Supabase</span>
              <span className="text-muted-foreground">Inngest</span>
            </div>
          </Reveal>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-20 md:px-6">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <Reveal>
              <p className="text-sm font-medium text-primary">Blueprint</p>
              <h2 className="mt-3 font-sans text-3xl font-semibold tracking-tight md:text-4xl">
                Write your intent once. Lock it.
              </h2>
              <p className="mt-4 text-base text-muted-foreground">
                Capture the project's true reason in plain English. Veben locks it as an immutable
                Blueprint, so every later decision has a fixed reference point.
              </p>
              <div className="mt-6">
                <MediaFrame
                  kind="image"
                  src="/landing/blueprint.png"
                  alt="Blueprint editor mock-up"
                  label="Mock-up: Blueprint"
                  hint="Drop your Blueprint screenshot at public/landing/blueprint.png"
                />
              </div>
            </Reveal>

            <Reveal delay={120}>
              <p className="text-sm font-medium text-primary">See it happen</p>
              <h2 className="mt-3 font-sans text-3xl font-semibold tracking-tight md:text-4xl">
                Add a rule, lock the version, ask for a revision.
              </h2>
              <p className="mt-4 text-base text-muted-foreground">
                A short walk through the Blueprint screen: type a rule, lock it to v1, then let a
                suggested revision update intent with a reason attached.
              </p>
              <div className="mt-6">
                <MediaFrame
                  kind="video"
                  src="/landing/blueprint.mp4"
                  label="Video: Blueprint walkthrough"
                  hint="Drop your screen recording at public/landing/blueprint.mp4"
                />
              </div>
            </Reveal>
          </div>
        </section>

        <section className="border-t border-border bg-card/40">
          <div className="mx-auto w-full max-w-6xl px-4 py-20 md:px-6">
            <div className="grid items-center gap-10 lg:grid-cols-2">
              <Reveal className="lg:order-2">
                <p className="text-sm font-medium text-primary">Drift Radar</p>
                <h2 className="mt-3 font-sans text-3xl font-semibold tracking-tight md:text-4xl">
                  Watch the gap between intent and reality.
                </h2>
                <p className="mt-4 text-base text-muted-foreground">
                  Every commit is compared against the Blueprint. Drift shows you where the build
                  veers from the plan, and Inspect traces any gap back to its cause.
                </p>
                <div className="mt-6">
                  <MediaFrame
                    kind="image"
                    src="/landing/drift.png"
                    alt="Drift dashboard mock-up"
                    label="Mock-up: Drift"
                    hint="Drop your Drift screenshot at public/landing/drift.png"
                  />
                </div>
              </Reveal>

              <Reveal delay={120} className="lg:order-1">
                <p className="text-sm font-medium text-primary">See it happen</p>
                <h2 className="mt-3 font-sans text-3xl font-semibold tracking-tight md:text-4xl">
                  Sync commits, then inspect the drift.
                </h2>
                <p className="mt-4 text-base text-muted-foreground">
                  A quick look at Drift: sync latest commits, watch the Deviation score update, then
                  open Inspect on one commit to follow the trail.
                </p>
                <div className="mt-6">
                  <MediaFrame
                    kind="video"
                    src="/landing/drift.mp4"
                    label="Video: Drift walkthrough"
                    hint="Drop your screen recording at public/landing/drift.mp4"
                  />
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-20 md:px-6">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-medium text-primary">The problem</p>
            <h2 className="mt-3 font-sans text-3xl font-semibold tracking-tight md:text-4xl">
              The more you build, the more you lose.
            </h2>
            <p className="mt-4 text-base text-muted-foreground">
              GitHub tracks what changed. Logs track what ran. Veben tracks why you built it.
            </p>
          </Reveal>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            <Reveal delay={60}>
              <div className="h-full rounded-lg border border-border bg-card p-5">
                <p className="text-sm text-muted-foreground">
                  GitHub tracks <span className="font-medium text-foreground">what</span> changed.
                </p>
              </div>
            </Reveal>
            <Reveal delay={140}>
              <div className="h-full rounded-lg border border-border bg-card p-5">
                <p className="text-sm text-muted-foreground">
                  Logs track <span className="font-medium text-foreground">what ran</span>.
                </p>
              </div>
            </Reveal>
            <Reveal delay={220}>
              <div className="h-full rounded-lg border border-border bg-primary/10 p-5">
                <p className="text-sm text-muted-foreground">
                  Veben tracks <span className="font-medium text-foreground">why</span> you built it.
                </p>
              </div>
            </Reveal>
          </div>
          <Reveal className="mt-8" delay={120}>
            <div className="rounded-lg border border-border bg-card p-6 text-center">
              <p className="font-sans text-2xl font-semibold tracking-tight md:text-3xl">
                By the time an idea becomes deployed code,{" "}
                <span className="text-deviation">40% of the original intent is lost.</span>
              </p>
            </div>
          </Reveal>
        </section>

        <section id="features" className="border-t border-border bg-card/40">
          <div className="mx-auto w-full max-w-6xl px-4 py-20 md:px-6">
            <Reveal className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-medium text-primary">Features</p>
              <h2 className="mt-3 font-sans text-3xl font-semibold tracking-tight md:text-4xl">
                From intent to As-Built, one connected loop.
              </h2>
              <p className="mt-4 text-base text-muted-foreground">
                Everything a team needs to keep what they built aligned with what they meant.
              </p>
            </Reveal>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, body }, i) => (
                <Reveal key={title} delay={i * 70}>
                  <div className="group h-full rounded-lg border border-border bg-card p-5 transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lg hover:shadow-black/5 dark:hover:shadow-black/30">
                    <Icon className="size-5 text-primary transition-transform duration-300 group-hover:-translate-y-0.5" aria-hidden />
                    <h3 className="mt-3 font-sans text-base font-medium">{title}</h3>
                    <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section id="how" className="mx-auto w-full max-w-6xl px-4 py-20 md:px-6">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-medium text-primary">How it works</p>
            <h2 className="mt-3 font-sans text-3xl font-semibold tracking-tight md:text-4xl">
              The loop that keeps intent in charge.
            </h2>
          </Reveal>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-7">
            {WORKFLOW.map(({ step, note }, i) => (
              <Reveal key={step} as="li" delay={i * 70}>
                <div className="group h-full rounded-lg border border-border bg-card p-4 transition-all duration-300 hover:-translate-y-1 hover:border-primary/40">
                  <p className="font-mono text-xs text-muted-foreground transition-colors duration-300 group-hover:text-primary">
                    {String(i + 1).padStart(2, "0")}
                  </p>
                  <p className="mt-2 font-sans text-sm font-medium">{step}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{note}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </section>

        <section id="who" className="border-t border-border bg-card/40">
          <div className="mx-auto w-full max-w-6xl px-4 py-20 md:px-6">
            <Reveal className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-medium text-primary">Who it's for</p>
              <h2 className="mt-3 font-sans text-3xl font-semibold tracking-tight md:text-4xl">
                Built for the people behind the output.
              </h2>
            </Reveal>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {AUDIENCE.map(({ title, body }, i) => (
                <Reveal key={title} delay={i * 70}>
                  <div className="h-full rounded-lg border border-border bg-card p-5 transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lg hover:shadow-black/5 dark:hover:shadow-black/30">
                    <h3 className="font-sans text-base font-medium">{title}</h3>
                    <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-border">
          <Reveal className="mx-auto flex w-full max-w-6xl flex-col items-center px-4 py-20 text-center md:px-6">
            <h2 className="max-w-2xl font-sans text-3xl font-semibold tracking-tight md:text-4xl">
              Your intent shouldn&apos;t evaporate with every push.
            </h2>
            <p className="mt-4 max-w-xl text-base text-muted-foreground">
              Blueprint, Deviation, Inspect, Trend. Keep what you meant in the room while you build.
            </p>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:grid-cols-2 md:grid-cols-4 md:px-6">
          <div>
            <BrandLogo iconClassName="size-5" />
            <p className="mt-3 max-w-xs text-sm text-muted-foreground">
              A semantic connective layer for software development. It hosts no code, databases, or
              models.
            </p>
          </div>
          <div>
            <p className="text-sm font-medium">Product</p>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <a href="#features" className="transition-colors hover:text-foreground">
                  Features
                </a>
              </li>
              <li>
                <a href="#how" className="transition-colors hover:text-foreground">
                  How it works
                </a>
              </li>
              <li>
                <a href="#who" className="transition-colors hover:text-foreground">
                  Who it&apos;s for
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-medium">Connect</p>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li className="flex items-center gap-2">
                <GitHubMark className="size-4" /> GitHub
              </li>
              <li>
                <span className="flex items-center gap-2">
                  <VercelMark className="size-3.5" /> Vercel
                </span>
              </li>
              <li>
                <span className="flex items-center gap-2">
                  <SentryMark className="size-4" /> Sentry
                </span>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-medium">Account</p>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <a href="/login" className="transition-colors hover:text-foreground">
                  Sign in
                </a>
              </li>
              <li>
                <a href="/signup" className="transition-colors hover:text-foreground">
                  Create account
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-border">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-4 text-xs text-muted-foreground md:flex-row md:px-6">
            <p>© {new Date().getFullYear()} Veben</p>
            <p className="flex items-center gap-1.5">
              <Link2Icon className="size-3.5" aria-hidden />
              Built to connect the tools you already use.
            </p>
            <p className="flex items-center gap-1.5">
              <FileCheck2Icon className="size-3.5" aria-hidden />
              Read-only by design.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}