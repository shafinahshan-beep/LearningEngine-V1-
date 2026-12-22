import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react"

import type { CourseStatus, GenState } from "../lib/api"

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ")

type Variant = "primary" | "quiet" | "danger" | "plain"
const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-white hover:bg-accent-strong disabled:bg-accent-soft",
  quiet: "bg-surface text-ink ring-1 ring-line hover:ring-accent-soft hover:text-accent-strong disabled:text-muted",
  danger: "bg-surface text-bad ring-1 ring-bad/30 hover:bg-bad-wash",
  plain: "text-accent-strong hover:underline underline-offset-4 px-0!",
}

export function Button({ variant = "quiet", busy, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={cx("inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-bold transition-colors disabled:cursor-not-allowed", VARIANTS[variant], className)}
    >
      {busy && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
      {children}
    </button>
  )
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-bold">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-sm text-bad">{error}</span> : hint ? <span className="mt-1 block text-sm text-muted">{hint}</span> : null}
    </label>
  )
}

const control = "w-full rounded-lg bg-surface px-3 py-2 text-[15px] ring-1 ring-line placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-accent"

export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) => <input {...rest} className={cx(control, className)} />
export const Textarea = ({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...rest} className={cx(control, "leading-relaxed", className)} />
export const Select = ({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...rest} className={cx(control, "pr-8", className)} />

type Tone = "neutral" | "accent" | "ok" | "warn" | "bad"
const TONES: Record<Tone, string> = {
  neutral: "bg-line/60 text-muted",
  accent: "bg-accent-wash text-accent-strong",
  ok: "bg-ok-wash text-ok",
  warn: "bg-warn-wash text-warn",
  bad: "bg-bad-wash text-bad",
}

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-bold whitespace-nowrap", TONES[tone], className)}>{children}</span>
}

export function StatusBadge({ status }: { status: CourseStatus }) {
  const tone: Tone = status === "published" ? "ok" : status === "draft" ? "accent" : "neutral"
  return <Badge tone={tone}>{status === "published" ? "Published" : status === "draft" ? "Draft" : "Unpublished"}</Badge>
}

const STATE_LABEL: Record<GenState, string> = {
  queued: "Waiting to start",
  extracting: "Reading YouTube",
  transcribing: "Reading captions",
  planning: "Planning lessons",
  grouping: "Grouping modules",
  writing: "Writing notes",
  finalizing: "Finishing",
  completed: "Built",
  failed: "Build failed",
}

export function BuildBadge({ state, progress, stalled }: { state: GenState; progress?: number; stalled?: boolean }) {
  if (stalled) return <Badge tone="warn">Stalled</Badge>
  if (state === "completed") return <Badge tone="ok">Built</Badge>
  if (state === "failed") return <Badge tone="bad">Build failed</Badge>
  return (
    <Badge tone="accent">
      <span className="size-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
      {STATE_LABEL[state]}
      {typeof progress === "number" && <span className="tabular font-normal">{progress}%</span>}
    </Badge>
  )
}

export function ProgressBar({ value, tone = "accent" }: { value: number; tone?: "accent" | "bad" | "ok" }) {
  const bar = tone === "bad" ? "bg-bad" : tone === "ok" ? "bg-ok" : "bg-accent"
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx("h-full rounded-full transition-[width] duration-700", bar)} style={{ width: `${Math.max(2, value)}%` }} />
    </div>
  )
}

export function Notice({ tone = "warn", title, children, action }: { tone?: "warn" | "bad" | "ok" | "accent"; title?: string; children?: ReactNode; action?: ReactNode }) {
  const wash = { warn: "bg-warn-wash text-warn", bad: "bg-bad-wash text-bad", ok: "bg-ok-wash text-ok", accent: "bg-accent-wash text-accent-strong" }[tone]
  return (
    <div className={cx("flex flex-wrap items-start justify-between gap-3 rounded-xl px-4 py-3", wash)} role={tone === "bad" ? "alert" : "status"}>
      <div className="min-w-0 text-[15px]">
        {title && <p className="font-bold">{title}</p>}
        {children && <div className="text-ink/80">{children}</div>}
      </div>
      {action}
    </div>
  )
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 py-16 text-muted" role="status">
      <span className="size-4 animate-spin rounded-full border-2 border-accent border-r-transparent" aria-hidden />
      {label}
    </div>
  )
}

export function PageHeader({ title, children, back }: { title: ReactNode; children?: ReactNode; back?: ReactNode }) {
  return (
    <header className="mb-8">
      {back && <div className="mb-3 text-sm">{back}</div>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-bold text-balance sm:text-[2.1rem]">{title}</h1>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </header>
  )
}

export { cx }
