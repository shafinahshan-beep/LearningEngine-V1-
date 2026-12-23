import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router"

import { api, type CourseInsights } from "../lib/api"
import { Notice, Spinner } from "./ui"

/** How far learners got in a course, lesson by lesson. The bars show the one thing to act on: where people stop. */
export function LearnersPanel({ courseId, published }: { courseId: string; published: boolean }) {
  const { data, error, isLoading } = useQuery({ queryKey: ["insights", courseId], queryFn: () => api.get<CourseInsights>(`/admin/courses/${courseId}/insights`) })
  if (isLoading) return <Spinner />
  if (error || !data) return <Notice tone="bad" title="The learner numbers didn't load">{error?.message}</Notice>
  if (data.learners === 0)
    return (
      <div className="rounded-2xl border border-dashed border-line bg-surface px-8 py-12 text-center">
        <h2 className="text-xl font-bold">No learners yet</h2>
        <p className="mx-auto mt-2 max-w-md text-muted">
          {published ? "Once people with an account open a lesson, you'll see here how far they get." : "Publish the course so learners can find it. You'll see here how far they get."}
        </p>
      </div>
    )

  const most = Math.max(...data.lessons.map((l) => l.stopped))
  const peaks = data.lessons.filter((l) => l.stopped === most)
  // One person, or a tie, says nothing about a lesson.
  const worst = most >= 2 && peaks.length === 1 ? peaks[0] : undefined

  return (
    <section>
      <p className="font-display max-w-3xl text-2xl leading-snug font-semibold text-balance">
        {data.learners} {data.learners === 1 ? "learner" : "learners"}: {data.finished} finished, {data.active} still going, {data.stopped} stopped.
      </p>
      {worst && (
        <p className="mt-2 max-w-3xl">
          Most often they stop at lesson {worst.position},{" "}
          <Link to={`?lesson=${worst.id}`} className="font-bold text-accent-strong hover:underline">{worst.title}</Link>{" "}
          ({worst.stopped} of {data.stopped}).
        </p>
      )}
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Counts learners with an account. Stopped means no activity for more than {data.stoppedAfterDays} days. A lesson is finished when the learner marks it as finished.
      </p>

      <div className="mt-6 overflow-x-auto rounded-xl bg-surface ring-1 ring-line">
        <table className="w-full min-w-[36rem] text-left text-[15px]">
          <thead className="border-b border-line text-sm whitespace-nowrap text-muted">
            <tr>
              <th className="py-3 pl-5 font-bold" colSpan={2}>Lesson</th>
              <th className="w-[32%] px-3 py-3 font-bold">Stopped here</th>
              <th className="px-3 py-3 text-right font-bold">Still on it</th>
              <th className="py-3 pr-5 pl-3 text-right font-bold">Finished it</th>
            </tr>
          </thead>
          <tbody className="tabular divide-y divide-line">
            {data.lessons.map((l) => (
              <tr key={l.id} className="hover:bg-accent-wash/40">
                <td className="w-px py-3 pr-3 pl-5 align-top font-bold text-muted">{l.position}</td>
                <td className="py-3 pr-3 align-top">
                  <Link to={`?lesson=${l.id}`} className="font-bold text-pretty hover:text-accent-strong">{l.title}</Link>
                </td>
                <td className="px-3">
                  <div className="flex items-center gap-2">
                    {l.stopped > 0 && <span className="h-3 rounded-r-[4px] bg-accent" style={{ width: `${(l.stopped / most) * 85}%` }} aria-hidden />}
                    <span className={l.stopped ? "font-bold" : "text-muted"}>{l.stopped}</span>
                  </div>
                </td>
                <td className={l.active ? "px-3 text-right" : "px-3 text-right text-muted"}>{l.active}</td>
                <td className="pr-5 pl-3 text-right whitespace-nowrap">{l.finished} of {data.learners}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
