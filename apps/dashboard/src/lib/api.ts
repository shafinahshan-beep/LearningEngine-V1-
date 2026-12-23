/** Thin client for the Course Service API. The token lives in localStorage; a 401 signs the admin out. */
const TOKEN_KEY = "course-studio-token"

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { path: string; message: string }[]
  ) {
    super(message)
  }
}

type Envelope<T> = { success: true; data: T; meta?: PageMeta } | { success: false; error: { code: string; message: string; details?: { path: string; message: string }[] } }

async function request<T>(method: string, path: string, body?: unknown): Promise<{ data: T; meta?: PageMeta }> {
  const token = tokenStore.get()
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, "NETWORK", "Can't reach the course service. Check that the API is running.")
  }
  const json = (await res.json().catch(() => null)) as Envelope<T> | null
  if (res.status === 401 && path !== "/auth/login") {
    tokenStore.clear()
    window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`)
  }
  if (!json) throw new ApiError(res.status, "BAD_RESPONSE", `The service answered ${res.status} with no data.`)
  if (!json.success) throw new ApiError(res.status, json.error.code, json.error.message, json.error.details)
  return { data: json.data, meta: json.meta }
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path).then((r) => r.data),
  page: <T>(path: string) => request<T[]>("GET", path) as Promise<{ data: T[]; meta: PageMeta }>,
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body).then((r) => r.data),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body).then((r) => r.data),
  delete: <T>(path: string) => request<T>("DELETE", path).then((r) => r.data),
}

// ---- Types (what the API returns) ----

export type PageMeta = { page: number; limit: number; total: number; pages: number }
export type Level = "beginner" | "intermediate" | "advanced" | "all-levels"
export const LEVELS: Level[] = ["beginner", "intermediate", "advanced", "all-levels"]
export type CourseStatus = "draft" | "published" | "unpublished"
export type GenState = "queued" | "extracting" | "transcribing" | "planning" | "grouping" | "writing" | "finalizing" | "completed" | "failed"

export type Generation = {
  jobId: string | null
  state: GenState
  progress: number
  stage: string
  error: string | null
  attempts: number
  startedAt: string | null
  finishedAt: string | null
  warnings: string[]
}

export type CourseRow = {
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
  status: CourseStatus
  source: { type: "video" | "playlist"; url: string; youtubeId: string }
  generation: Generation
  /** Learners with an account who opened the course, and how many of them finished it. */
  learners: number
  finished: number
  createdAt: string
  updatedAt: string
}

export type Notes = {
  overview: string
  sections: { heading: string; bullets: string[]; code?: string | null }[]
  keyTerms: { term: string; definition: string }[]
  takeaways: string[]
}

export type QuizQuestion = { question: string; choices: string[]; answer: number; explanation: string }

export type Lesson = {
  _id: string
  moduleId: string | null
  position: number
  videoId: string
  startSeconds: number
  endSeconds: number
  title: string
  summary: string
  notes: Notes | null
  notesStatus: "pending" | "written" | "failed" | "skipped"
  sourceQuality: "transcript" | "metadata-only"
  quiz: QuizQuestion[]
  quizApproved: boolean
  quizJob: "idle" | "queued" | "failed"
}

export type Module = { id: string; position: number; title: string; description: string; learningObjectives: string[]; lessons: Lesson[] }

export type ReviewCourse = Omit<CourseRow, "createdAt" | "updatedAt" | "learners" | "finished"> & {
  overview: string
  targetAudience: string
  prerequisites: string[]
  learningObjectives: string[]
  videos: { youtubeId: string; title: string; durationSeconds: number; thumbnailUrl: string; transcript?: { status: string; language?: string } }[]
  modules: Module[]
  unassignedLessons: Lesson[]
}

export type CourseInsights = {
  learners: number
  finished: number
  active: number
  stopped: number
  stoppedAfterDays: number
  lessons: { id: string; position: number; title: string; finished: number; active: number; stopped: number }[]
}

export type LogRow = { _id: string; step: string; label: string; state: "running" | "done" | "failed" | "interrupted"; detail: string; startedAt: string; finishedAt: string | null }
export type BuildStatus = { courseId: string; title: string; status: CourseStatus; generation: Generation; running: boolean; stalled: boolean; noWorker: boolean; workers: number; log: LogRow[] }

export type Stats = {
  total: number
  published: number
  drafts: number
  unpublished: number
  building: number
  failed: number
  recentBuilds: (Partial<Generation> & { id: string; title: string; status: CourseStatus })[]
}

export type GenerateResult = { courseId: string; jobId: string; status: "queued" | "exists" | "already-building" }
