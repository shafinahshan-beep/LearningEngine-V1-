import { randomBytes } from "node:crypto"

import { Certificate, Course, Lesson, Progress, type CertificateDoc } from "../models/index.js"
import { HttpError } from "../utils/httpError.js"

/** Everything on a certificate is public to whoever has its link, so nothing else about the student goes in here. */
const view = (c: CertificateDoc) => ({
  code: c.code,
  courseId: String(c.courseId),
  name: c.name,
  courseTitle: c.courseTitle,
  lessonSeconds: c.lessonSeconds,
  issuedAt: c.issuedAt,
})

export async function listCertificates(studentId: string) {
  return (await Certificate.find({ studentId }).sort({ issuedAt: -1 }).lean()).map(view)
}

/** Issues the certificate for a finished course. Asking again returns the first one, unchanged. */
export async function issueCertificate(studentId: string, courseId: string, name: string) {
  const existing = await Certificate.findOne({ studentId, courseId }).lean()
  if (existing) return view(existing)

  const [course, lessons, progress] = await Promise.all([
    Course.findOne({ _id: courseId, status: "published" }).select("title").lean(),
    Lesson.find({ courseId }).sort({ position: 1 }).select("startSeconds endSeconds").lean(),
    Progress.findOne({ studentId, courseId }).select("done").lean(),
  ])
  if (!course) throw HttpError.notFound("Course not found")
  const done = new Set((progress?.done ?? []).map(String))
  if (!lessons.length || lessons.some((l) => !done.has(String(l._id)))) {
    throw new HttpError(409, "NOT_FINISHED", "Finish every lesson of this course first.")
  }
  try {
    const created = await Certificate.create({
      studentId,
      courseId,
      code: randomBytes(12).toString("hex"),
      name,
      courseTitle: course.title,
      lessonSeconds: lessons.map((l) => l.endSeconds - l.startSeconds),
      issuedAt: new Date(),
    })
    return view(created.toObject())
  } catch (err) {
    // Asked for twice at once: the other request issued it.
    const winner = typeof err === "object" && err && "code" in err && err.code === 11000 ? await Certificate.findOne({ studentId, courseId }).lean() : null
    if (winner) return view(winner)
    throw err
  }
}

/** The certificate behind a public link, with the course's address if it can be taken right now. */
export async function findCertificate(code: string) {
  const certificate = await Certificate.findOne({ code }).lean()
  if (!certificate) throw HttpError.notFound("Certificate not found")
  const course = await Course.findOne({ _id: certificate.courseId, status: "published" }).select("slug").lean()
  return { ...view(certificate), courseSlug: course?.slug ?? null }
}
