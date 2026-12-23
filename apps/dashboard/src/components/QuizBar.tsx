import { useMutation, useQueryClient } from "@tanstack/react-query"

import { api, type Lesson } from "../lib/api"
import { Button } from "./ui"

/** Where the course's quizzes stand, and the button that has the AI write the missing ones. */
export function QuizBar({ courseId, lessons }: { courseId: string; lessons: Lesson[] }) {
  const qc = useQueryClient()
  const write = useMutation({
    mutationFn: () => api.post(`/admin/courses/${courseId}/quizzes`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["course", courseId] }),
  })

  const writing = lessons.filter((l) => l.quizJob === "queued").length
  const shown = lessons.filter((l) => l.quiz.length > 0 && l.quizApproved).length
  const review = lessons.filter((l) => l.quiz.length > 0 && !l.quizApproved && l.quizJob !== "queued").length
  const missing = lessons.filter((l) => l.quiz.length === 0 && l.quizJob !== "queued" && l.sourceQuality !== "metadata-only" && l.notesStatus !== "skipped").length
  const status = [
    writing && `${writing} being written`,
    review && `${review} to review`,
    shown && `${shown} shown to learners`,
    missing && `${missing} ${missing === 1 ? "lesson" : "lessons"} without one`,
  ].filter(Boolean).join(", ")
  if (!status) return null

  return (
    <section className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3 ring-1 ring-line" aria-label="Quizzes">
      <p className="tabular text-[15px]" role="status"><span className="font-bold">Quizzes:</span> {status}</p>
      {missing > 0 && <Button busy={write.isPending} onClick={() => write.mutate()}>{missing === lessons.length ? "Write quizzes" : "Write the missing quizzes"}</Button>}
      {write.error && <p className="w-full text-sm text-bad" role="alert">{write.error.message}</p>}
    </section>
  )
}
