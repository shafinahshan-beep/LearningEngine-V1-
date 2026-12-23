import { useState, type ReactNode } from "react"
import { Link, useLocation } from "react-router"

import { Field, FormError, useForm } from "../components/form"
import { cx, primaryButton, textLink } from "../components/ui"
import { confirmEmail, resetPassword } from "../lib/account"
import { api } from "../lib/api"

/** The pages behind "Forgot your password?" and behind the links in emails. */
function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="page py-10 sm:py-14">
      <title>{`${title} | Learning Engine`}</title>
      <div className="max-w-md">
        <h1 className="text-4xl font-bold">{title}</h1>
        {children}
      </div>
    </div>
  )
}

const Text = ({ children }: { children: ReactNode }) => <p className="mt-3 text-lg break-words text-muted">{children}</p>

/** The part after the #, which browsers never send to a server. */
const useToken = () => useLocation().hash.slice(1)

export function ForgotPassword() {
  const [sentTo, setSentTo] = useState("")
  const form = useForm(async (v) => {
    await api.forgotPassword({ email: v.email! })
    setSentTo(v.email!)
  })

  if (sentTo) {
    return (
      <Page title="Check your email">
        <div role="status">
          <Text>If {sentTo} has an account, a link to choose a new password is on its way. It works for one hour.</Text>
        </div>
        <p className="mt-6 text-muted">
          Nothing after a few minutes? Look in your spam folder, or <button type="button" className={textLink} onClick={() => setSentTo("")}>try again</button>.
        </p>
      </Page>
    )
  }
  return (
    <Page title="Forgot your password?">
      <Text>Enter your email address and we'll send you a link to choose a new one.</Text>
      <form onSubmit={form.onSubmit} noValidate className="mt-8 space-y-5">
        <Field label="Email" name="email" type="email" autoComplete="username" error={form.fields.email} />
        <FormError>{form.message}</FormError>
        <button disabled={form.busy} className={cx(primaryButton, "w-full disabled:opacity-60")}>{form.busy ? "Sending…" : "Send the link"}</button>
      </form>
      <p className="mt-6"><Link to="/signin" className={textLink}>Back to sign in</Link></p>
    </Page>
  )
}

export function ResetPassword() {
  const token = useToken()
  const [done, setDone] = useState(false)
  const form = useForm(async (v) => {
    await resetPassword(token, v.password!)
    setDone(true)
  })

  if (done) {
    return (
      <Page title="Password changed">
        <div role="status"><Text>You're signed in here, and signed out everywhere else.</Text></div>
        <p className="mt-6"><Link to="/" className={primaryButton}>Go to your courses</Link></p>
      </Page>
    )
  }
  return (
    <Page title="Choose a new password">
      <form onSubmit={form.onSubmit} noValidate className="mt-8 space-y-5">
        <Field label="New password" name="password" type="password" autoComplete="new-password" hint="At least 8 characters" error={form.fields.password} />
        <FormError>{form.fields.token ?? form.message}</FormError>
        <button disabled={form.busy} className={cx(primaryButton, "w-full disabled:opacity-60")}>{form.busy ? "Saving…" : "Save new password"}</button>
      </form>
      <p className="mt-6 text-muted">Link not working? <Link to="/forgot-password" className={textLink}>Get a new one</Link></p>
    </Page>
  )
}

/** Asks for a click: mail scanners open links too, and must not confirm an address nobody has read. */
export function ConfirmEmail() {
  const token = useToken()
  const [email, setEmail] = useState("")
  const form = useForm(async () => setEmail(await confirmEmail(token)))

  if (email) {
    return (
      <Page title="Email confirmed">
        <div role="status"><Text>{email} is now the address for your account.</Text></div>
        <p className="mt-6"><Link to="/" className={primaryButton}>Go to your courses</Link></p>
      </Page>
    )
  }
  return (
    <Page title="Confirm your email address">
      <Text>One click and you're done.</Text>
      <form onSubmit={form.onSubmit} className="mt-8 space-y-5">
        <FormError>{form.fields.token ?? form.message}</FormError>
        <button disabled={form.busy} className={cx(primaryButton, "w-full disabled:opacity-60")}>{form.busy ? "Confirming…" : "Confirm email address"}</button>
      </form>
      <p className="mt-6 text-muted">Link not working? <Link to="/account" className={textLink}>Get a new one from your account</Link></p>
    </Page>
  )
}
