import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router"

import { BuildBadge, Notice, PageHeader, Spinner, StatusBadge } from "../components/ui"
import { api, type Stats } from "../lib/api"
import { ago } from "../lib/time"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function Overview() {
  const { data, error, isLoading } = useQuery({
    queryKey: ["stats"],
    queryFn: () => api.get<Stats>("/admin/stats"),
    refetchInterval: (q) => ((q.state.data?.building ?? 0) > 0 ? 4000 : false),
  })
  if (isLoading) return <Spinner />
  if (error || !data) return <Notice tone="bad" title="The overview didn't load">{error?.message}</Notice>

  return (
    <>
      <PageHeader title="Overview">
        <Link to="/new" className="rounded-lg bg-accent px-3.5 py-2 text-sm font-bold text-white hover:bg-accent-strong">
          New course
        </Link>
      </PageHeader>

      {data.total === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface px-8 py-14 text-center">
          <h2 className="text-2xl font-bold">No courses yet</h2>
          <p className="mx-auto mt-2 max-w-md text-muted">Paste a YouTube video or playlist link. It gets cut into short lessons with notes, and waits here as a draft for you to review.</p>
          <Link to="/new" className="mt-6 inline-block rounded-lg bg-accent px-4 py-2.5 font-bold text-white hover:bg-accent-strong">
            Build the first course
          </Link>
        </div>
      ) : (
        <>
          <p className="font-display max-w-3xl text-2xl leading-snug font-semibold text-balance sm:text-[1.7rem]">
            {plural(data.total, "course")}:{" "}
            {[
              data.published > 0 && <Link key="p" to="/courses?status=published" className="text-ok hover:underline">{data.published} published</Link>,
              data.drafts > 0 && <Link key="d" to="/courses?status=draft" className="text-accent-strong hover:underline">{plural(data.drafts, "draft")} to review</Link>,
              data.unpublished > 0 && <Link key="u" to="/courses?status=unpublished" className="hover:underline">{data.unpublished} unpublished</Link>,
            ]
              .filter(Boolean)
              .flatMap((el, i) => (i ? [", ", el] : [el]))}
            .
            {data.building > 0 && <span className="text-muted"> {plural(data.building, "build")} running.</span>}
            {data.failed > 0 && (
              <Link to="/courses?state=failed" className="text-bad hover:underline"> {plural(data.failed, "build")} failed.</Link>
            )}
          </p>

          <section className="mt-12">
            <h2 className="mb-4 text-lg font-bold">Recent builds</h2>
            <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface ring-1 ring-line">
              {data.recentBuilds.map((b) => {
                const building = b.state !== "completed" && b.state !== "failed"
                return (
                  <li key={b.id}>
                    <Link to={building || b.state === "failed" ? `/courses/${b.id}/build` : `/courses/${b.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4 hover:bg-accent-wash/50">
                      <span className="min-w-0 flex-1 truncate font-bold">{b.title}</span>
                      <span className="text-sm text-muted">{ago(b.finishedAt ?? b.startedAt)}</span>
                      {b.state && <BuildBadge state={b.state} progress={building ? b.progress : undefined} />}
                      <StatusBadge status={b.status} />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        </>
      )}
    </>
  )
}
