import { useRef, useState } from "react"
import { Link, Navigate } from "react-router"

import { Field, FormError, useForm } from "../components/form"
import { cx, LoadError, Loading, quietButton, textLink } from "../components/ui"
import { endSession, leave, useCertificates, useStudentQuery } from "../lib/account"
import { api, ApiError } from "../lib/api"

/** The session can end while this page is open; then the page goes to sign-in by itself. */
const orSignedOut = async <T,>(work: Promise<T>) => {
  try {
    return await work
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) leave()
    throw err
  }
}

export function Account() {
  const { data: student, error, refetch } = useStudentQuery()
  const certificates = useCertificates()
  const leaving = useRef(false)
  const [changed, setChanged] = useState(false)
  const [resent, setResent] = useState(false)
  const [sentTo, setSentTo] = useState("")

  const goodbye = () => {
    leaving.current = true
    leave()
  }
  const signOut = useForm(async () => {
    await endSession()
    goodbye()
  })
  const password = useForm(async (v, form) => {
    setChanged(false)
    await orSignedOut(api.changePassword({ currentPassword: v.currentPassword!, newPassword: v.newPassword! }))
    form.reset()
    setChanged(true)
  })
  const resend = useForm(async () => {
    setResent(false)
    await orSignedOut(api.resendConfirmation())
    setResent(true)
  })
  const newEmail = useForm(async (v, form) => {
    setSentTo("")
    await orSignedOut(api.changeEmail({ email: v.email!, password: v.password! }))
    form.reset()
    setSentTo(v.email!)
  })
  const remove = useForm(async (v) => {
    await orSignedOut(api.deleteAccount({ password: v.password! }))
    goodbye()
  })

  if (student === undefined) return <div className="page">{error ? <LoadError error={error} retry={() => void refetch()} /> : <Loading label="Loading your account…" />}</div>
  if (!student) return <Navigate to={leaving.current ? "/" : "/signin?next=%2Faccount"} replace />

  return (
    <div className="page py-10 sm:py-14">
      <title>Your account | Learning Engine</title>
      <div className="max-w-md">
        <h1 className="text-4xl font-bold break-words">{student.name}</h1>
        <p className="mt-2 text-lg break-words text-muted">{student.email}</p>
        {student.unconfirmed && (
          <form onSubmit={resend.onSubmit} className="mt-5 space-y-3 rounded-xl bg-surface p-5 ring-1 ring-line">
            <p>Confirm your email address, so you can get back in if you forget your password. We've sent you a link.</p>
            <button disabled={resend.busy} className={cx(quietButton, "disabled:opacity-60")}>Send a new link</button>
            <FormError>{resend.message}</FormError>
            <p role="status">{resent && "Sent. Look in your spam folder if it doesn't arrive."}</p>
          </form>
        )}
        <form onSubmit={signOut.onSubmit} className="mt-6 space-y-3">
          <button disabled={signOut.busy} className={quietButton}>Sign out</button>
          <FormError>{signOut.message}</FormError>
        </form>

        {certificates && certificates.length > 0 && (
          <section className="mt-12" aria-labelledby="certificates-title">
            <h2 id="certificates-title" className="text-2xl font-bold">Your certificates</h2>
            <ul className="mt-3 space-y-2">
              {certificates.map((c) => <li key={c.code}><Link to={`/certificates/${c.code}`} className={textLink}>{c.courseTitle}</Link></li>)}
            </ul>
          </section>
        )}

        <section className="mt-12" aria-labelledby="password-title">
          <h2 id="password-title" className="text-2xl font-bold">Change your password</h2>
          <p className="mt-1 text-muted">This signs you out on your other devices.</p>
          <form onSubmit={password.onSubmit} noValidate className="mt-5 space-y-5">
            {/* Lets password managers know which account this is. */}
            <input type="text" name="email" autoComplete="username" value={student.email} readOnly hidden />
            <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" error={password.fields.currentPassword} />
            <Field label="New password" name="newPassword" type="password" autoComplete="new-password" hint="At least 8 characters" error={password.fields.newPassword} />
            <FormError>{password.message}</FormError>
            <button disabled={password.busy} className={cx(quietButton, "disabled:opacity-60")}>Change password</button>
            <p role="status">{changed && "Password changed."}</p>
          </form>
        </section>

        <details className="mt-12 border-t border-line pt-6">
          <summary className="cursor-pointer font-bold">Change your email address</summary>
          <p className="mt-3 text-muted">We'll send a link to the new address. Your account keeps the old one until you open it.</p>
          <form onSubmit={newEmail.onSubmit} noValidate className="mt-5 space-y-5">
            <Field label="New email" id="new-email" name="email" type="email" autoComplete="email" error={newEmail.fields.email} />
            <Field label="Password" id="email-password" name="password" type="password" autoComplete="current-password" error={newEmail.fields.password} />
            <FormError>{newEmail.message}</FormError>
            <button disabled={newEmail.busy} className={cx(quietButton, "disabled:opacity-60")}>Send the link</button>
            <p role="status" className="break-words">{sentTo && `We've sent a link to ${sentTo}. Open it to finish the change.`}</p>
          </form>
        </details>

        <details className="mt-6 border-t border-line pt-6">
          <summary className="cursor-pointer font-bold">Delete your account</summary>
          <p className="mt-3 text-muted">This removes your account, your progress in every course and your certificates, so their links stop working. It can't be undone.</p>
          <form onSubmit={remove.onSubmit} noValidate className="mt-5 space-y-5">
            <Field label="Password" id="delete-password" name="password" type="password" autoComplete="current-password" error={remove.fields.password} />
            <FormError>{remove.message}</FormError>
            <button disabled={remove.busy} className={cx(quietButton, "text-problem hover:text-problem hover:ring-problem disabled:opacity-60")}>Delete account and progress</button>
          </form>
        </details>
      </div>
    </div>
  )
}
