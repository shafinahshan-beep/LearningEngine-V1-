import { useState, type FormEvent } from "react"

import type { Lesson, Notes } from "../lib/api"
import { clock, parseClock } from "../lib/time"
import { Button, Field, Input, Notice, Textarea } from "./ui"

type SectionDraft = { heading: string; bullets: string; code: string }
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean)

export type LessonPatch = { title: string; summary: string; startSeconds: number; endSeconds: number; notes?: Notes }

/** Edits a lesson's title, summary, time range and notes. Lists are edited one item per line. */
export function LessonForm({ lesson, videoSeconds, saving, error, onSave, onCancel }: { lesson: Lesson; videoSeconds: number; saving: boolean; error?: string; onSave: (patch: LessonPatch) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(lesson.title)
  const [summary, setSummary] = useState(lesson.summary ?? "")
  const [start, setStart] = useState(clock(lesson.startSeconds))
  const [end, setEnd] = useState(clock(lesson.endSeconds))
  const n = lesson.notes
  const [overview, setOverview] = useState(n?.overview ?? "")
  const [sections, setSections] = useState<SectionDraft[]>(n?.sections.map((s) => ({ heading: s.heading, bullets: s.bullets.join("\n"), code: s.code ?? "" })) ?? [])
  const [terms, setTerms] = useState(n?.keyTerms.map((k) => `${k.term}: ${k.definition}`).join("\n") ?? "")
  const [takeaways, setTakeaways] = useState(n?.takeaways.join("\n") ?? "")
  const [problem, setProblem] = useState("")

  const hasNotes = Boolean(n) || sections.length > 0 || overview.trim() !== ""
  const setSection = (i: number, patch: Partial<SectionDraft>) => setSections(sections.map((s, j) => (j === i ? { ...s, ...patch } : s)))

  function submit(e: FormEvent) {
    e.preventDefault()
    const s = parseClock(start)
    const en = parseClock(end)
    if (Number.isNaN(s) || Number.isNaN(en)) return setProblem("Write times as h:mm:ss or m:ss, like 1:02:10.")
    if (en <= s) return setProblem("The lesson has to end after it starts.")
    if (videoSeconds && en > videoSeconds) return setProblem(`The video is only ${clock(videoSeconds)} long.`)
    setProblem("")
    const notes: Notes | undefined = hasNotes
      ? {
          overview: overview.trim(),
          sections: sections.filter((x) => x.heading.trim()).map((x) => ({ heading: x.heading.trim(), bullets: lines(x.bullets), code: x.code.trim() || null })),
          keyTerms: lines(terms).map((l) => {
            const at = l.indexOf(":")
            return at > 0 ? { term: l.slice(0, at).trim(), definition: l.slice(at + 1).trim() } : { term: l, definition: l }
          }).filter((k) => k.term && k.definition),
          takeaways: lines(takeaways),
        }
      : undefined
    onSave({ title: title.trim(), summary: summary.trim(), startSeconds: s, endSeconds: en, ...(notes ? { notes } : {}) })
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <Field label="Title">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
      </Field>
      <Field label="Summary" hint="One or two sentences shown in the course outline.">
        <Textarea rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={1000} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Starts at">
          <Input value={start} onChange={(e) => setStart(e.target.value)} className="tabular" inputMode="numeric" />
        </Field>
        <Field label="Ends at" hint={videoSeconds ? `Video length ${clock(videoSeconds)}` : undefined}>
          <Input value={end} onChange={(e) => setEnd(e.target.value)} className="tabular" inputMode="numeric" />
        </Field>
      </div>

      {hasNotes ? (
        <fieldset className="space-y-4 border-t border-line pt-5">
          <legend className="font-display text-lg font-bold">Notes</legend>
          <Field label="Overview">
            <Textarea rows={3} value={overview} onChange={(e) => setOverview(e.target.value)} maxLength={3000} />
          </Field>
          {sections.map((s, i) => (
            <div key={i} className="space-y-3 rounded-xl bg-paper p-4 ring-1 ring-line">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Field label={`Section ${i + 1} heading`}>
                    <Input value={s.heading} onChange={(e) => setSection(i, { heading: e.target.value })} maxLength={150} />
                  </Field>
                </div>
                <Button type="button" variant="plain" onClick={() => setSections(sections.filter((_, j) => j !== i))}>Remove</Button>
              </div>
              <Field label="Points" hint="One per line.">
                <Textarea rows={4} value={s.bullets} onChange={(e) => setSection(i, { bullets: e.target.value })} />
              </Field>
              <Field label="Code example">
                <Textarea rows={3} value={s.code} onChange={(e) => setSection(i, { code: e.target.value })} className="font-mono text-[13px]" spellCheck={false} />
              </Field>
            </div>
          ))}
          {sections.length < 12 && (
            <Button type="button" onClick={() => setSections([...sections, { heading: "", bullets: "", code: "" }])}>Add a section</Button>
          )}
          <Field label="Key terms" hint="One per line, as term: definition.">
            <Textarea rows={4} value={terms} onChange={(e) => setTerms(e.target.value)} />
          </Field>
          <Field label="Takeaways" hint="One per line.">
            <Textarea rows={3} value={takeaways} onChange={(e) => setTakeaways(e.target.value)} />
          </Field>
        </fieldset>
      ) : (
        <Button type="button" onClick={() => setSections([{ heading: "", bullets: "", code: "" }])}>Write notes by hand</Button>
      )}

      {(problem || error) && <Notice tone="bad">{problem || error}</Notice>}
      <div className="flex gap-2">
        <Button variant="primary" type="submit" busy={saving}>Save lesson</Button>
        <Button type="button" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}
