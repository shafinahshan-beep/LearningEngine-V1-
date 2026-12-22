import type { Notes } from "../lib/api"

/** Lesson notes as a learner would read them. */
export function NotesView({ notes }: { notes: Notes }) {
  return (
    <article className="space-y-6 text-[15px] leading-relaxed">
      {notes.overview && <p className="text-base text-ink/90">{notes.overview}</p>}
      {notes.sections.map((s, i) => (
        <section key={i}>
          <h4 className="font-display mb-1.5 text-[17px] font-bold">{s.heading}</h4>
          <ul className="list-disc space-y-1 pl-5 marker:text-accent-soft">
            {s.bullets.map((b, j) => <li key={j}>{b}</li>)}
          </ul>
          {s.code && <pre className="mt-3 overflow-x-auto rounded-lg bg-ink p-4 text-[13px] leading-normal text-white"><code>{s.code}</code></pre>}
        </section>
      ))}
      {notes.keyTerms.length > 0 && (
        <section>
          <h4 className="font-display mb-2 text-[17px] font-bold">Key terms</h4>
          <dl className="space-y-2">
            {notes.keyTerms.map((k) => (
              <div key={k.term}>
                <dt className="inline font-bold">{k.term}: </dt>
                <dd className="inline text-ink/85">{k.definition}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {notes.takeaways.length > 0 && (
        <section className="rounded-xl bg-accent-wash p-4">
          <h4 className="font-display mb-1.5 text-[17px] font-bold">Remember</h4>
          <ul className="list-disc space-y-1 pl-5 marker:text-accent">
            {notes.takeaways.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
        </section>
      )}
    </article>
  )
}
