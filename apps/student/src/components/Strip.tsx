import { Link } from "react-router"

import type { Course } from "../lib/api"
import { length } from "../lib/time"
import { cx } from "./ui"

/** A course as one bar cut into lessons, sized by length and grouped by module. Finished lessons are highlighted. */
export function CourseStrip({ course, done, current }: { course: Course; done: Set<string>; current?: string }) {
  return (
    <div className="flex h-12 gap-1.5 sm:gap-2" role="group" aria-label="Lessons in this course">
      {course.modules.filter((m) => m.lessons.length).map((m) => (
        <div key={m.id} className="flex min-w-0 gap-0.5" style={{ flex: `${m.lessons.reduce((t, l) => t + l.durationSeconds, 0)} 1 0` }}>
          {m.lessons.map((l) => (
            <Link
              key={l.id}
              to={`/courses/${course.slug}/lessons/${l.position}`}
              title={`${l.position}. ${l.title} (${length(l.durationSeconds)})`}
              aria-label={`Lesson ${l.position}: ${l.title}${done.has(l.id) ? ", finished" : ""}`}
              className={cx(
                "tabular min-w-0 overflow-hidden rounded-[5px] pt-1 text-center text-xs font-bold text-ink transition-colors focus-visible:z-10",
                done.has(l.id) ? "bg-marker hover:brightness-95" : "bg-todo hover:bg-accent-soft",
                l.id === current && "shadow-[inset_0_-5px_0_var(--color-accent)]"
              )}
              style={{ flex: `${l.durationSeconds} 1 0` }}
            >
              <span className="hidden sm:inline">{l.position}</span>
            </Link>
          ))}
        </div>
      ))}
    </div>
  )
}

/** The small version for lists, where only counts are known: one equal cut per lesson. */
export function CountStrip({ total, done }: { total: number; done: number }) {
  return (
    <div className="flex h-2.5 gap-0.5" aria-hidden>
      {Array.from({ length: total }, (_, i) => <span key={i} className={cx("min-w-0 flex-1 rounded-[2px]", i < done ? "bg-marker" : "bg-todo")} />)}
    </div>
  )
}
