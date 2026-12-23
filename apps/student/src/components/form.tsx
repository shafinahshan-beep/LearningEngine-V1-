import { useState, type FormEvent, type InputHTMLAttributes } from "react"

import { ApiError } from "../lib/api"
import { cx } from "./ui"

/** Runs a form's action, keeping its errors: some belong to a field, the rest to the whole form. */
export function useForm(action: (values: Record<string, string>, form: HTMLFormElement) => Promise<void>) {
  const [error, setError] = useState<Error | null>(null)
  const [busy, setBusy] = useState(false)
  const fields = error instanceof ApiError ? error.fields : {}
  return {
    busy,
    fields,
    message: error && !Object.keys(fields).length ? error.message : "",
    onSubmit: async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      if (busy) return
      const form = e.currentTarget
      setBusy(true)
      setError(null)
      try {
        await action(Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)])), form)
      } catch (err) {
        setError(err as Error)
        if (err instanceof ApiError) [...form.querySelectorAll("input")].find((i) => i.name in err.fields)?.focus()
      } finally {
        setBusy(false)
      }
    },
  }
}

export function Field({ label, name, hint, error, ...input }: { label: string; name: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = input.id ?? name
  return (
    <div>
      <label htmlFor={id} className="font-bold">{label}</label>
      <input
        {...input}
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-note` : undefined}
        className={cx("mt-1.5 h-11 w-full rounded-lg bg-surface px-3 ring-1 focus:outline-none focus:ring-2 focus:ring-accent", error ? "ring-problem" : "ring-line")}
      />
      {(error || hint) && <p id={`${id}-note`} className={cx("mt-1.5", error ? "text-problem" : "text-muted")}>{error ?? hint}</p>}
    </div>
  )
}

export function FormError({ children }: { children: string }) {
  return children ? <p role="alert" className="text-problem">{children}</p> : null
}
