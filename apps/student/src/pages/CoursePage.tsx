import { clock } from "@learning-engine/lesson-player"
import { useQuery } from "@tanstack/react-query"
import { Link, useParams } from "react-router"

import { CertificateOffer } from "../components/CertificateOffer"
import { CourseStrip } from "../components/Strip"
import { isMissing, LoadError, Loading, primaryButton, quietButton, Tick } from "../components/ui"
import { useProgress } from "../lib/account"
import { api, LEVELS } from "../lib/api"
import { resumeLesson } from "../lib/progress"
import { length, lessons } from "../lib/time"
import { NotFound } from "./NotFound"

export function CoursePage() {
  const { slug = "" } = useParams()
  const { data: course, error, refetch } = useQuery({ queryKey: ["course", slug], queryFn: () => api.course(slug) })
  const progress = useProgress()

  if (isMissing(error)) return <NotFound what="course" />
  if (!course) return <div className="page">{error ? <LoadError error={error} retry={() => void refetch()} /> : <Loading label="Loading the course…" />}</div>

  const all = course.modules.flatMap((m) => m.lessons)
  const saved = progress[course.id]
  const done = new Set(saved?.done)
  const doneCount = all.filter((l) => done.has(l.id)).length
  const next = resumeLesson(all, saved)
  const started = doneCount > 0 || all.some((l) => l.id === saved?.last)
  const target = next ?? all[0]

  return (
    <div className="page py-10 sm:py-14">
      <title>{`${course.title} | Learning Engine`}</title>
      <h1 className="max-w-4xl text-4xl leading-[1.08] font-bold sm:text-5xl">{course.title}</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted">{course.description}</p>
      <p className="tabular mt-4 flex flex-wrap gap-x-5 gap-y-1">
        <span>{lessons(course.lessonCount)}</span>
        <span>{length(course.totalSeconds)}</span>
        <span>{LEVELS[course.level]}</span>
        <span>{course.language}</span>
        <Link to={`/?category=${encodeURIComponent(course.category)}`} className="underline decoration-accent-soft underline-offset-4 hover:text-accent-strong">{course.category}</Link>
      </p>

      {target && (
        <>
          <div className="mt-8"><CourseStrip course={course} done={done} current={started ? next?.id : undefined} /></div>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Link to={`/courses/${course.slug}/lessons/${target.position}`} className={next ? primaryButton : quietButton}>
              {!next ? "Start again" : started ? `Continue with lesson ${target.position}` : "Start the course"}
            </Link>
            {started && <span className="tabular text-muted">{next ? `${doneCount} of ${lessons(all.length)} finished` : "You've finished this course"}</span>}
          </div>
          <CertificateOffer courseId={course.id} finished={!next} />
        </>
      )}

      <div className="mt-12 grid gap-12 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-10">
          {course.modules.map((m) => (
            <section key={m.id} aria-labelledby={`module-${m.id}`}>
              <h2 id={`module-${m.id}`} className="text-2xl font-bold">{m.title}</h2>
              {m.description && <p className="mt-1 max-w-2xl text-muted">{m.description}</p>}
              <ol className="mt-3 divide-y divide-line border-y border-line">
                {m.lessons.map((l) => (
                  <li key={l.id}>
                    <Link to={`/courses/${course.slug}/lessons/${l.position}`} className="group flex gap-4 py-3.5">
                      <Tick done={done.has(l.id)} className="mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-lg leading-snug font-bold group-hover:text-accent-strong">{l.position}. {l.title}</span>
                        {l.summary && <span className="mt-0.5 line-clamp-2 text-muted">{l.summary}</span>}
                      </span>
                      <span className="tabular mt-0.5 shrink-0 text-muted">{clock(l.durationSeconds)}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
        <aside className="space-y-8">
          <Facts title="What you'll learn" items={course.learningObjectives} />
          <Facts title="Before you start" items={course.prerequisites} />
          {course.targetAudience && (
            <section>
              <h2 className="text-xl font-bold">Who it's for</h2>
              <p className="mt-2 text-muted">{course.targetAudience}</p>
            </section>
          )}
          {course.overview && (
            <section>
              <h2 className="text-xl font-bold">About this course</h2>
              <p className="mt-2 whitespace-pre-line text-muted">{course.overview}</p>
            </section>
          )}
          {course.source.url && (
            <a href={course.source.url} target="_blank" rel="noreferrer" className="inline-block font-bold text-accent-strong underline-offset-4 hover:underline">
              See the original {course.source.type === "playlist" ? "playlist" : "video"} on YouTube
            </a>
          )}
        </aside>
      </div>
    </div>
  )
}

function Facts({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <section>
      <h2 className="text-xl font-bold">{title}</h2>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted marker:text-accent-soft">
        {items.map((t, i) => <li key={i}>{t}</li>)}
      </ul>
    </section>
  )
}
