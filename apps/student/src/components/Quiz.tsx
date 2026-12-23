import { useId, useState, type FormEvent } from "react"

import type { QuizQuestion } from "../lib/api"
import { cx, primaryButton, quietButton } from "./ui"

/** A self-check after the lesson. Graded here and never saved or sent anywhere. */
export function Quiz({ questions }: { questions: QuizQuestion[] }) {
  const [picked, setPicked] = useState<Record<number, number>>({})
  const [checked, setChecked] = useState(false)
  const id = useId()
  const right = questions.filter((q, i) => picked[i] === q.answer).length

  function check(e: FormEvent) {
    e.preventDefault()
    setChecked(true)
  }

  return (
    <section aria-labelledby={id} className="mt-12 border-t border-line pt-8">
      <h2 id={id} className="text-2xl font-bold">Check yourself</h2>
      <p className="mt-1 text-muted">{questions.length === 1 ? "One question" : `${questions.length} questions`} on this lesson. Your answers aren't saved.</p>
      <form onSubmit={check} className="mt-6 space-y-8 text-lg">
        {questions.map((q, i) => (
          <fieldset key={i} disabled={checked} className="min-w-0">
            <legend className="mb-3 font-bold"><span className="tabular">{i + 1}.</span> {q.question}</legend>
            <div className="space-y-2">
              {q.choices.map((c, j) => {
                const isRight = checked && j === q.answer
                const isWrong = checked && picked[i] === j && j !== q.answer
                return (
                  <label
                    key={j}
                    className={cx(
                      "flex gap-3 rounded-lg px-4 py-3 leading-snug ring-1",
                      isRight ? "bg-accent-wash ring-2 ring-accent" : isWrong ? "bg-surface ring-2 ring-problem" : "bg-surface ring-line",
                      !checked && "cursor-pointer hover:ring-accent-soft has-checked:bg-accent-wash has-checked:ring-accent"
                    )}
                  >
                    <input type="radio" name={`${id}-${i}`} required checked={picked[i] === j} onChange={() => setPicked({ ...picked, [i]: j })} className="mt-0.5 size-5 shrink-0 accent-accent" />
                    <span className="min-w-0 flex-1 wrap-anywhere">{c}</span>
                    {isRight && <span className="shrink-0 text-base font-bold text-accent-strong">{picked[i] === j ? "Right" : "Right answer"}</span>}
                    {isWrong && <span className="shrink-0 text-base font-bold text-problem">Not quite</span>}
                  </label>
                )
              })}
            </div>
            {checked && q.explanation && <p className="mt-3 text-muted">{q.explanation}</p>}
          </fieldset>
        ))}
        <div className="flex flex-wrap items-center gap-4">
          {checked ? (
            <button key="again" type="button" className={quietButton} onClick={() => { setPicked({}); setChecked(false) }}>Try again</button>
          ) : (
            <button key="check" type="submit" className={primaryButton}>Check answers</button>
          )}
          <p role="status" className="tabular font-bold">{checked && `${right} of ${questions.length} right`}</p>
        </div>
      </form>
    </section>
  )
}
