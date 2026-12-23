import type { ReactNode } from "react"

import { ApiError } from "../lib/api"

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ")

const BUTTON = "inline-flex items-center justify-center rounded-lg px-5 py-2.5 font-bold transition-colors"
export const primaryButton = cx(BUTTON, "bg-accent text-white hover:bg-accent-strong")
export const quietButton = cx(BUTTON, "bg-surface text-ink ring-1 ring-line hover:text-accent-strong hover:ring-accent-soft")
export const textLink = "font-bold text-accent-strong underline-offset-4 hover:underline"

export function Message({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="max-w-xl py-14">
      <h2 className="text-2xl font-bold">{title}</h2>
      {children && <p className="mt-2 text-lg text-muted">{children}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function LoadError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div role="alert">
      <Message title={error instanceof ApiError && error.status === 429 ? "Slow down a moment" : "This didn't load"} action={<button className={quietButton} onClick={retry}>Try again</button>}>
        {error.message}
      </Message>
    </div>
  )
}

export function Loading({ label }: { label: string }) {
  return <p role="status" className="py-14 text-lg text-muted">{label}</p>
}

export const isMissing = (error: Error | null) => error instanceof ApiError && (error.status === 404 || error.status === 400)

export function Tick({ done, className }: { done: boolean; className?: string }) {
  return (
    <span className={cx("grid size-6 shrink-0 place-items-center rounded-md", done ? "bg-marker text-ink" : "ring-2 ring-todo ring-inset", className)}>
      {done && (
        <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 8.5 6.5 12 13 4.5" />
        </svg>
      )}
      <span className="sr-only">{done ? "Finished" : "Not finished"}</span>
    </span>
  )
}
