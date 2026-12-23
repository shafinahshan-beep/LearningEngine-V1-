import { Link, Navigate, useSearchParams } from "react-router"

import { Field, FormError, useForm } from "../components/form"
import { cx, primaryButton, textLink } from "../components/ui"
import { signIn, signUp, useStudent } from "../lib/account"
import { useLocalProgress } from "../lib/localProgress"
import { safeNext, withNext } from "../lib/next"

/** Sign in and sign up: the same page with one more field. */
export function SignIn({ isNew = false }: { isNew?: boolean }) {
  const [params] = useSearchParams()
  const next = safeNext(params.get("next"))
  const student = useStudent()
  const hasProgress = Object.values(useLocalProgress()).some((c) => c.done.length > 0)
  const form = useForm((v) => (isNew ? signUp(v.name!, v.email!, v.password!) : signIn(v.email!, v.password!)))

  if (student) return <Navigate to={next} replace />

  const title = isNew ? "Create an account" : "Sign in"
  return (
    <div className="page py-10 sm:py-14">
      <title>{`${title} | Learning Engine`}</title>
      <div className="max-w-md">
        <h1 className="text-4xl font-bold">{title}</h1>
        <p className="mt-3 text-lg text-muted">
          {hasProgress ? "The lessons you've finished in this browser will be added to your account." : "Your account keeps your place in every course, on all your devices."}
        </p>
        <form onSubmit={form.onSubmit} noValidate className="mt-8 space-y-5">
          {isNew && <Field label="Name" name="name" autoComplete="name" maxLength={80} error={form.fields.name} />}
          <Field label="Email" name="email" type="email" autoComplete="username" error={form.fields.email} />
          <Field label="Password" name="password" type="password" autoComplete={isNew ? "new-password" : "current-password"} hint={isNew ? "At least 8 characters" : undefined} error={form.fields.password} />
          <FormError>{form.message}</FormError>
          <button disabled={form.busy} className={cx(primaryButton, "w-full disabled:opacity-60")}>{form.busy ? (isNew ? "Creating your account…" : "Signing in…") : title}</button>
        </form>
        {!isNew && <p className="mt-6"><Link to="/forgot-password" className={textLink}>Forgot your password?</Link></p>}
        <p className={cx("text-muted", isNew ? "mt-6" : "mt-3")}>
          {isNew ? "Already have an account? " : "New here? "}
          <Link to={withNext(isNew ? "/signin" : "/signup", next)} className={textLink}>{isNew ? "Sign in" : "Create an account"}</Link>
        </p>
      </div>
    </div>
  )
}
