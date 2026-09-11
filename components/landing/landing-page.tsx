import {
  ActivityIcon,
  BoxesIcon,
  BriefcaseIcon,
  CodeIcon,
  CrosshairIcon,
  FileCheck2Icon,
  Link2Icon,
  LineChartIcon,
  LockIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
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

function YouTubeMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className ?? "size-4"}
    >
      <path d="M21.6 7.2a3 3 0 0 0-2.1-2.1C17.7 4.6 12 4.6 12 4.6s-5.7 0-7.5.5a3 3 0 0 0-2.1 2.1C2 9 2 12 2 12s0 3 .4 4.8a3 3 0 0 0 2.1 2.1c1.8.5 7.5.5 7.5.5s5.7 0 7.5-.5a3 3 0 0 0 2.1-2.1c.4-1.8.4-4.8.4-4.8s0-3-.4-4.8ZM10 15.3V8.7l5.7 3.3-5.7 3.3Z" />
    </svg>
  );
}

function TikTokMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className ?? "size-4"}
    >
      <path d="M16.6 2h-3.3v13.6a2.9 2.9 0 1 1-2.1-2.8V9.4a6.2 6.2 0 1 0 5.4 6.2V8.9a7.9 7.9 0 0 0 4.6 1.5V7.1a4.6 4.6 0 0 1-4.6-4.6V2Z" />
    </svg>
  );
}

function InstagramMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
      className={className ?? "size-4"}
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function WhatsAppMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className ?? "size-4"}
    >
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.39 1.26 4.8L2 22l5.42-1.35a9.9 9.9 0 0 0 4.62 1.14h.01c5.46 0 9.9-4.45 9.9-9.91C21.95 6.45 17.5 2 12.04 2Zm5.76 14.02c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.8-4.17-4.94-4.36-.14-.19-1.18-1.57-1.18-3 0-1.42.75-2.12 1.02-2.41.27-.29.58-.37.78-.37.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.15.07.14.12.31.02.5-.1.19-.15.31-.29.48-.14.17-.3.37-.43.5-.14.14-.29.29-.13.57.17.29.75 1.24 1.61 2 1.1.98 2.03 1.29 2.32 1.43.29.14.46.12.63-.07.17-.19.72-.84.92-1.13.19-.29.39-.24.65-.14.27.1 1.7.8 1.99.94.29.14.48.21.55.33.07.12.07.68-.17 1.36Z" />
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
    icon: BriefcaseIcon,
    image: "/landing/persona-founders.png",
    label: "Illustration: Vision",
    hint: "Drop the founders/PM illustration at public/landing/persona-founders.png",
    title: "Founders & product managers",
    body: "Know if the product drifts from the vision, by the numbers, not by vibes.",
  },
  {
    icon: CodeIcon,
    image: "/landing/persona-engineers.png",
    label: "Illustration: Code",
    hint: "Drop the engineering illustration at public/landing/persona-engineers.png",
    title: "Software engineers",
    body: "Debug intent, not just stack traces.",
  },
  {
    icon: ShieldCheckIcon,
    image: "/landing/persona-security.png",
    label: "Illustration: Audit",
    hint: "Drop the security/compliance illustration at public/landing/persona-security.png",
    title: "Security & compliance",
    body: "Audit why autonomous agents made the decisions they made.",
  },
];

