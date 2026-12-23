import { Link, useLocation, useNavigate } from "react-router"

import { claimCertificate, useCertificates, useStudent } from "../lib/account"
import { withNext } from "../lib/next"
import { Field, FormError, useForm } from "./form"
import { cx, primaryButton, textLink } from "./ui"

/** On a finished course: get the certificate, or open the one already issued. */
export function CertificateOffer({ courseId, finished }: { courseId: string; finished: boolean }) {
  const student = useStudent()
  const certificates = useCertificates()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const claim = useForm(async (v) => {
    const certificate = await claimCertificate(student!.id, courseId, v.name!)
    await navigate(`/certificates/${certificate.code}`)
  })

  if (student === null) {
    if (!finished) return null
    return <p className="mt-6"><Link to={withNext("/signin", pathname)} className={textLink}>Sign in to get your certificate</Link></p>
  }
  if (!student || !certificates) return null

  const mine = certificates.find((c) => c.courseId === courseId)
  // Kept even when the course changes later and has unfinished lessons again.
  if (mine) return <p className="mt-6"><Link to={`/certificates/${mine.code}`} className={textLink}>See your certificate</Link></p>
  if (!finished) return null

  return (
    <section aria-labelledby="certificate-title" className="mt-8 max-w-xl rounded-xl bg-surface p-5 ring-1 ring-line sm:p-6">
      <h2 id="certificate-title" className="text-2xl font-bold">Get your certificate</h2>
      <p className="mt-1 text-muted">Anyone you give its link to can see your name, this course and the date.</p>
      <form onSubmit={claim.onSubmit} noValidate className="mt-5 space-y-5">
        <Field label="Name on the certificate" name="name" autoComplete="name" defaultValue={student.name} maxLength={80} hint="Check the spelling. It can't be changed later." error={claim.fields.name} />
        <FormError>{claim.message}</FormError>
        <button disabled={claim.busy} className={cx(primaryButton, "disabled:opacity-60")}>Create certificate</button>
      </form>
    </section>
  )
}
