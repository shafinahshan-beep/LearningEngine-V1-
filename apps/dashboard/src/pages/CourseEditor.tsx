import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { Link, useNavigate, useParams, useSearchParams } from "react-router"

import { CourseDetailsForm } from "../components/CourseDetailsForm"
import { CutStrip } from "../components/CutStrip"
import { LearnersPanel } from "../components/LearnersPanel"
import { LessonPanel } from "../components/LessonPanel"
import { QuizBar } from "../components/QuizBar"
import { Badge, BuildBadge, Button, Input, Notice, PageHeader, Spinner, StatusBadge, cx } from "../components/ui"
import { api, type Lesson, type Module, type ReviewCourse } from "../lib/api"
import { clock, length } from "../lib/time"

function NotesBadge({ lesson }: { lesson: Lesson }) {
  if (lesson.sourceQuality === "metadata-only") return <Badge tone="warn">metadata-only</Badge>
  if (lesson.notesStatus === "failed") return <Badge tone="bad">Notes failed</Badge>
  if (lesson.notesStatus === "pending") return <Badge>Notes pending</Badge>
  if (lesson.notesStatus === "skipped") return <Badge tone="warn">Little speech</Badge>
  return null
}

function QuizBadge({ lesson }: { lesson: Lesson }) {
  if (lesson.quizJob === "queued") return <Badge>Writing quiz</Badge>
  if (lesson.quiz.length > 0) return lesson.quizApproved ? <Badge tone="ok">Quiz</Badge> : <Badge tone="warn">Quiz to review</Badge>
  if (lesson.quizJob === "failed") return <Badge tone="bad">Quiz failed</Badge>
  return null
}

function ModuleTitle({ courseId, module }: { courseId: string; module: Module }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(module.title)
  const save = useMutation({
    mutationFn: () => api.patch(`/admin/courses/${courseId}/modules/${module.id}`, { title: title.trim() }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["course", courseId] })
      setEditing(false)
    },
  })
  if (!editing)
    return (
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold">
          <span className="tabular mr-2 text-muted">{module.position}</span>
          {module.title}
        </h3>
        <button className="text-sm text-muted hover:text-accent-strong" onClick={() => setEditing(true)} aria-label={`Rename module ${module.position}`}>
          Rename
        </button>
      </div>
    )
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (title.trim()) save.mutate()
  }
  return (
    <form onSubmit={submit} className="flex gap-2">
      <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={150} aria-label="Module title" />
      <Button variant="primary" type="submit" busy={save.isPending}>Save</Button>
      <Button type="button" onClick={() => { setTitle(module.title); setEditing(false) }}>Cancel</Button>
    </form>
  )
}

