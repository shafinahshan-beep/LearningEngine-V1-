import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useParams } from "react-router"

import { BuildBadge, Button, Notice, PageHeader, ProgressBar, Spinner, cx } from "../components/ui"
import { api, type BuildStatus, type LogRow } from "../lib/api"

const seconds = (r: LogRow) => (r.finishedAt ? Math.max(0, Math.round((new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) / 1000)) : null)

function took(s: number | null) {
  if (s === null) return ""
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

/** The pipeline's phases, in the order they run. Lesson-note steps are folded into one group. */
const PHASES: { key: string; title: string; match: (step: string) => boolean }[] = [
  { key: "source", title: "YouTube source", match: (s) => s === "metadata" },
  { key: "captions", title: "Captions", match: (s) => s.startsWith("captions:") },
  { key: "plan", title: "Lesson plan", match: (s) => s.startsWith("plan:") || s === "lessons" },
  { key: "modules", title: "Modules", match: (s) => s === "modules" },
  { key: "notes", title: "Lesson notes", match: (s) => s.startsWith("lesson:") },
  { key: "details", title: "Course description", match: (s) => s === "details" },
]

function StepIcon({ state }: { state: LogRow["state"] | "waiting" }) {
  if (state === "done")
    return (
      <svg viewBox="0 0 16 16" className="size-4 text-ok" aria-label="Done">
        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  if (state === "failed")
    return (
      <svg viewBox="0 0 16 16" className="size-4 text-bad" aria-label="Failed">
        <path d="M4.5 4.5l7 7m0-7l-7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  if (state === "interrupted")
    return (
      <svg viewBox="0 0 16 16" className="size-4 text-warn" aria-label="Interrupted">
        <path d="M5.5 4v8m5-8v8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  if (state === "running") return <span className="block size-3.5 animate-spin rounded-full border-2 border-accent border-r-transparent" aria-label="Running" />
  return <span className="block size-2.5 rounded-full border-2 border-line" aria-label="Waiting" />
}

export function Build() {
  const { id = "" } = useParams()
  const qc = useQueryClient()
  const { data, error, isLoading } = useQuery({
    queryKey: ["build", id],
    queryFn: () => api.get<BuildStatus>(`/admin/courses/${id}/build-log`),
    refetchInterval: (q) => {
      const s = q.state.data
      return !s || s.running || (!s.stalled && !["completed", "failed"].includes(s.generation.state)) ? 2000 : false
    },
  })
  const rebuild = useMutation({
    mutationFn: () => api.post(`/admin/courses/${id}/rebuild`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["build", id] }),
  })

  if (isLoading) return <Spinner />
  if (error || !data) return <Notice tone="bad" title="The build log didn't load">{error?.message}</Notice>

  const g = data.generation
  const done = g.state === "completed"
  const failed = g.state === "failed"
  const canRebuild = failed || data.stalled || (done && data.log.some((r) => r.state === "failed"))

  return (
    <>
      <PageHeader title={data.title} back={<Link to={done ? `/courses/${id}` : "/courses"} className="text-muted hover:text-ink">{done ? "Back to the course" : "All courses"}</Link>}>
        <BuildBadge state={g.state} stalled={data.stalled} />
        {done && (
          <Link to={`/courses/${id}`} className="rounded-lg bg-accent px-3.5 py-2 text-sm font-bold text-white hover:bg-accent-strong">
            Review the course
          </Link>
        )}
      </PageHeader>

      <section className="mb-8 rounded-2xl bg-surface p-6 ring-1 ring-line">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-display text-xl font-semibold">{data.stalled ? "This build stopped" : g.stage || "Waiting to start"}</p>
          <p className="tabular font-display text-3xl font-bold text-accent-strong">{g.progress}%</p>
        </div>
        <ProgressBar value={g.progress} tone={failed ? "bad" : done ? "ok" : "accent"} />
        {g.attempts > 1 && <p className="mt-3 text-sm text-muted">Attempt {g.attempts}. Steps finished earlier are kept.</p>}
      </section>

      <div className="mb-8 space-y-3">
        {failed && g.error && (
          <Notice tone="bad" title="The build failed" action={<Button busy={rebuild.isPending} onClick={() => rebuild.mutate()}>Rebuild</Button>}>
            {g.error}
          </Notice>
        )}
        {data.noWorker && (
          <Notice tone="warn" title="No worker is running">
            This build is waiting in the queue, but nothing is processing builds. Start the API with RUN_WORKER=true, or run <code>npm run worker</code>.
          </Notice>
        )}
        {data.stalled && !failed && (
          <Notice tone="warn" title="Nothing is working on this course" action={<Button busy={rebuild.isPending} onClick={() => rebuild.mutate()}>Resume build</Button>}>
            The worker stopped before the build finished, for example after a restart. Resuming keeps every finished step.
          </Notice>
        )}
        {done && g.warnings.map((w) => <Notice key={w} tone="warn">{w}</Notice>)}
        {done && canRebuild && !failed && (
          <Notice tone="accent" action={<Button busy={rebuild.isPending} onClick={() => rebuild.mutate()}>Retry failed lessons</Button>}>Some lessons have no notes yet.</Notice>
        )}
        {rebuild.error && <Notice tone="bad">{rebuild.error.message}</Notice>}
      </div>

      <ol className="space-y-6">
        {PHASES.map((phase) => {
          const rows = data.log.filter((r) => phase.match(r.step))
          const state = rows.some((r) => r.state === "failed") ? "failed" : rows.some((r) => r.state === "running") ? "running" : rows.some((r) => r.state === "interrupted") ? "interrupted" : rows.length && rows.every((r) => r.state === "done") ? "done" : "waiting"
          const doneCount = rows.filter((r) => r.state === "done").length
          return (
            <li key={phase.key} className="grid grid-cols-[1.5rem_1fr] gap-x-3">
              <span className="mt-1 flex justify-center"><StepIcon state={state} /></span>
              <div>
                <h2 className={cx("text-lg font-bold", state === "waiting" && "text-muted")}>
                  {phase.title}
                  {rows.length > 1 && <span className="tabular ml-2 text-sm font-normal text-muted">{doneCount} of {rows.length}</span>}
                </h2>
                {rows.length > 0 && (
                  <ul className={cx("mt-2 divide-y divide-line rounded-xl bg-surface ring-1 ring-line", phase.key === "notes" && rows.length > 8 && "max-h-96 overflow-y-auto")}>
                    {rows.map((r) => (
                      <li key={r._id} className="grid grid-cols-[1rem_1fr_auto] items-start gap-3 px-4 py-2.5 text-[15px]">
                        <span className="mt-1"><StepIcon state={r.state} /></span>
                        <div className="min-w-0">
                          <p className={cx("truncate", r.state === "failed" && "text-bad")}>{r.label}{r.state === "interrupted" && <span className="text-warn"> (interrupted)</span>}</p>
                          {r.detail && <p className={cx("text-sm", r.state === "failed" ? "text-bad/80" : "text-muted")}>{r.detail}</p>}
                        </div>
                        <span className="tabular text-sm text-muted">{took(seconds(r))}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </>
  )
}
