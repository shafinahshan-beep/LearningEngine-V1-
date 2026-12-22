import { useState, type FormEvent } from "react"
import { Navigate, useNavigate, useSearchParams } from "react-router"

import { Button, Field, Input, Notice } from "../components/ui"
import { api, ApiError } from "../lib/api"
import { auth, useSignedIn } from "../lib/auth"

export function Login() {
  const signedIn = useSignedIn()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const next = params.get("next")?.startsWith("/") ? params.get("next")! : "/"

  if (signedIn) return <Navigate to={next} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError("")
    try {
      const { token } = await api.post<{ token: string }>("/auth/login", { email, password })
      auth.signIn(token)
      navigate(next, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? "That email and password don't match an admin account." : err instanceof Error ? err.message : "Sign-in failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="hidden flex-col justify-between bg-ink p-12 text-white lg:flex">
        <p className="font-display text-xl font-bold">Course Studio</p>
        <div>
          <p className="font-display text-[2.6rem] leading-[1.08] font-bold text-balance">A six-hour tutorial goes in. A course of short lessons comes out.</p>
          <div className="mt-10 flex h-10 gap-1" aria-hidden>
            {[14, 9, 12, 15, 8, 11, 13, 10, 12].map((w, i) => (
              <div key={i} className={i % 2 ? "rounded-md bg-accent-soft" : "rounded-md bg-accent"} style={{ flexGrow: w }} />
            ))}
          </div>
          <p className="mt-3 text-white/60">Every lesson plays its own slice of the video, with notes written from what was said.</p>
        </div>
        <p className="text-sm text-white/50">Admins only</p>
      </section>
      <section className="flex items-center justify-center px-6 py-16">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-3xl font-bold">Sign in</h1>
            <p className="mt-1 text-muted">Use your admin account.</p>
          </div>
          {error && <Notice tone="bad">{error}</Notice>}
          <Field label="Email">
            <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Field label="Password">
            <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button variant="primary" type="submit" busy={busy} className="w-full py-2.5">
            Sign in
          </Button>
        </form>
      </section>
    </div>
  )
}