function Actions({ course }: { course: ReviewCourse }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["course", course.id] }), qc.invalidateQueries({ queryKey: ["courses"] }), qc.invalidateQueries({ queryKey: ["stats"] })])
  const publish = useMutation({ mutationFn: () => api.patch(`/admin/courses/${course.id}/publish`), onSuccess: refresh })
  const unpublish = useMutation({ mutationFn: () => api.patch(`/admin/courses/${course.id}/unpublish`), onSuccess: refresh })
  const remove = useMutation({
    mutationFn: () => api.delete(`/admin/courses/${course.id}`),
    onSuccess: async () => {
      await refresh()
      navigate("/courses", { replace: true })
    },
  })
  const error = publish.error ?? unpublish.error ?? remove.error

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/courses/${course.id}/build`} className="pr-2 text-sm text-muted hover:text-ink">Build log</Link>
        {confirmDelete ? (
          <>
            <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>Delete for good</Button>
            <Button onClick={() => setConfirmDelete(false)}>Keep it</Button>
          </>
        ) : (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>Delete</Button>
        )}
        {course.status === "published" ? (
          <Button busy={unpublish.isPending} onClick={() => unpublish.mutate()}>Unpublish</Button>
        ) : (
          <Button variant="primary" busy={publish.isPending} onClick={() => publish.mutate()} disabled={course.generation.state !== "completed"}>
            Publish
          </Button>
        )}
      </div>
      {confirmDelete && <p className="text-sm text-bad">Deletes the course, its lessons and notes. The videos' captions stay cached.</p>}
      {error && <p className="text-sm text-bad" role="alert">{error.message}</p>}
    </div>
  )
}

export function CourseEditor() {
  const { id = "" } = useParams()
  const [params, setParams] = useSearchParams()
  const tab = ["learners", "details"].find((t) => t === params.get("tab")) ?? "lessons"
  const { data: course, error, isLoading } = useQuery({
    queryKey: ["course", id],
    queryFn: () => api.get<ReviewCourse>(`/admin/courses/${id}`),
    // Quizzes are written in the background; follow along until the last one is done.
    refetchInterval: (q) => (q.state.data?.modules.some((m) => m.lessons.some((l) => l.quizJob === "queued")) ? 3000 : false),
  })

  const lessons = useMemo(() => (course ? [...course.modules.flatMap((m) => m.lessons), ...course.unassignedLessons].sort((a, b) => a.position - b.position) : []), [course])
  const selectedId = params.get("lesson") ?? lessons[0]?._id
  const selected = lessons.find((l) => l._id === selectedId) ?? lessons[0]
  const scrollToSelected = useRef(false)
  const select = (lessonId: string, fromStrip = false) => {
    scrollToSelected.current = fromStrip
    const next = new URLSearchParams(params)
    next.set("lesson", lessonId)
    setParams(next, { replace: true })
  }

  // A lesson picked on the strip is brought into view in the list (never on page load).
  useEffect(() => {
    if (selected && scrollToSelected.current) {
      scrollToSelected.current = false
      document.getElementById(`lesson-${selected._id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    }
  }, [selected])

  if (isLoading) return <Spinner />
  if (error || !course) return <Notice tone="bad" title="The course didn't load">{error?.message}</Notice>

  const videoById = new Map(course.videos.map((v) => [v.youtubeId, v]))
  const multiVideo = course.videos.length > 1
  const setTab = (t: string) => {
    const next = new URLSearchParams(params)
    if (t === "lessons") next.delete("tab")
    else next.set("tab", t)
    setParams(next, { replace: true })
  }

  return (
    <>
      <PageHeader title={course.title} back={<Link to="/courses" className="text-muted hover:text-ink">All courses</Link>}>
        <Actions course={course} />
      </PageHeader>

      <div className="-mt-4 mb-6 flex flex-wrap items-center gap-2 text-[15px] text-muted">
        <StatusBadge status={course.status} />
        <BuildBadge state={course.generation.state} progress={course.generation.progress} />
        <span className="tabular">
          {lessons.length} {lessons.length === 1 ? "lesson" : "lessons"} in {course.modules.length} {course.modules.length === 1 ? "module" : "modules"}, {length(course.totalSeconds)} from {multiVideo ? `${course.videos.length} videos` : "one video"}
        </span>
        <a href={course.source.url} target="_blank" rel="noreferrer" className="text-accent-strong hover:underline">Source on YouTube</a>
      </div>

      {course.generation.warnings.length > 0 && (
        <div className="mb-6 space-y-2">{course.generation.warnings.map((w) => <Notice key={w}>{w}</Notice>)}</div>
      )}

      <div className="mb-6 flex gap-1 border-b border-line" role="tablist">
        {[["lessons", "Lessons"], ["learners", "Learners"], ["details", "Course details"]].map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key!)}
            className={cx("-mb-px border-b-2 px-3 py-2.5 font-bold transition-colors", tab === key ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink")}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "details" ? (
        <CourseDetailsForm course={course} />
      ) : tab === "learners" ? (
        <LearnersPanel courseId={course.id} published={course.status === "published"} />
      ) : lessons.length === 0 ? (
        <Notice tone="accent" title="No lessons yet">This course hasn't been built. <Link className="underline" to={`/courses/${id}/build`}>Open the build log</Link></Notice>
      ) : (
        <>
          <section className="mb-8">
            <CutStrip
              selected={selected?._id}
              onSelect={(key) => select(key, true)}
              videos={course.videos.map((v) => ({
                key: v.youtubeId,
                title: v.title,
                duration: v.durationSeconds,
                segments: lessons
                  .filter((l) => l.videoId === v.youtubeId)
                  .map((l) => ({ key: l._id, position: l.position, title: l.title, startSeconds: l.startSeconds, endSeconds: l.endSeconds, metadataOnly: l.sourceQuality === "metadata-only", failed: l.notesStatus === "failed" })),
              }))}
            />
          </section>

          <QuizBar courseId={course.id} lessons={lessons} />

          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="space-y-7">
              {course.modules.map((m) => (
                <section key={m.id}>
                  <ModuleTitle courseId={course.id} module={m} />
                  <ol className="mt-2 divide-y divide-line overflow-hidden rounded-xl bg-surface ring-1 ring-line">
                    {m.lessons.map((l) => {
                      const active = l._id === selected?._id
                      return (
                        <li key={l._id} id={`lesson-${l._id}`}>
                          <button
                            onClick={() => select(l._id)}
                            aria-current={active}
                            className={cx("grid w-full grid-cols-[2rem_1fr] gap-x-2 px-4 py-3 text-left transition-colors", active ? "bg-accent-wash" : "hover:bg-paper")}
                          >
                            <span className={cx("tabular pt-0.5 font-bold", active ? "text-accent-strong" : "text-muted")}>{l.position}</span>
                            <span className="min-w-0">
                              <span className="block font-bold text-pretty">{l.title}</span>
                              <span className="tabular mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                                <span>{clock(l.startSeconds)} – {clock(l.endSeconds)}</span>
                                <span>{length(l.endSeconds - l.startSeconds)}</span>
                                {multiVideo && <span className="max-w-[14rem] truncate">{videoById.get(l.videoId)?.title}</span>}
                                <NotesBadge lesson={l} />
                                <QuizBadge lesson={l} />
                              </span>
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ol>
                </section>
              ))}
            </div>
            <div className="lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto lg:rounded-2xl">
              {selected && (
                <LessonPanel
                  key={selected._id}
                  courseId={course.id}
                  lesson={selected}
                  videoTitle={videoById.get(selected.videoId)?.title ?? selected.videoId}
                  videoSeconds={videoById.get(selected.videoId)?.durationSeconds ?? 0}
                />
              )}
            </div>
          </div>
        </>
      )}
    </>
  )
}
