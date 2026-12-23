import { clock } from "@learning-engine/lesson-player"
import { Link } from "react-router"

import type { Course } from "../lib/api"
import { cx } from "./ui"

/** With more lessons than this, cuts are too thin for a number, and the gaps between them would fill a phone's screen. */
const MANY = 80

/** A course as one bar cut into lessons, sized by length and grouped by module. Finished lessons are highlighted. */
export function CourseStrip({ course, done, current }: { course: Course; done: Set<string>; current?: string }) {
  const many = course.modules.reduce((n, m) => n + m.lessons.length, 0) > MANY
  return (
    <div className={cx("flex h-12", many ? "gap-0.5 sm:gap-1" : "gap-1.5 sm:gap-2")} role="group" aria-label="Lessons in this course">
      {course.modules.filter((m) => m.lessons.length).map((m) => (
        <div key={m.id} className={cx("flex min-w-0", many ? "gap-0 sm:gap-px" : "gap-0.5")} style={{ flex: `${m.lessons.reduce((t, l) => t + l.durationSeconds, 0)} 1 0` }}>
          {m.lessons.map((l) => (
            <Link
              key={l.id}
              to={`/courses/${course.slug}/lessons/${l.position}`}
              title={`${l.position}. ${l.title} (${clock(l.durationSeconds)})`}
              aria-label={`Lesson ${l.position}: ${l.title}${done.has(l.id) ? ", finished" : ""}`}
              className={cx(
                "tabular min-w-0 overflow-hidden pt-1 text-center text-xs font-bold text-ink transition-colors focus-visible:z-10",
                many ? "rounded-[2px]" : "rounded-[5px]",
                done.has(l.id) ? "bg-marker hover:brightness-95" : "bg-todo hover:bg-accent-soft",
                l.id === current && "shadow-[inset_0_-5px_0_var(--color-accent)]"
              )}
              style={{ flex: `${l.durationSeconds} 1 0` }}
            >
              {!many && <span className="hidden sm:inline">{l.position}</span>}
            </Link>
          ))}
        </div>
      ))}
    </div>
  )
}

/** The small version for lists, where only counts are known: one equal cut per lesson. */
export function CountStrip({ total, done }: { total: number; done: number }) {
  if (total > MANY) {
    return <div className="h-2.5 overflow-hidden rounded-[2px] bg-todo" aria-hidden><div className="h-full bg-marker" style={{ width: `${(done / total) * 100}%` }} /></div>
  }
  return (
    <div className="flex h-2.5 gap-0.5" aria-hidden>
      {Array.from({ length: total }, (_, i) => <span key={i} className={cx("min-w-0 flex-1 rounded-[2px]", i < done ? "bg-marker" : "bg-todo")} />)}
    </div>
  )
}
