import type { Progress } from "./progress"

/** Client for the public course API and the learner's own account. The session is a cookie that scripts can't read. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Messages for single form fields, by field name. */
    public fields: Record<string, string> = {}
  ) {
    super(message)
  }
}

type Envelope<T> = { success: true; data: T; meta?: PageMeta } | { success: false; error: { code: string; message: string; details?: unknown } }

async function request<T>(path: string, method = "GET", body?: unknown): Promise<{ data: T; meta?: PageMeta }> {
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, { method, ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) })
  } catch {
    throw new ApiError(0, "Can't reach the course library. Check your connection and try again.")
  }
  const json = (await res.json().catch(() => null)) as Envelope<T> | null
  if (json?.success) return { data: json.data, meta: json.meta }
  if (res.status === 429) {
    const minutes = Math.max(1, Math.ceil(Number(res.headers.get("Retry-After")) / 60) || 1)
    throw new ApiError(429, `Too many tries from your connection. Wait ${minutes === 1 ? "a minute" : `${minutes} minutes`}, then try again.`)
  }
  if (res.status >= 500 || !json) throw new ApiError(res.status, "The course library isn't answering right now. Try again shortly.")
  throw new ApiError(res.status, json.error.message, fieldMessages(json.error.details))
}

function fieldMessages(details: unknown): Record<string, string> {
  if (!Array.isArray(details)) return {}
  const list = details as { path: string; message: string }[]
  // Reversed, so the first message for a field wins.
  return Object.fromEntries(list.filter((d) => d.path).map((d) => [d.path, d.message] as const).reverse())
}

const send = <T>(method: string, path: string, body?: unknown) => request<T>(`/student${path}`, method, body).then((r) => r.data)

const ref = encodeURIComponent

export const api = {
  courses: (query: string) => request<CourseCard[]>(`/courses?${query}`) as Promise<{ data: CourseCard[]; meta: PageMeta }>,
  categories: () => request<Category[]>("/categories").then((r) => r.data),
  course: (slugOrId: string) => request<Course>(`/courses/${ref(slugOrId)}`).then((r) => r.data),
  lesson: (slug: string, position: string) => request<Lesson>(`/courses/${ref(slug)}/lessons/${ref(position)}`).then((r) => r.data),

  me: () => send<Student | null>("GET", "/me"),
  signUp: (body: { name: string; email: string; password: string }) => send<Student>("POST", "/signup", body),
  signIn: (body: { email: string; password: string }) => send<Student>("POST", "/signin", body),
  signOut: () => send<null>("POST", "/signout"),
  changePassword: (body: { currentPassword: string; newPassword: string }) => send<null>("POST", "/password", body),
  forgotPassword: (body: { email: string }) => send<null>("POST", "/password/forgot", body),
  resetPassword: (body: { token: string; password: string }) => send<Student>("POST", "/password/reset", body),
  confirmEmail: (token: string) => send<{ email: string }>("POST", "/email/confirm", { token }),
  resendConfirmation: () => send<null>("POST", "/email/resend"),
  changeEmail: (body: { email: string; password: string }) => send<null>("POST", "/email", body),
  deleteAccount: (body: { password: string }) => send<null>("DELETE", "/account", body),
  progress: () => send<Progress>("GET", "/progress"),
  mergeProgress: (local: Progress) => send<Progress>("POST", "/progress/merge", local),
  certificates: () => send<Certificate[]>("GET", "/certificates"),
  claimCertificate: (courseId: string, name: string) => send<Certificate>("POST", `/certificates/${ref(courseId)}`, { name }),
  certificate: (code: string) => request<Certificate & { courseSlug: string | null }>(`/certificates/${ref(code)}`).then((r) => r.data),
  recordLesson: (courseId: string, lessonId: string, done?: boolean) => send<null>("PATCH", `/progress/${ref(courseId)}`, { lessonId, done }),
}

/** `unconfirmed`: ask the learner to confirm their email address. */
export type Student = { id: string; name: string; email: string; unconfirmed: boolean }
export type Certificate = { code: string; courseId: string; name: string; courseTitle: string; lessonSeconds: number[]; issuedAt: string }
export type PageMeta = { page: number; limit: number; total: number; pages: number }
export type Category = { name: string; courseCount: number }
export type Level = "beginner" | "intermediate" | "advanced" | "all-levels"
export const LEVELS: Record<Level, string> = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced", "all-levels": "All levels" }

export type CourseCard = {
  id: string
  slug: string
  title: string
  description: string
  thumbnailUrl: string
  category: string
  level: Level
  language: string
  totalSeconds: number
  lessonCount: number
  publishedAt: string | null
}

export type LessonOutline = {
  id: string
  position: number
  title: string
  summary: string
  durationSeconds: number
  hasNotes: boolean
}

export type Module = { id: string; position: number; title: string; description: string; learningObjectives: string[]; lessons: LessonOutline[] }

export type Course = CourseCard & {
  overview: string
  targetAudience: string
  prerequisites: string[]
  learningObjectives: string[]
  source: { type?: "video" | "playlist"; url?: string }
  modules: Module[]
}

export type Notes = {
  overview: string
  sections: { heading: string; bullets: string[]; code?: string | null }[]
  keyTerms: { term: string; definition: string }[]
  takeaways: string[]
}

export type QuizQuestion = { question: string; choices: string[]; answer: number; explanation: string }

export type Lesson = {
  id: string
  course: { id: string; slug: string; title: string; lessonCount: number }
  module: { id: string; position: number; title: string } | null
  position: number
  title: string
  summary: string
  videoId: string
  startSeconds: number
  endSeconds: number
  durationSeconds: number
  embedUrl: string
  watchUrl: string
  notes: Notes | null
  /** Missing in answers cached before quizzes existed. */
  quiz?: QuizQuestion[]
  sourceQuality: "transcript" | "metadata-only"
  previousPosition: number | null
  nextPosition: number | null
}
