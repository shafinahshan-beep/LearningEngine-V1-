import type { Notes } from "../lib/api"

export function NotesView({ notes }: { notes: Notes }) {
  return (
    <div className="space-y-8 text-lg leading-relaxed">
      {notes.overview && <p>{notes.overview}</p>}
      {notes.sections.map((s, i) => (
        <section key={i}>
          <h3 className="mb-2 text-xl font-bold">{s.heading}</h3>
          <ul className="list-disc space-y-1.5 pl-5 marker:text-accent-soft">
            {s.bullets.map((b, j) => <li key={j}>{b}</li>)}
          </ul>
          {s.code && <pre tabIndex={0} className="mt-4 overflow-x-auto rounded-lg bg-ink p-4 text-sm leading-normal text-white"><code>{s.code}</code></pre>}
        </section>
      ))}
      {notes.takeaways.length > 0 && (
        <section className="border-l-4 border-accent pl-5">
          <h3 className="mb-2 text-xl font-bold">Remember</h3>
          <ul className="space-y-1.5">
            {notes.takeaways.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
        </section>
      )}
    </div>
  )
}

export function KeyTerms({ terms }: { terms: Notes["keyTerms"] }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">Key terms</h2>
      <dl className="space-y-4">
        {terms.map((k, i) => (
          <div key={i}>
            <dt className="font-bold">{k.term}</dt>
            <dd className="text-muted">{k.definition}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
