import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"

import { api, LEVELS, type Level, type ReviewCourse } from "../lib/api"
import { Button, Field, Input, Notice, Select, Textarea } from "./ui"

const lines = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean)

export function CourseDetailsForm({ course }: { course: ReviewCourse }) {
  const qc = useQueryClient()
  const initial = {
    title: course.title,
    slug: course.slug,
    description: course.description,
    overview: course.overview,
    targetAudience: course.targetAudience,
    category: course.category,
    level: course.level,
    language: course.language,
    prerequisites: course.prerequisites.join("\n"),
    learningObjectives: course.learningObjectives.join("\n"),
  }
  const [form, setForm] = useState(initial)
  const [saved, setSaved] = useState(false)
  const update = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setSaved(false)
    setForm({ ...form, [k]: e.target.value })
  }
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/admin/courses/${course.id}`, {
        ...form,
        level: form.level as Level,
        prerequisites: lines(form.prerequisites),
        learningObjectives: lines(form.learningObjectives),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["course", course.id] })
      setSaved(true)
    },
  })
  const fieldError = (path: string) => (save.error && "details" in save.error ? (save.error.details as { path: string; message: string }[] | undefined)?.find((d) => d.path === path)?.message : undefined)

  function submit(e: FormEvent) {
    e.preventDefault()
    save.mutate()
  }

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-5">
      <Field label="Title">
        <Input value={form.title} onChange={update("title")} required maxLength={200} />
      </Field>
      <Field label="Web address" hint={`Public link: /courses/${form.slug || "…"}`} error={fieldError("slug")}>
        <Input value={form.slug} onChange={update("slug")} required pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Lowercase letters, digits and single dashes" />
      </Field>
      <Field label="Short description" hint="Shown on course cards.">
        <Textarea rows={2} value={form.description} onChange={update("description")} maxLength={1000} />
      </Field>
      <Field label="Overview">
        <Textarea rows={5} value={form.overview} onChange={update("overview")} maxLength={5000} />
      </Field>
      <Field label="Who it's for">
        <Input value={form.targetAudience} onChange={update("targetAudience")} maxLength={500} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Category">
          <Input value={form.category} onChange={update("category")} required maxLength={60} />
        </Field>
        <Field label="Level">
          <Select value={form.level} onChange={update("level")}>
            {LEVELS.map((l) => <option key={l} value={l}>{l === "all-levels" ? "All levels" : l[0]!.toUpperCase() + l.slice(1)}</option>)}
          </Select>
        </Field>
        <Field label="Language">
          <Input value={form.language} onChange={update("language")} required maxLength={40} />
        </Field>
      </div>
      <Field label="What learners should know first" hint="One per line. Leave empty if it starts from scratch.">
        <Textarea rows={3} value={form.prerequisites} onChange={update("prerequisites")} />
      </Field>
      <Field label="What learners will be able to do" hint="One per line.">
        <Textarea rows={5} value={form.learningObjectives} onChange={update("learningObjectives")} />
      </Field>
      {save.error && !fieldError("slug") && <Notice tone="bad">{save.error.message}</Notice>}
      <div className="flex items-center gap-3">
        <Button variant="primary" type="submit" busy={save.isPending} disabled={!dirty}>Save details</Button>
        {saved && !dirty && <span className="text-sm text-ok" role="status">Saved</span>}
      </div>
    </form>
  )
}
