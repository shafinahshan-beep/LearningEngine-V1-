import { clock } from "@learning-engine/lesson-player"
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router"

import { CountStrip } from "../components/Strip"
import { cx, LoadError, Loading, Message, quietButton } from "../components/ui"
import { useProgress, useStudent } from "../lib/account"
import { api, LEVELS, type CourseCard, type Level } from "../lib/api"
import { recentCourses, resumeLesson } from "../lib/progress"
import { length, lessons } from "../lib/time"

const PAGE_SIZE = 12
const control = "h-11 w-full rounded-lg bg-surface px-3 ring-1 ring-line focus:outline-none focus:ring-2 focus:ring-accent"

export function Catalog() {
  const [params, setParams] = useSearchParams()
  const search = params.get("search") ?? ""
  const category = params.get("category") ?? ""
  const level = params.get("level") ?? ""
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1)
  const filtered = Boolean(search || category || level)

  const set = (key: string, value: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      if (value) next.set(key, value)
      else next.delete(key)
      if (key !== "page") next.delete("page")
      return next
    }, { replace: key === "search" })

  const query = new URLSearchParams({ limit: String(PAGE_SIZE), page: String(page), ...(search && { search }), ...(category && { category }), ...(level in LEVELS && { level }) }).toString()
  const list = useQuery({ queryKey: ["courses", query], queryFn: () => api.courses(query), placeholderData: keepPreviousData })
  const categories = useQuery({ queryKey: ["categories"], queryFn: api.categories })
  const meta = list.data?.meta

  return (
    <>
      <title>Courses | Learning Engine</title>
      <div className="page py-10 sm:py-14">
        <h1 className="max-w-3xl text-4xl leading-[1.05] font-bold sm:text-6xl">Long tutorials, cut into lessons you can finish.</h1>
        <ContinueLearning />

        <section className="mt-12" aria-labelledby="all-courses">
          <h2 id="all-courses" className="text-2xl font-bold">All courses</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_12rem_12rem]">
            <SearchBox value={search} onChange={(v) => set("search", v)} />
            <select aria-label="Category" className={control} value={category} onChange={(e) => set("category", e.target.value)}>
              <option value="">Any category</option>
              {category && !categories.data?.some((c) => c.name === category) && <option>{category}</option>}
              {categories.data?.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.courseCount})</option>)}
            </select>
            <select aria-label="Level" className={control} value={level in LEVELS ? level : ""} onChange={(e) => set("level", e.target.value)}>
              <option value="">Any level</option>
              {(Object.keys(LEVELS) as Level[]).map((l) => <option key={l} value={l}>{l === "all-levels" ? "Suits all levels" : LEVELS[l]}</option>)}
            </select>
          </div>

          {list.error ? (
            <LoadError error={list.error} retry={() => void list.refetch()} />
          ) : !list.data ? (
            <Loading label="Loading courses…" />
          ) : list.data.data.length === 0 ? (
            filtered || page > 1 ? (
              <Message title="No courses match" action={<button className={quietButton} onClick={() => setParams({})}>Show all courses</button>}>
                Try a shorter search or another category.
              </Message>
            ) : (
              <Message title="No courses yet">New courses appear here as soon as they're published.</Message>
            )
          ) : (
            <ul className={cx("mt-4 divide-y divide-line border-y border-line transition-opacity", list.isPlaceholderData && "opacity-60")}>
              {list.data.data.map((c) => <CourseRow key={c.id} course={c} />)}
            </ul>
          )}

          {meta && meta.pages > 1 && (
            <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-4">
              <button className={cx(quietButton, "disabled:invisible")} disabled={page <= 1} onClick={() => set("page", page === 2 ? "" : String(page - 1))}>Previous</button>
              <span className="tabular text-muted">Page {meta.page} of {meta.pages}</span>
              <button className={cx(quietButton, "disabled:invisible")} disabled={page >= meta.pages} onClick={() => set("page", String(page + 1))}>Next</button>
            </nav>
          )}
        </section>
      </div>
    </>
  )
}

/** Searches shortly after typing stops, and follows the address when it changes some other way. */
function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  const [applied, setApplied] = useState(value)
  if (value !== applied) {
    setApplied(value)
    if (value !== text.trim()) setText(value)
  }
  useEffect(() => {
    if (text.trim() === value) return
    const timer = setTimeout(() => onChange(text.trim()), 300)
    return () => clearTimeout(timer)
  })
  return <input type="search" aria-label="Search courses" placeholder="Search courses" maxLength={100} className={control} value={text} onChange={(e) => setText(e.target.value)} />
}

function Thumbnail({ src, className }: { src: string; className?: string }) {
  return (
    <div className={cx("aspect-video shrink-0 overflow-hidden rounded-lg bg-ink", className)}>
      {src && <img src={src} alt="" loading="lazy" className="size-full object-cover" />}
    </div>
  )
}

function CourseRow({ course }: { course: CourseCard }) {
  const progress = useProgress()[course.id]
  const done = Math.min(progress?.done.length ?? 0, course.lessonCount)
  return (
    <li className="group relative grid gap-4 py-6 sm:grid-cols-[15rem_1fr] sm:gap-6">
      <Thumbnail src={course.thumbnailUrl} />
      <div className="flex min-w-0 flex-col">
        <h3 className="text-2xl leading-tight font-bold">
          <Link to={`/courses/${course.slug}`} className="group-hover:text-accent-strong after:absolute after:inset-0">{course.title}</Link>
        </h3>
        <p className="mt-1.5 line-clamp-2 max-w-2xl text-muted">{course.description}</p>
        <p className="tabular mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
          <span>{lessons(course.lessonCount)}</span>
          <span>{length(course.totalSeconds)}</span>
          <span>{LEVELS[course.level]}</span>
          <span>{course.category}</span>
          {done > 0 && <span className="font-bold">{done === course.lessonCount ? "Finished" : `${done} finished`}</span>}
        </p>
        <div className="mt-4 sm:mt-auto sm:pt-4"><CountStrip total={course.lessonCount} done={done} /></div>
      </div>
    </li>
  )
}

function ContinueLearning() {
  const progress = useProgress()
  const student = useStudent()
  const queries = useQueries({
    queries: recentCourses(progress, 3).map((id) => ({ queryKey: ["course", id], queryFn: () => api.course(id) })),
  })
  // Courses that were taken down, or are finished, simply don't show.
  const items = queries.flatMap(({ data: course }) => {
    const next = course && resumeLesson(course.modules.flatMap((m) => m.lessons), progress[course.id])
    return next ? [{ course, next }] : []
  })
  if (!items.length) return null
  return (
    <section className="mt-10" aria-labelledby="continue">
      <h2 id="continue" className="text-2xl font-bold">Continue where you left off</h2>
      <ul className="mt-4 flex flex-col gap-3 lg:flex-row">
        {items.map(({ course, next }) => (
          <li key={course.id} className="min-w-0 flex-1 lg:max-w-1/2">
            <Link to={`/courses/${course.slug}/lessons/${next.position}`} className="on-stage block h-full rounded-xl bg-ink p-5 text-white transition-colors hover:bg-stage-raised">
              <span className="block truncate text-white/70">{course.title}</span>
              <span className="font-display mt-1 block text-xl leading-snug font-bold">{next.position}. {next.title}</span>
              <span className="tabular mt-1 block text-white/70">{clock(next.durationSeconds)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {student === null && (
        <p className="mt-3 text-muted">
          Your progress is saved in this browser only. <Link to="/signup" className="font-bold text-accent-strong underline-offset-4 hover:underline">Create an account</Link> to keep it on all your devices.
        </p>
      )}
    </section>
  )
}
