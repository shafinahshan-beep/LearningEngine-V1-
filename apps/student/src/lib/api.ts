/** Read-only client for the public Course Service API. No sign-in: only published courses are ever returned. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

type Envelope<T> = { success: true; data: T; meta?: PageMeta } | { success: false; error: { code: string; message: string } }

async function request<T>(path: string): Promise<{ data: T; meta?: PageMeta }> {
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`)
  } catch {
    throw new ApiError(0, "Can't reach the course library. Check your connection and try again.")
  }
  const json = (await res.json().catch(() => null)) as Envelope<T> | null
  if (json?.success) return { data: json.data, meta: json.meta }
  if (res.status === 429) throw new ApiError(429, "Too many requests from your connection. Wait a minute, then try again.")
  if (res.status >= 500 || !json) throw new ApiError(res.status, "The course library isn't answering right now. Try again shortly.")
  throw new ApiError(res.status, json.error.message)
}

const ref = encodeURIComponent

export const api = {
  courses: (query: string) => request<CourseCard[]>(`/courses?${query}`) as Promise<{ data: CourseCard[]; meta: PageMeta }>,
  categories: () => request<Category[]>("/categories").then((r) => r.data),
  course: (slugOrId: string) => request<Course>(`/courses/${ref(slugOrId)}`).then((r) => r.data),
  lesson: (slug: string, position: string) => request<Lesson>(`/courses/${ref(slug)}/lessons/${ref(position)}`).then((r) => r.data),
}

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

export type Lesson = {
  id: string
  course: { id: string; slug: string; title: string; lessonCount: number }
  module: { id: string; position: number; title: string } | null
  position: number
  title: string
  summary: string
  durationSeconds: number
  embedUrl: string
  watchUrl: string
  notes: Notes | null
  sourceQuality: "transcript" | "metadata-only"
  previousPosition: number | null
  nextPosition: number | null
}
