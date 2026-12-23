import { useMutation } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router"

import { Button, Field, Input, Notice, PageHeader, Select } from "../components/ui"
import { api, ApiError, LEVELS, type GenerateResult } from "../lib/api"

const YOUTUBE = /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com|youtu\.be)\//i

export function NewCourse() {
  const navigate = useNavigate()
  const [form, setForm] = useState({ url: "", title: "", category: "", level: "", language: "" })
  const [existing, setExisting] = useState<GenerateResult | null>(null)
  const update = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  const generate = useMutation({
    mutationFn: (regenerate: boolean) =>
      api.post<GenerateResult>("/admin/courses/generate", {
        url: form.url.trim(),
        ...Object.fromEntries(Object.entries(form).filter(([k, v]) => k !== "url" && v.trim()).map(([k, v]) => [k, v.trim()])),
        ...(regenerate ? { regenerate: true } : {}),
      }),
    onSuccess: (result) => {
      if (result.status === "exists") setExisting(result)
      else navigate(`/courses/${result.courseId}/build`)
    },
  })

  const urlLooksWrong = form.url.trim() !== "" && !YOUTUBE.test(form.url.trim())

  function submit(e: FormEvent) {
    e.preventDefault()
    setExisting(null)
    generate.mutate(false)
  }

  const err = generate.error instanceof ApiError ? generate.error : null

  return (
    <>
      <PageHeader title="New course" />
      <form onSubmit={submit} className="max-w-2xl space-y-6">
        <Field label="YouTube link" hint="A single video or a whole playlist, up to 20 hours." error={urlLooksWrong ? "This doesn't look like a YouTube link." : undefined}>
          <Input type="url" required value={form.url} onChange={update("url")} placeholder="https://www.youtube.com/playlist?list=…" className="py-3 text-base" autoFocus />
        </Field>

        <fieldset className="rounded-xl bg-surface p-5 ring-1 ring-line">
          <legend className="px-1 text-sm font-bold">Optional</legend>
          <p className="mb-4 text-sm text-muted">Leave these empty and they're filled in from the video. A title or level you set here is kept.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Course title">
                <Input value={form.title} onChange={update("title")} maxLength={200} />
              </Field>
            </div>
            <Field label="Category">
              <Input value={form.category} onChange={update("category")} placeholder="General" maxLength={60} />
            </Field>
            <Field label="Level">
              <Select value={form.level} onChange={update("level")}>
                <option value="">Decide from the content</option>
                {LEVELS.map((l) => (
                  <option key={l} value={l}>{l === "all-levels" ? "All levels" : l[0]!.toUpperCase() + l.slice(1)}</option>
                ))}
              </Select>
            </Field>
            <Field label="Language">
              <Input value={form.language} onChange={update("language")} placeholder="English" maxLength={40} />
            </Field>
          </div>
        </fieldset>

        {err && <Notice tone="bad" title="The course wasn't started">{err.details?.map((d) => d.message).join(". ") || err.message}</Notice>}

        {existing ? (
          <Notice
            tone="accent"
            title="This link already has a course"
            action={
              <div className="flex gap-2">
                <Link to={`/courses/${existing.courseId}`} className="rounded-lg bg-accent px-3.5 py-2 text-sm font-bold text-white hover:bg-accent-strong">Open it</Link>
                <Button busy={generate.isPending} onClick={() => generate.mutate(true)}>Build again from scratch</Button>
              </div>
            }
          >
            Building again replaces its lessons and notes.
          </Notice>
        ) : (
          <Button variant="primary" type="submit" busy={generate.isPending} disabled={urlLooksWrong} className="px-5 py-2.5 text-base">
            Build course
          </Button>
        )}
      </form>
    </>
  )
}
