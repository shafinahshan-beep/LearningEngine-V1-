import { clock, length } from "../lib/time"
import { cx } from "./ui"

export type Segment = {
  key: string
  position: number
  title: string
  startSeconds: number
  endSeconds: number
  metadataOnly?: boolean
  failed?: boolean
}

export type StripVideo = { key: string; title: string; duration: number; segments: Segment[] }

/**
 * The whole course as one bar: each video is a group sized by its length, cut into its lessons.
 * Every cut is a button, so the course's shape (and any odd lesson lengths) is visible at a glance.
 */
export function CutStrip({ videos, selected, onSelect }: { videos: StripVideo[]; selected?: string; onSelect?: (key: string) => void }) {
  const multi = videos.length > 1
  const all = videos.reduce((sum, v) => sum + Math.max(v.duration, 1), 0)
  let lessonIndex = 0
  return (
    <div>
      <div className={cx("flex h-12", multi ? "gap-2" : "")} role="group" aria-label="How the course is cut into lessons">
        {videos.map((v) => {
          const total = Math.max(v.duration, ...v.segments.map((s) => s.endSeconds), 1)
          return (
            <div key={v.key} className="relative min-w-3 rounded-lg bg-line/70" style={{ flex: `${total} 1 0` }} title={multi ? `${v.title} (${length(total)})` : undefined}>
              {v.segments.map((s) => {
                const shade = lessonIndex++ % 2
                const isSelected = s.key === selected
                const share = (s.endSeconds - s.startSeconds) / all
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => onSelect?.(s.key)}
                    title={`${s.position}. ${s.title} (${clock(s.startSeconds)} – ${clock(s.endSeconds)})`}
                    aria-label={`Lesson ${s.position}: ${s.title}, ${clock(s.startSeconds)} to ${clock(s.endSeconds)}`}
                    aria-pressed={isSelected}
                    className={cx(
                      "absolute top-0 bottom-0 overflow-hidden rounded-[5px] border-x border-paper text-left transition-[background-color,translate] focus-visible:z-10",
                      isSelected
                        ? "z-[5] -translate-y-1 bg-ink text-white shadow-[0_4px_0_-1px_var(--color-accent)]"
                        : s.metadataOnly
                          ? "hatched text-ink hover:brightness-95"
                          : shade
                            ? "bg-accent-soft text-ink hover:bg-accent hover:text-white"
                            : "bg-accent text-white hover:bg-accent-strong"
                    )}
                    style={{ left: `${(s.startSeconds / total) * 100}%`, width: `${((s.endSeconds - s.startSeconds) / total) * 100}%` }}
                  >
                    {/* In a course of hundreds of lessons most cuts are too thin for a number. */}
                    {share > 0.02 && <span className="tabular block truncate px-1.5 pt-1 text-[11px] font-bold">{s.position}</span>}
                    {s.failed && <span className="absolute inset-x-0 bottom-0 h-1 bg-bad" aria-hidden />}
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
      <div className={cx("tabular mt-1.5 text-xs text-muted", multi ? "hidden gap-2 sm:flex" : "flex justify-between")}>
        {multi ? (
          videos.map((v, i) => (
            <span key={v.key} className="min-w-3 truncate" style={{ flex: `${Math.max(v.duration, 1)} 1 0` }} title={v.title}>
              {i + 1}. {v.title}
            </span>
          ))
        ) : (
          <>
            <span>0:00</span>
            <span>{clock(videos[0]?.duration ?? 0)}</span>
          </>
        )}
      </div>
    </div>
  )
}
