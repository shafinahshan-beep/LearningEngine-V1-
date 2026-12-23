import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useParams } from "react-router"

import { cx, isMissing, LoadError, Loading, primaryButton, quietButton, textLink } from "../components/ui"
import { useCertificates } from "../lib/account"
import { api } from "../lib/api"
import { length, lessons } from "../lib/time"
import { NotFound } from "./NotFound"

/** The same day for everyone who opens the link, wherever they are. */
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

export function CertificatePage() {
  const { code = "" } = useParams()
  const { data: c, error, refetch } = useQuery({ queryKey: ["certificate", code], queryFn: () => api.certificate(code) })
  const mine = useCertificates()?.some((m) => m.code === code)
  const [copied, setCopied] = useState<boolean | null>(null)

  if (isMissing(error)) return <NotFound what="certificate" />
  if (!c) return <div className="page">{error ? <LoadError error={error} retry={() => void refetch()} /> : <Loading label="Loading the certificate…" />}</div>

  const url = `${window.location.origin}/certificates/${c.code}`
  const total = c.lessonSeconds.reduce((a, b) => a + b, 0)
  const copy = () => navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))

  // Long names and titles get smaller type, so a printed certificate always fits on one page.
  return (
    <div className="page py-8 sm:py-12 print:p-0">
      <title>{`${c.name}: ${c.courseTitle} | Learning Engine`}</title>
      {/* It shows someone's name: for people with the link, not for search engines. */}
      <meta name="robots" content="noindex" />

      <article className="certificate mx-auto flex max-w-4xl flex-col rounded-lg bg-surface p-6 ring-1 ring-line sm:p-12 lg:min-h-[36rem] print:max-w-none print:ring-0">
        <p className="font-display text-lg font-bold">Learning Engine</p>
        <div className="my-auto py-10">
          <h1 className={cx("leading-[1.08] font-bold wrap-anywhere", c.name.length > 30 ? "text-3xl sm:text-4xl" : "text-4xl sm:text-6xl")}>{c.name}</h1>
          <p className="mt-5 text-xl text-muted">finished {c.lessonSeconds.length === 1 ? "the only lesson" : `all ${lessons(c.lessonSeconds.length)}`} of</p>
          <p className={cx("font-display mt-1 leading-tight font-bold text-balance wrap-anywhere", c.courseTitle.length > 70 ? "text-xl sm:text-2xl" : "text-2xl sm:text-4xl")}>{c.courseTitle}</p>
          {/* The course's own strip, every lesson marked as done. */}
          <div className={cx("mt-8 flex h-8 sm:h-10", c.lessonSeconds.length > 60 ? "gap-px overflow-hidden" : "gap-0.5 sm:gap-1")} aria-hidden>
            {c.lessonSeconds.map((s, i) => <span key={i} className="min-w-0 rounded-[3px] bg-marker" style={{ flex: `${s} 1 0` }} />)}
          </div>
        </div>
        <dl className="tabular flex flex-wrap gap-x-12 gap-y-4">
          <div><dt className="text-muted">Issued</dt><dd className="font-bold">{day(c.issuedAt)}</dd></div>
          <div><dt className="text-muted">Course length</dt><dd className="font-bold">{length(total)}</dd></div>
          <div className="min-w-0"><dt className="text-muted">Check it at</dt><dd className="font-bold wrap-anywhere">{url}</dd></div>
        </dl>
      </article>

      <div className="mx-auto mt-6 max-w-4xl print:hidden">
        {mine ? (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={primaryButton} onClick={() => void copy()}>Copy link</button>
            <button type="button" className={quietButton} onClick={() => window.print()}>Print or save as PDF</button>
            <p role="status">{copied === true ? "Link copied." : copied === false ? "Couldn't copy. Copy the address from the certificate instead." : ""}</p>
          </div>
        ) : (
          <p className="max-w-2xl text-lg">
            Learning Engine issued this certificate. It says that the learner marked every lesson of the course as finished; it isn't an exam result.
          </p>
        )}
        {c.courseSlug && <p className="mt-5"><Link to={`/courses/${c.courseSlug}`} className={textLink}>See the course</Link></p>}
      </div>
    </div>
  )
}
