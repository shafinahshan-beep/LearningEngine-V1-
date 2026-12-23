import { useId, useState, type FormEvent } from "react"

import type { QuizQuestion } from "../lib/api"
import { Button, Field, Input, Notice, Textarea } from "./ui"

const blank = (): QuizQuestion => ({ question: "", choices: ["", "", "", ""], answer: 0, explanation: "" })

/** Drops empty choices, keeping the right answer pointed at the same text. */
function tidy(q: QuizQuestion): QuizQuestion {
  const kept = q.choices.map((c, i) => ({ text: c.trim(), right: i === q.answer })).filter((c) => c.text)
  return { question: q.question.trim(), choices: kept.map((c) => c.text), answer: kept.findIndex((c) => c.right), explanation: q.explanation.trim() }
}

function problemWith(q: QuizQuestion, n: number): string {
  if (!q.question) return `Question ${n} has no text.`
  if (q.choices.length < 2) return `Question ${n} needs at least two answers.`
  if (q.answer < 0) return `Mark the right answer of question ${n}.`
  if (new Set(q.choices.map((c) => c.toLowerCase())).size < q.choices.length) return `Question ${n} has the same answer twice.`
  return ""
}

export function QuizForm({ quiz, saving, error, onSave, onCancel }: { quiz: QuizQuestion[]; saving: boolean; error?: string; onSave: (quiz: QuizQuestion[]) => void; onCancel: () => void }) {
  const [questions, setQuestions] = useState(quiz.length ? quiz : [blank()])
  const [problem, setProblem] = useState("")
  const name = useId()
  const change = (i: number, patch: Partial<QuizQuestion>) => setQuestions(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)))

  function submit(e: FormEvent) {
    e.preventDefault()
    const clean = questions.map(tidy)
    const found = clean.map((q, i) => problemWith(q, i + 1)).find(Boolean) ?? ""
    setProblem(found)
    if (!found) onSave(clean)
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-4">
      {questions.map((q, i) => (
        <fieldset key={i} className="space-y-3 rounded-xl bg-paper p-4 ring-1 ring-line">
          <legend className="sr-only">Question {i + 1}</legend>
          <Field label={`Question ${i + 1}`}>
            <Textarea rows={2} value={q.question} onChange={(e) => change(i, { question: e.target.value })} maxLength={300} />
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-bold">Answers <span className="font-normal text-muted">(select the right one)</span></p>
            <div className="space-y-2">
              {q.choices.map((c, j) => (
                <div key={j} className="flex items-center gap-3">
                  <input type="radio" name={`${name}-${i}`} checked={q.answer === j} onChange={() => change(i, { answer: j })} className="size-4 shrink-0 accent-ok" aria-label={`Answer ${j + 1} is right`} />
                  <Input value={c} onChange={(e) => change(i, { choices: q.choices.map((x, k) => (k === j ? e.target.value : x)) })} maxLength={200} aria-label={`Question ${i + 1}, answer ${j + 1}`} />
                </div>
              ))}
            </div>
          </div>
          <Field label="Explanation" hint="Shown after the learner checks their answers.">
            <Textarea rows={2} value={q.explanation} onChange={(e) => change(i, { explanation: e.target.value })} maxLength={600} />
          </Field>
          <Button type="button" variant="plain" onClick={() => setQuestions(questions.filter((_, j) => j !== i))}>Remove question {i + 1}</Button>
        </fieldset>
      ))}
      {questions.length === 0 && <p className="text-muted">Save now to remove the quiz from this lesson.</p>}
      {questions.length < 10 && <Button type="button" onClick={() => setQuestions([...questions, blank()])}>Add a question</Button>}
      {(problem || error) && <Notice tone="bad">{problem || error}</Notice>}
      <div className="flex gap-2">
        <Button variant="primary" type="submit" busy={saving}>Save quiz</Button>
        <Button type="button" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}
