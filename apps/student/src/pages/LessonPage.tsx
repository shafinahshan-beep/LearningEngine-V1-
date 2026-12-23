import { clock, LessonPlayer } from "@learning-engine/lesson-player"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { Link, useLocation, useNavigate, useParams } from "react-router"

import { KeyTerms, NotesView } from "../components/NotesView"
import { Quiz } from "../components/Quiz"
import { cx, isMissing, LoadError, Loading, primaryButton, quietButton, Tick } from "../components/ui"
import { setDone, useProgress, visit } from "../lib/account"
import { api, type Course } from "../lib/api"
import { NotFound } from "./NotFound"

export function LessonPage() {
  const { slug = "", position = "" } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { data: lesson, error, refetch } = useQuery({ queryKey: ["lesson", slug, position], queryFn: () => api.lesson(slug, position) })
  const { data: course } = useQuery({ queryKey: ["course", slug], queryFn: () => api.course(slug) })
  const progress = useProgress()

  const courseId = lesson?.course.id
  const lessonId = lesson?.id
  useEffect(() => {
    if (courseId && lessonId) void visit(courseId, lessonId)
  }, [courseId, lessonId])

  if (isMissing(error)) return <NotFound what="lesson" />
  if (!lesson) return <div className="page">{error ? <LoadError error={error} retry={() => void refetch()} /> : <Loading label="Loading the lesson…" />}</div>

  const courseUrl = `/courses/${lesson.course.slug}`
  const done = new Set(progress[lesson.course.id]?.done)
  const isDone = done.has(lesson.id)
  const nextTitle = course?.modules.flatMap((m) => m.lessons).find((l) => l.position === lesson.nextPosition)?.title
  const finish = (playNext = false) => {
    void setDone(lesson.course.id, lesson.id, true)
    void navigate(lesson.nextPosition ? `${courseUrl}/lessons/${lesson.nextPosition}` : courseUrl, { state: { play: playNext } })
  }

  return (
    <>
      <title>{`${lesson.position}. ${lesson.title} | ${lesson.course.title}`}</title>
      <div className="on-stage bg-ink pb-6 text-white sm:pb-8">
        <div className="page">
          <Link to={courseUrl} className="inline-block py-3 text-white/75 underline-offset-4 hover:text-white hover:underline">{lesson.course.title}</Link>
          <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
            <div className="-mx-4 self-start overflow-hidden bg-black sm:mx-0 sm:rounded-lg">
              <LessonPlayer
                key={lesson.id}
                videoId={lesson.videoId}
                startSeconds={lesson.startSeconds}
                endSeconds={lesson.endSeconds}
                title={lesson.title}
                startNow={(location.state as { play?: boolean } | null)?.play === true}
                next={{ label: lesson.nextPosition ? "Play next lesson" : "Finish the course", title: nextTitle, onSelect: () => finish(true) }}
              />
            </div>
            {course && <LessonList course={course} current={lesson.id} done={done} />}
          </div>
        </div>
      </div>

      <div className="page grid gap-10 py-8 sm:py-10 lg:grid-cols-[1fr_20rem]">
        <article className="min-w-0 max-w-[68ch]">
          <p className="tabular text-muted">Lesson {lesson.position} of {lesson.course.lessonCount}, {clock(lesson.durationSeconds)}</p>
          <h1 className="mt-1 text-3xl leading-tight font-bold sm:text-4xl">{lesson.title}</h1>
          <button type="button" aria-pressed={isDone} aria-label="Mark as finished" onClick={() => void setDone(lesson.course.id, lesson.id, !isDone)} className="mt-4 inline-flex items-center gap-2.5 font-bold hover:text-accent-strong">
            <Tick done={isDone} />
            {isDone ? "Finished" : "Mark as finished"}
          </button>

          <div className="mt-8">
            {lesson.notes ? (
              <NotesView notes={lesson.notes} />
            ) : (
              <>
                {lesson.summary && <p className="text-lg leading-relaxed">{lesson.summary}</p>}
                <p className={cx("text-muted", lesson.summary && "mt-4")}>
                  {lesson.sourceQuality === "metadata-only" ? "This video has no captions, so there are no notes for this lesson." : "There are no written notes for this lesson."}
                </p>
              </>
            )}
          </div>

          {lesson.notes && lesson.notes.keyTerms.length > 0 && <div className="mt-8 lg:hidden"><KeyTerms terms={lesson.notes.keyTerms} /></div>}

          {lesson.quiz && lesson.quiz.length > 0 && <Quiz key={lesson.id} questions={lesson.quiz} />}

          <nav aria-label="Lesson" className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
            {lesson.previousPosition ? <Link to={`${courseUrl}/lessons/${lesson.previousPosition}`} className={quietButton}>Previous lesson</Link> : <Link to={courseUrl} className={quietButton}>Course overview</Link>}
            <button type="button" className={primaryButton} onClick={() => finish()}>{lesson.nextPosition ? (isDone ? "Next lesson" : "Finish and go to next") : "Finish the course"}</button>
          </nav>
        </article>
        <aside className="hidden lg:block">{lesson.notes && lesson.notes.keyTerms.length > 0 && <KeyTerms terms={lesson.notes.keyTerms} />}</aside>
      </div>
    </>
  )
}

/** Every lesson, beside the video on wide screens and folded away on small ones. */
function LessonList({ course, current, done }: { course: Course; current: string; done: Set<string> }) {
  const all = course.modules.flatMap((m) => m.lessons)
  const scroller = useRef<HTMLOListElement>(null)
  // Keep the current lesson in sight, scrolling only the list and never the page.
  useEffect(() => {
    const list = scroller.current
    const active = list?.querySelector<HTMLElement>("[aria-current]")
    if (list && active) list.scrollTop += active.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 3
  }, [current])
  const items = course.modules.map((m) => (
    <li key={m.id}>
      <p className="px-3 pt-4 pb-1 text-white/65">{m.title}</p>
      <ol>
        {m.lessons.map((l) => (
          <li key={l.id}>
            <Link
              to={`/courses/${course.slug}/lessons/${l.position}`}
              aria-current={l.id === current ? "page" : undefined}
              className={cx("flex gap-3 rounded-lg px-3 py-2 leading-snug hover:bg-stage-raised", l.id === current && "bg-stage-raised font-bold")}
            >
              <Tick done={done.has(l.id)} className="size-5!" />
              <span className="min-w-0 flex-1">{l.position}. {l.title}</span>
            </Link>
          </li>
        ))}
      </ol>
    </li>
  ))
  const summary = `${all.filter((l) => done.has(l.id)).length} of ${all.length} lessons finished`
  return (
    <>
      <details className="rounded-lg bg-stage-raised/60 lg:hidden">
        <summary className="tabular cursor-pointer px-3 py-3 font-bold">{summary}</summary>
        <ol className="max-h-96 overflow-y-auto pb-3">{items}</ol>
      </details>
      <nav aria-label="Lessons" className="relative hidden lg:block">
        {/* Absolute, so the video sets the row's height and a long list scrolls inside it. */}
        <div className="absolute inset-0 flex flex-col">
          <p className="tabular px-3 font-bold">{summary}</p>
          <ol ref={scroller} className="-mt-1 min-h-0 flex-1 overflow-y-auto">{items}</ol>
        </div>
      </nav>
    </>
  )
}