export function LandingPage() {
  return (
    <div className="veben-landing flex min-h-svh flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-5 md:h-20 md:px-8">
          <BrandLogo iconClassName="size-5 md:size-6" className="md:gap-3" />
          <nav className="hidden items-center gap-9 text-sm text-muted-foreground md:flex">
            <a href="#features" className="transition-colors hover:text-foreground">
              Features
            </a>
            <a href="#how" className="transition-colors hover:text-foreground">
              How it works
            </a>
            <a href="#who" className="transition-colors hover:text-foreground">
              Who it's for
            </a>
            <a href="/pricing" className="transition-colors hover:text-foreground">
              Pricing
            </a>
          </nav>
          <div className="flex items-center gap-2 md:gap-3">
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
          <div aria-hidden="true" className="veben-grid pointer-events-none absolute inset-0" />
          <div
            aria-hidden="true"
            className="veben-radar pointer-events-none absolute left-1/2 top-[-6rem] size-[42rem] -translate-x-1/2 md:size-[58rem]"
          >
            <span className="veben-radar-ring" />
            <span className="veben-radar-ring [animation-delay:1.4s]" />
            <span className="veben-radar-ring [animation-delay:2.8s]" />
            <span className="veben-radar-sweep" />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_65%_55%_at_50%_-5%,rgba(10,37,74,0.75),transparent_70%)]"
          />
          <div className="relative mx-auto flex w-full max-w-7xl flex-col items-center px-5 pb-24 pt-28 text-center md:px-8 md:pb-32 md:pt-40">
            <h1 className="max-w-5xl animate-[veben-rise_0.7s_cubic-bezier(0.22,1,0.36,1)_both] font-sans text-5xl font-semibold leading-[1.03] tracking-tight text-balance sm:text-6xl md:text-8xl">
              Build what you meant to build.
            </h1>
            <p className="mt-7 max-w-2xl animate-[veben-rise_0.7s_cubic-bezier(0.22,1,0.36,1)_0.08s_both] text-pretty text-lg text-muted-foreground md:mt-8 md:text-xl">
              {APP_DESCRIPTION}
            </p>
            <div className="mt-10 flex animate-[veben-rise_0.7s_cubic-bezier(0.22,1,0.36,1)_0.16s_both] flex-col items-center gap-3 sm:flex-row md:mt-12">
              <Button
                nativeButton={false}
                render={<a href="#how" />}
                className="h-11 rounded-xl px-6 text-base md:h-12 md:px-7"
              >
                See how it works
              </Button>
            </div>
          </div>
        </section>

        <section className="border-y border-border bg-card/40">
          <Reveal className="mx-auto flex w-full max-w-7xl flex-col items-center gap-7 px-5 py-12 md:px-8 md:py-16">
            <p className="text-base text-muted-foreground md:text-lg">
              Bridges your existing stack, not another tool in it.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-12 gap-y-5 text-sm text-foreground md:text-base">
              <span className="flex items-center gap-2 grayscale opacity-70 transition-all duration-300 hover:opacity-100 hover:grayscale-0">
                <GitHubMark className="size-4 md:size-5" /> GitHub
              </span>
              <span className="flex items-center gap-2 grayscale opacity-70 transition-all duration-300 hover:opacity-100 hover:grayscale-0">
                <VercelMark className="size-3.5 md:size-4" /> Vercel
              </span>
              <span className="flex items-center gap-2 grayscale opacity-70 transition-all duration-300 hover:opacity-100 hover:grayscale-0">
                <SentryMark className="size-4 md:size-5" /> Sentry
              </span>
              <span className="text-muted-foreground/80">OpenAI · NVIDIA</span>
              <span className="text-muted-foreground/80">Supabase</span>
              <span className="text-muted-foreground/80">Inngest</span>
            </div>
          </Reveal>
        </section>

        <section className="mx-auto w-full max-w-7xl px-5 py-24 md:px-8 md:py-32">
          <Reveal className="mx-auto max-w-3xl text-center">
            <p className="text-sm font-medium text-primary">Blueprint</p>
            <h2 className="mt-4 font-sans text-4xl font-semibold tracking-tight text-balance md:text-6xl">
              Write your intent once. Lock it.
            </h2>
            <p className="mt-6 text-lg text-muted-foreground md:text-xl">
              Capture the project's true reason in plain English. Veben locks it as an immutable
              Blueprint, so every later decision has a fixed reference point.
            </p>
          </Reveal>
          <div className="mt-16 space-y-16 md:mt-20 md:space-y-20">
            <Reveal>
              <div className="mx-auto w-full max-w-6xl lg:max-w-5xl">
                <MediaFrame
                  kind="image"
                  src="/landing/blueprint.png"
                  alt="Blueprint editor mock-up"
                  label="Mock-up: Blueprint"
                  hint="Drop your Blueprint screenshot at public/landing/blueprint.png"
                  className="aspect-[5/4]"
                />
              </div>
              <p className="mt-5 text-center text-sm text-muted-foreground md:text-base">
                The locked Blueprint — your intent, in plain English.
              </p>
            </Reveal>
            <Reveal delay={100}>
              <div className="mx-auto w-full max-w-6xl lg:max-w-5xl">
                <MediaFrame
                  kind="video"
                  src="/landing/blueprint.mp4"
                  label="Video: Blueprint walkthrough"
                  hint="Drop your screen recording at public/landing/blueprint.mp4"
                  className="aspect-[5/4]"
                />
              </div>
              <p className="mt-5 text-center text-sm text-muted-foreground md:text-base">
                Add a rule, lock the version, then ask for a revision with a reason.
              </p>
            </Reveal>
          </div>
        </section>

        <section className="mx-auto w-full max-w-7xl px-5 py-24 md:px-8 md:py-32">
          <Reveal className="mx-auto max-w-3xl text-center">
            <p className="text-sm font-medium text-primary">The problem</p>
            <h2 className="mt-4 font-sans text-4xl font-semibold tracking-tight text-balance md:text-6xl">
              The more you build, the more you lose.
            </h2>
            <p className="mt-6 text-lg text-muted-foreground md:text-xl">
              GitHub tracks what changed. Logs track what ran. Veben tracks why you built it.
            </p>
          </Reveal>
          <div className="mt-14 grid gap-5 md:grid-cols-3">
            <Reveal delay={60}>
              <div className="h-full rounded-xl border border-border bg-card p-7 md:p-8">
                <p className="text-base text-muted-foreground md:text-lg">
                  GitHub tracks <span className="font-medium text-foreground">what</span> changed.
                </p>
              </div>
            </Reveal>
            <Reveal delay={140}>
              <div className="h-full rounded-xl border border-border bg-card p-7 md:p-8">
                <p className="text-base text-muted-foreground md:text-lg">
                  Logs track <span className="font-medium text-foreground">what ran</span>.
                </p>
              </div>
            </Reveal>
            <Reveal delay={220}>
              <div className="h-full rounded-xl border border-border bg-primary/10 p-7 md:p-8">
                <p className="text-base text-muted-foreground md:text-lg">
                  Veben tracks <span className="font-medium text-foreground">why</span> you built it.
                </p>
              </div>
            </Reveal>
          </div>
          <Reveal className="mt-12" delay={120}>
            <div className="rounded-xl border border-border bg-card p-10 text-center md:p-14">
              <p className="font-sans text-3xl font-semibold tracking-tight text-balance md:text-5xl">
                By the time an idea becomes deployed code,{" "}
                <span className="text-deviation">40% of the original intent is lost.</span>
              </p>
            </div>
          </Reveal>
        </section>

        <section className="mx-auto w-full max-w-7xl px-5 py-24 md:px-8 md:py-32">
          <Reveal className="mx-auto max-w-3xl text-center">
            <p className="text-sm font-medium text-primary">Drift Radar</p>
            <h2 className="mt-4 font-sans text-4xl font-semibold tracking-tight text-balance md:text-6xl">
              Watch the gap between intent and reality.
            </h2>
            <p className="mt-6 text-lg text-muted-foreground md:text-xl">
              Every commit is compared against the Blueprint. Drift shows you where the build veers
              from the plan, and Inspect traces any gap back to its cause.
            </p>
          </Reveal>
          <div className="mt-16 space-y-16 md:mt-20 md:space-y-20">
            <Reveal>
              <div className="mx-auto w-full max-w-6xl lg:max-w-5xl">
                <MediaFrame
                  kind="video"
                  src="/landing/drift.mp4"
                  label="Video: Drift walkthrough"
                  hint="Drop your screen recording at public/landing/drift.mp4"
                  className="aspect-[5/4]"
                />
              </div>
              <p className="mt-5 text-center text-sm text-muted-foreground md:text-base">
                Sync commits and watch the Deviation score update.
              </p>
            </Reveal>
            <Reveal delay={100}>
              <div className="mx-auto w-full max-w-6xl lg:max-w-5xl">
                <MediaFrame
                  kind="image"
                  src="/landing/drift.png"
                  alt="Drift dashboard mock-up"
                  label="Mock-up: Drift"
                  hint="Drop your Drift screenshot at public/landing/drift.png"
                  className="aspect-[5/4]"
                />
              </div>
              <p className="mt-5 text-center text-sm text-muted-foreground md:text-base">
                Where intent and reality diverge, at a glance.
              </p>
            </Reveal>
          </div>
        </section>

        <section id="features" className="border-t border-border bg-card/40">
          <div className="mx-auto w-full max-w-7xl px-5 py-24 md:px-8 md:py-32">
            <Reveal className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-medium text-primary">Features</p>
              <h2 className="mt-4 font-sans text-4xl font-semibold tracking-tight text-balance md:text-6xl">
                From intent to As-Built, one connected loop.
              </h2>
              <p className="mt-6 text-lg text-muted-foreground md:text-xl">
                Everything a team needs to keep what they built aligned with what they meant.
              </p>
            </Reveal>
            <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, body }, i) => (
                <Reveal key={title} delay={i * 70}>
                  <div className="group h-full rounded-xl border border-border bg-card p-7 transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lg hover:shadow-black/5 dark:hover:shadow-black/30 md:p-8">
                    <div className="flex size-12 items-center justify-center rounded-lg border border-border bg-secondary/60 transition-colors duration-300 group-hover:border-primary/40 group-hover:bg-primary/10">
                      <Icon className="size-5 text-primary" aria-hidden />
                    </div>
                    <h3 className="mt-5 font-sans text-xl font-medium">{title}</h3>
                    <p className="mt-2 text-base text-muted-foreground md:text-lg">{body}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section id="how" className="mx-auto w-full max-w-7xl px-5 py-24 md:px-8 md:py-32">
          <Reveal className="mx-auto max-w-3xl text-center">
            <p className="text-sm font-medium text-primary">How it works</p>
            <h2 className="mt-4 font-sans text-4xl font-semibold tracking-tight text-balance md:text-6xl">
              The loop that keeps intent in charge.
            </h2>
          </Reveal>
          <ol className="relative mt-16 grid gap-x-4 gap-y-10 sm:grid-cols-2 lg:grid-cols-7 lg:gap-y-0">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-5 hidden h-px bg-border lg:block"
            />
            {WORKFLOW.map(({ step, note }, i) => (
              <Reveal
                key={step}
                as="li"
                delay={i * 70}
                className="relative flex items-start gap-4 lg:flex-col lg:items-center lg:gap-3 lg:text-center"
              >
                <div className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-background font-mono text-sm text-primary">
                  {String(i + 1).padStart(2, "0")}
                </div>
                <div className="lg:px-1">
                  <p className="font-sans text-base font-medium md:text-lg">{step}</p>
                  <p className="mt-1 text-sm text-muted-foreground md:text-base">{note}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </section>

        <section id="who" className="border-t border-border bg-card/40">
          <div className="mx-auto w-full max-w-7xl px-5 py-24 md:px-8 md:py-32">
            <Reveal className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-medium text-primary">Who it's for</p>
              <h2 className="mt-4 font-sans text-4xl font-semibold tracking-tight text-balance md:text-6xl">
                Built for the people behind the output.
              </h2>
            </Reveal>
            <div className="mt-14 grid gap-5 md:grid-cols-3">
              {AUDIENCE.map(({ icon: Icon, image, label, hint, title, body }, i) => (
                <Reveal key={title} delay={i * 70}>
                  <div className="group flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lg hover:shadow-black/5 dark:hover:shadow-black/30">
                    <MediaFrame
                      kind="image"
                      chrome={false}
                      src={image}
                      alt=""
                      label={label}
                      hint={hint}
                      className="aspect-video rounded-none border-0 border-b border-border shadow-none"
                    />
                    <div className="flex flex-1 flex-col p-7 md:p-8">
                      <div className="flex items-center gap-2.5">
                        <Icon className="size-4 text-primary" aria-hidden />
                        <h3 className="font-sans text-xl font-medium">{title}</h3>
                      </div>
                      <p className="mt-2 text-base text-muted-foreground md:text-lg">{body}</p>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-border">
          <Reveal className="mx-auto flex w-full max-w-7xl flex-col items-center px-5 py-24 text-center md:px-8 md:py-32">
            <h2 className="max-w-3xl font-sans text-4xl font-semibold tracking-tight text-balance md:text-6xl">
              Your intent shouldn&apos;t evaporate with every push.
            </h2>
            <p className="mt-6 max-w-2xl text-lg text-muted-foreground md:text-xl">
              Blueprint, Deviation, Inspect, Trend. Keep what you meant in the room while you build.
            </p>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-2 gap-x-8 gap-y-10 px-5 py-16 sm:grid-cols-3 lg:grid-cols-6 md:px-8">
          <div className="col-span-2 sm:col-span-3 lg:col-span-1">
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
              <li>
                <a href="/pricing" className="transition-colors hover:text-foreground">
                  Pricing
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-medium">Integrations</p>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <a
                  href="https://github.com"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 transition-colors hover:text-foreground"
                >
                  <GitHubMark className="size-4" /> GitHub
                </a>
              </li>
              <li>
                <a
                  href="https://vercel.com"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 transition-colors hover:text-foreground"
                >
                  <VercelMark className="size-3.5" /> Vercel
                </a>
              </li>
              <li>
                <a
                  href="https://sentry.io"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 transition-colors hover:text-foreground"
                >
                  <SentryMark className="size-4" /> Sentry
                </a>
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
          <div>
            <p className="text-sm font-medium">Company</p>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <a href="/about" className="transition-colors hover:text-foreground">
                  About
                </a>
              </li>
              <li>
                <a href="/blog" className="transition-colors hover:text-foreground">
                  Blog
                </a>
              </li>
              <li>
                <a href="/contact" className="transition-colors hover:text-foreground">
                  Contact
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-medium">Legal</p>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <a href="/terms" className="transition-colors hover:text-foreground">
                  Terms
                </a>
              </li>
              <li>
                <a href="/privacy" className="transition-colors hover:text-foreground">
                  Privacy
                </a>
              </li>
              <li>
                <a href="/cookies" className="transition-colors hover:text-foreground">
                  Cookie settings
                </a>
              </li>
              <li>
                <a href="/security" className="transition-colors hover:text-foreground">
                  Security
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-border">
          <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-4 px-5 py-4 text-xs text-muted-foreground md:flex-row md:px-8">
            <p>© {new Date().getFullYear()} Veben</p>
            <p className="flex items-center gap-1.5">
              <Link2Icon className="size-3.5" aria-hidden />
              Built to connect the tools you already use.
            </p>
            <p className="flex items-center gap-1.5">
              <FileCheck2Icon className="size-3.5" aria-hidden />
              Read-only by design.
            </p>
            <div className="flex items-center gap-4">
              <a
                href="https://github.com/veben"
                target="_blank"
                rel="noreferrer"
                aria-label="Veben on GitHub"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <GitHubMark className="size-4" />
              </a>
              <a
                href="https://www.youtube.com/@veben"
                target="_blank"
                rel="noreferrer"
                aria-label="Veben on YouTube"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <YouTubeMark className="size-4" />
              </a>
              <a
                href="https://www.tiktok.com/@veben"
                target="_blank"
                rel="noreferrer"
                aria-label="Veben on TikTok"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <TikTokMark className="size-4" />
              </a>
              <a
                href="https://www.instagram.com/veben"
                target="_blank"
                rel="noreferrer"
                aria-label="Veben on Instagram"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <InstagramMark className="size-4" />
              </a>
              <a
                href="https://wa.me/00000000000"
                target="_blank"
                rel="noreferrer"
                aria-label="Veben on WhatsApp"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <WhatsAppMark className="size-4" />
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}