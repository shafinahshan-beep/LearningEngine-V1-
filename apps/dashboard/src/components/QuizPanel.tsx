import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { api, type Lesson, type QuizQuestion } from "../lib/api"
import { QuizForm } from "./QuizForm"
import { Badge, Button, Notice, cx } from "./ui"

/** A lesson's quiz: read it, edit it, have the AI write it, and decide whether learners see it. */
export function QuizPanel({ courseId, lesson }: { courseId: string; lesson: Lesson }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const url = `/admin/courses/${courseId}/lessons/${lesson._id}`
  const refresh = () => qc.invalidateQueries({ queryKey: ["course", courseId] })

  const save = useMutation({
    mutationFn: (patch: { quiz?: QuizQuestion[]; quizApproved?: boolean }) => api.patch(url, patch),
    onSuccess: async () => {
      await refresh()
      setEditing(false)
    },
  })
  const write = useMutation({ mutationFn: () => api.post(`${url}/quiz`), onSuccess: refresh })

  const { quiz, quizApproved: approved } = lesson
  const queued = lesson.quizJob === "queued"
  const canWrite = lesson.sourceQuality !== "metadata-only" && lesson.notesStatus !== "skipped"
  const error = save.error ?? write.error

  return (
    <section className="mt-6 border-t border-line pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h4 className="text-xl font-bold">Quiz</h4>
        {quiz.length > 0 && <Badge tone={approved ? "ok" : "accent"}>{approved ? "Shown to learners" : "Hidden from learners"}</Badge>}
      </div>

      {editing ? (
        <QuizForm quiz={quiz} saving={save.isPending} error={save.error?.message} onSave={(q) => save.mutate({ quiz: q })} onCancel={() => { save.reset(); setEditing(false) }} />
      ) : (
        <div className="mt-3 space-y-5">
          {queued ? (
            <Notice tone="accent" title="The AI is writing this quiz">It shows up here when it's ready. Quizzes are written one at a time, after any course build.</Notice>
          ) : lesson.quizJob === "failed" ? (
            <Notice tone="bad" title="The quiz wasn't written">Try again, or write the questions by hand.</Notice>
          ) : quiz.length === 0 ? (
            <p className="text-muted">{canWrite ? "No quiz yet. Have the AI write one from what is said in the lesson, or write it by hand." : "There's too little speech here for the AI to write a quiz. You can write one by hand."}</p>
          ) : null}

          {quiz.length > 0 && (
            <ol className="space-y-5">
              {quiz.map((q, i) => (
                <li key={i}>
                  <p className="font-bold"><span className="tabular">{i + 1}.</span> {q.question}</p>
                  <ul className="mt-1.5 space-y-1">
                    {q.choices.map((c, j) => (
                      <li key={j} className={cx("rounded-lg px-3 py-1.5", j === q.answer ? "bg-ok-wash" : "text-muted")}>
                        {c}
                        {j === q.answer && <span className="ml-2 text-sm font-bold text-ok">Right answer</span>}
                      </li>
                    ))}
                  </ul>
                  {q.explanation && <p className="mt-1.5 px-3 text-[15px] text-muted">{q.explanation}</p>}
                </li>
              ))}
            </ol>
          )}

          {!queued && (
            <div className="flex flex-wrap gap-2">
              {quiz.length > 0 &&
                (approved ? (
                  <Button busy={save.isPending} onClick={() => save.mutate({ quizApproved: false })}>Hide from learners</Button>
                ) : (
                  // Sends the questions on screen, so what is approved is exactly what was read.
                  <Button variant="primary" busy={save.isPending} onClick={() => save.mutate({ quiz, quizApproved: true })}>Show to learners</Button>
                ))}
              <Button onClick={() => { save.reset(); setEditing(true) }}>{quiz.length > 0 ? "Edit quiz" : "Write by hand"}</Button>
              {canWrite && <Button busy={write.isPending} onClick={() => write.mutate()}>{quiz.length > 0 ? "Write quiz again" : "Write quiz"}</Button>}
            </div>
          )}
          {error && <Notice tone="bad">{error.message}</Notice>}
        </div>
      )}
    </section>
  )
}
