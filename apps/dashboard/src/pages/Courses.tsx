import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router"

import { BuildBadge, Button, Input, Notice, PageHeader, Select, Spinner, StatusBadge } from "../components/ui"
import { api, type CourseRow } from "../lib/api"
import { ago, length } from "../lib/time"

export function Courses() {
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get("search") ?? "")
  const status = params.get("status") ?? ""
  const state = params.get("state") ?? ""
  const page = Number(params.get("page") ?? 1)

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key !== "page") next.delete("page")
    setParams(next, { replace: true })
  }

  // Search as you type, a moment after the last key.
  useEffect(() => {
    const t = setTimeout(() => search !== (params.get("search") ?? "") && set("search", search.trim()), 300)
    return () => clearTimeout(t)
  })

  const query = new URLSearchParams({ limit: "20", page: String(page) })
  for (const k of ["search", "status", "state"]) if (params.get(k)) query.set(k, params.get(k)!)
  const { data, error, isLoading, isFetching } = useQuery({
    queryKey: ["courses", query.toString()],
    queryFn: () => api.page<CourseRow>(`/admin/courses?${query}`),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => (q.state.data?.data.some((c) => !["completed", "failed"].includes(c.generation.state)) ? 4000 : false),
  })

  return (
    <>
      <PageHeader title="Courses">
        <Link to="/new" className="rounded-lg bg-accent px-3.5 py-2 text-sm font-bold text-white hover:bg-accent-strong">
          New course
        </Link>
      </PageHeader>

      <div className="mb-5 flex flex-wrap gap-3">
        <Input type="search" placeholder="Search titles and categories" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" aria-label="Search courses" />
        <Select value={status} onChange={(e) => set("status", e.target.value)} className="w-auto!" aria-label="Status">
          <option value="">Any status</option>
          <option value="draft">Drafts</option>
          <option value="published">Published</option>
          <option value="unpublished">Unpublished</option>
        </Select>
        <Select value={state} onChange={(e) => set("state", e.target.value)} className="w-auto!" aria-label="Build">
          <option value="">Any build</option>
          <option value="completed">Built</option>
          <option value="failed">Failed</option>
          <option value="writing">Writing notes</option>
          <option value="planning">Planning</option>
          <option value="queued">Waiting</option>
        </Select>
        {isFetching && !isLoading && <span className="self-center text-sm text-muted">Updating…</span>}
      </div>

      {isLoading ? (
        <Spinner />
      ) : error || !data ? (
        <Notice tone="bad" title="Courses didn't load">{error?.message}</Notice>
      ) : data.data.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface px-8 py-12 text-center text-muted">
          {params.toString() ? "No courses match these filters." : "No courses yet."}{" "}
          <Link to="/new" className="font-bold text-accent-strong hover:underline">Build one from a YouTube link</Link>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl bg-surface ring-1 ring-line">
            <table className="w-full min-w-[52rem] text-left text-[15px] [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead className="border-b border-line text-sm text-muted">
                <tr>
                  <th className="px-5 py-3 font-bold">Course</th>
                  <th className="px-3 py-3 font-bold">Status</th>
                  <th className="px-3 py-3 font-bold">Build</th>
                  <th className="px-3 py-3 text-right font-bold">Lessons</th>
                  <th className="px-3 py-3 text-right font-bold">Length</th>
                  <th className="px-3 py-3 text-right font-bold">Learners</th>
                  <th className="px-3 py-3 text-right font-bold">Finished</th>
                  <th className="px-5 py-3 text-right font-bold">Changed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.data.map((c) => {
                  const done = c.generation.state === "completed"
                  return (
                    <tr key={c.id} className="hover:bg-accent-wash/40">
                      <td className="max-w-[18rem] px-5 py-3.5">
                        <Link to={done ? `/courses/${c.id}` : `/courses/${c.id}/build`} className="block truncate font-bold hover:text-accent-strong">
                          {c.title}
                        </Link>
                        <span className="text-sm text-muted">
                          {c.category}, {c.source.type === "playlist" ? "playlist" : "single video"}
                        </span>
                      </td>
                      <td className="px-3"><StatusBadge status={c.status} /></td>
                      <td className="px-3"><BuildBadge state={c.generation.state} progress={done ? undefined : c.generation.progress} /></td>
                      <td className="tabular px-3 text-right">{c.lessonCount || "–"}</td>
                      <td className="tabular px-3 text-right">{c.totalSeconds ? length(c.totalSeconds) : "–"}</td>
                      <td className="tabular px-3 text-right">
                        {c.learners ? <Link to={`/courses/${c.id}?tab=learners`} className="font-bold text-accent-strong hover:underline" aria-label={`${c.learners} learners in ${c.title}`}>{c.learners}</Link> : "–"}
                      </td>
                      <td className="tabular px-3 text-right">{c.learners ? c.finished : "–"}</td>
                      <td className="px-5 text-right text-sm text-muted">{ago(c.updatedAt)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {data.meta.pages > 1 && (
            <div className="mt-4 flex items-center justify-between text-sm text-muted">
              <span className="tabular">Page {data.meta.page} of {data.meta.pages}, {data.meta.total} courses</span>
              <div className="flex gap-2">
                <Button disabled={page <= 1} onClick={() => set("page", String(page - 1))}>Previous</Button>
                <Button disabled={page >= data.meta.pages} onClick={() => set("page", String(page + 1))}>Next</Button>
              </div>
            </div>
          )}
        </>
      )}
    </>
  )
}
