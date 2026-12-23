import { Types, type QueryFilter } from "mongoose"

import { withQueue } from "../jobs/queue.js"
import { clearLog } from "../jobs/track.js"
import { Course, CourseModule, Lesson, Video, type CourseDoc } from "../models/index.js"
import { HttpError } from "../utils/httpError.js"
import type { adminListQuery, publicListQuery } from "../validators/course.js"
import type { z } from "zod"
import { isBuildRunning } from "./generation.service.js"
import { learnerCounts } from "./insights.service.js"
import { settleLostQuizJobs } from "./quiz.service.js"
import { clearCourseProgress } from "./progress.service.js"

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const embedUrl = (videoId: string, start: number, end: number) =>
  `https://www.youtube-nocookie.com/embed/${videoId}?start=${start}&end=${end}&rel=0`


function pageMeta(page: number, limit: number, total: number) {
  return { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) }
}

function searchFilter(search?: string): QueryFilter<CourseDoc> {
  if (!search) return {}
  const re = new RegExp(escapeRegex(search), "i")
  return { $or: [{ title: re }, { description: re }, { category: re }] }
}

/** A published course by slug or id; 404 for drafts, so unpublished courses never leak. */
async function findPublished(ref: string) {
  const byId = Types.ObjectId.isValid(ref) && /^[a-f0-9]{24}$/i.test(ref)
  const course = await Course.findOne({ ...(byId ? { _id: ref } : { slug: ref.toLowerCase() }), status: "published" }).lean()
  if (!course) throw HttpError.notFound("Course not found")
  return course
}

// ---------------------------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------------------------

const CARD_FIELDS = "slug title description thumbnailUrl category level language totalSeconds lessonCount publishedAt"

export async function listPublished(q: z.infer<typeof publicListQuery>) {
  const filter: QueryFilter<CourseDoc> = {
    status: "published",
    ...searchFilter(q.search),
    ...(q.category ? { category: new RegExp(`^${escapeRegex(q.category)}$`, "i") } : {}),
    ...(q.level ? { level: q.level } : {}),
    ...(q.language ? { language: new RegExp(`^${escapeRegex(q.language)}$`, "i") } : {}),
  }
  const [items, total] = await Promise.all([
    Course.find(filter).sort({ publishedAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).select(CARD_FIELDS).lean(),
    Course.countDocuments(filter),
  ])
  return { items: items.map(toCard), meta: pageMeta(q.page, q.limit, total) }
}

function toCard(c: CourseDoc & { _id: Types.ObjectId }) {
  return {
    id: String(c._id),
    slug: c.slug,
    title: c.title,
    description: c.description,
    thumbnailUrl: c.thumbnailUrl,
    category: c.category,
    level: c.level,
    language: c.language,
    totalSeconds: c.totalSeconds,
    lessonCount: c.lessonCount,
    publishedAt: c.publishedAt,
  }
}

/** Categories of published courses with their course counts, merged across letter case (as the filter is). */
export async function listPublishedCategories() {
  return Course.aggregate<{ name: string; courseCount: number }>([
    { $match: { status: "published" } },
    { $group: { _id: { $toLower: "$category" }, name: { $min: "$category" }, courseCount: { $sum: 1 } } },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, name: 1, courseCount: 1 } },
  ])
}

/** A published course with its modules and lesson outlines (no notes). */
export async function getPublishedCourse(ref: string) {
  const course = await findPublished(ref)
  const [modules, lessons] = await Promise.all([
    CourseModule.find({ courseId: course._id }).sort({ position: 1 }).lean(),
    Lesson.find({ courseId: course._id }).sort({ position: 1 }).select("-notes -quiz").lean(),
  ])
  return {
    ...toCard(course),
    overview: course.overview,
    targetAudience: course.targetAudience,
    prerequisites: course.prerequisites,
    learningObjectives: course.learningObjectives,
    source: { type: course.source?.type, url: course.source?.url },
    modules: modules.map((m) => ({
      id: String(m._id),
      position: m.position,
      title: m.title,
      description: m.description,
      learningObjectives: m.learningObjectives,
      lessons: lessons
        .filter((l) => String(l.moduleId) === String(m._id))
        .map((l) => ({
          id: String(l._id),
          position: l.position,
          title: l.title,
          summary: l.summary,
          videoId: l.videoId,
          startSeconds: l.startSeconds,
          endSeconds: l.endSeconds,
          durationSeconds: l.endSeconds - l.startSeconds,
          hasNotes: l.notesStatus === "written",
        })),
    })),
  }
}

/** One lesson of a published course with its notes, embed URL, and previous/next positions. */
export async function getPublishedLesson(ref: string, position: number) {
  const course = await findPublished(ref)
  const lesson = await Lesson.findOne({ courseId: course._id, position }).lean()
  if (!lesson) throw HttpError.notFound("Lesson not found")
  const module = lesson.moduleId ? await CourseModule.findById(lesson.moduleId).select("title position").lean() : null
  return {
    id: String(lesson._id),
    course: { id: String(course._id), slug: course.slug, title: course.title, lessonCount: course.lessonCount },
    module: module ? { id: String(module._id), position: module.position, title: module.title } : null,
    position: lesson.position,
    title: lesson.title,
    summary: lesson.summary,
    videoId: lesson.videoId,
    startSeconds: lesson.startSeconds,
    endSeconds: lesson.endSeconds,
    durationSeconds: lesson.endSeconds - lesson.startSeconds,
    embedUrl: embedUrl(lesson.videoId, lesson.startSeconds, lesson.endSeconds),
    watchUrl: `https://www.youtube.com/watch?v=${lesson.videoId}&t=${lesson.startSeconds}s`,
    notes: lesson.notesStatus === "written" ? lesson.notes : null,
    /** Right answers included: the quiz is a self-check, graded in the browser. */
    quiz: lesson.quizApproved ? lesson.quiz : [],
    sourceQuality: lesson.sourceQuality,
    previousPosition: lesson.position > 1 ? lesson.position - 1 : null,
    nextPosition: lesson.position < course.lessonCount ? lesson.position + 1 : null,
  }
}

// ---------------------------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------------------------

async function findCourse(id: string) {
  const course = await Course.findById(id)
  if (!course) throw HttpError.notFound("Course not found")
  return course
}

export async function listAll(q: z.infer<typeof adminListQuery>) {
  const filter: QueryFilter<CourseDoc> = {
    ...searchFilter(q.search),
    ...(q.category ? { category: new RegExp(`^${escapeRegex(q.category)}$`, "i") } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.state ? { "generation.state": q.state } : {}),
  }
  const [items, total] = await Promise.all([
    Course.find(filter)
      .sort({ updatedAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .select(`${CARD_FIELDS} status source generation createdAt updatedAt`)
      .lean(),
    Course.countDocuments(filter),
  ])
  const learners = await learnerCounts(items.map((c) => c._id))
  return {
    items: items.map((c) => ({ ...toCard(c), ...learners.get(String(c._id))!, status: c.status, source: c.source, generation: c.generation, createdAt: c.createdAt, updatedAt: c.updatedAt })),
    meta: pageMeta(q.page, q.limit, total),
  }
}

/** Everything about one course for the review screen, including notes and drafts. */
export async function getForReview(id: string) {
  const course = await Course.findById(id).lean()
  if (!course) throw HttpError.notFound("Course not found")
  await settleLostQuizJobs(id)
  const [modules, found, videos] = await Promise.all([
    CourseModule.find({ courseId: id }).sort({ position: 1 }).lean(),
    Lesson.find({ courseId: id }).sort({ position: 1 }).lean(),
    Video.find({ youtubeId: { $in: course.videoIds } }).select("youtubeId title durationSeconds thumbnailUrl transcript.status transcript.language").lean(),
  ])
  // Lessons saved before quizzes existed don't have these fields.
  const lessons = found.map((l) => ({ ...l, quiz: l.quiz ?? [], quizApproved: l.quizApproved ?? false, quizJob: l.quizJob ?? "idle" }))
  return {
    ...course,
    id: String(course._id),
    videos: course.videoIds.map((vid) => videos.find((v) => v.youtubeId === vid)).filter(Boolean),
    modules: modules.map((m) => ({ ...m, id: String(m._id), lessons: lessons.filter((l) => String(l.moduleId) === String(m._id)) })),
    unassignedLessons: lessons.filter((l) => !l.moduleId),
  }
}

export async function updateCourse(id: string, patch: Record<string, unknown>) {
  const course = await findCourse(id)
  if (typeof patch.slug === "string" && patch.slug !== course.slug) {
    if (await Course.exists({ slug: patch.slug, _id: { $ne: course._id } })) throw HttpError.conflict("That slug is already used by another course")
  }
  if (typeof patch.title === "string") course.set("generation.titleProvided", true)
  if (typeof patch.level === "string") course.set("generation.levelProvided", true)
  course.set(patch)
  await course.save()
  return course.toObject()
}

export async function updateModule(id: string, moduleId: string, patch: Record<string, unknown>) {
  const module = await CourseModule.findOneAndUpdate({ _id: moduleId, courseId: id }, { $set: patch }, { returnDocument: "after", runValidators: true }).lean()
  if (!module) throw HttpError.notFound("Module not found")
  return module
}

/** Edits a lesson. Time changes are checked: inside the video, and no overlap with other lessons of the same video. */
export async function updateLesson(id: string, lessonId: string, patch: { startSeconds?: number; endSeconds?: number; notes?: unknown; quiz?: unknown[]; quizApproved?: boolean; [k: string]: unknown }) {
  const lesson = await Lesson.findOne({ _id: lessonId, courseId: id })
  if (!lesson) throw HttpError.notFound("Lesson not found")

  if (patch.startSeconds !== undefined || patch.endSeconds !== undefined) {
    const start = patch.startSeconds ?? lesson.startSeconds
    const end = patch.endSeconds ?? lesson.endSeconds
    if (end <= start) throw HttpError.badRequest("endSeconds must be after startSeconds")
    const video = await Video.findOne({ youtubeId: lesson.videoId }).select("durationSeconds").lean()
    if (video && end > video.durationSeconds) throw HttpError.badRequest(`endSeconds is past the end of the video (${video.durationSeconds} s)`)
    const overlap = await Lesson.findOne({
      courseId: id,
      videoId: lesson.videoId,
      _id: { $ne: lesson._id },
      startSeconds: { $lt: end },
      endSeconds: { $gt: start },
    }).select("position title")
    if (overlap) throw HttpError.badRequest(`That time range overlaps lesson ${overlap.position} ("${overlap.title}")`)
  }
  lesson.set(patch)
  if (patch.notes) lesson.notesStatus = "written"
  // A quiz edited by hand wins over one the AI is still writing.
  if (patch.quiz) lesson.quizJob = "idle"
  if (!lesson.quiz.length) {
    if (patch.quizApproved) throw HttpError.badRequest("This lesson has no quiz to show")
    lesson.quizApproved = false
  }
  await lesson.save()
  return lesson.toObject()
}

export async function setPublished(id: string, publish: boolean) {
  const course = await findCourse(id)
  if (publish) {
    if (course.generation?.state !== "completed") throw HttpError.conflict("Only a finished build can be published")
    if (!course.lessonCount) throw HttpError.conflict("This course has no lessons")
    if (course.slug.startsWith("draft-")) throw HttpError.conflict("Give the course a proper slug before publishing")
    course.status = "published"
    course.publishedAt = course.publishedAt ?? new Date()
  } else {
    if (course.status !== "published") throw HttpError.conflict("This course is not published")
    course.status = "unpublished"
  }
  await course.save()
  return { id, status: course.status, publishedAt: course.publishedAt }
}

/** Deletes a course with its modules, lessons and build log. Cached videos and transcripts are kept. */
export async function deleteCourse(id: string) {
  const course = await findCourse(id)
  if (await isBuildRunning(id)) {
    const jobId = course.generation?.jobId
    await withQueue(async (q) => {
      const job = jobId ? await q.getJob(jobId) : null
      if (job && (await job.getState()) === "active") throw HttpError.conflict("This course is being built right now; wait for the build to finish")
      await job?.remove()
    })
  }
  await Promise.all([CourseModule.deleteMany({ courseId: id }), Lesson.deleteMany({ courseId: id }), clearLog(id), clearCourseProgress(id)])
  await course.deleteOne()
  return { id, deleted: true }
}

/** Totals and recent builds for the dashboard overview. */
export async function stats() {
  const [byStatus, byState, recent] = await Promise.all([
    Course.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    Course.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$generation.state", n: { $sum: 1 } } }]),
    Course.find().sort({ "generation.startedAt": -1, updatedAt: -1 }).limit(8).select("title status generation.state generation.progress generation.startedAt generation.finishedAt generation.error").lean(),
  ])
  const count = (rows: { _id: string; n: number }[], key: string) => rows.find((r) => r._id === key)?.n ?? 0
  const building = byState.filter((r) => !["completed", "failed"].includes(r._id)).reduce((s, r) => s + r.n, 0)
  return {
    total: byStatus.reduce((s, r) => s + r.n, 0),
    published: count(byStatus, "published"),
    drafts: count(byStatus, "draft"),
    unpublished: count(byStatus, "unpublished"),
    building,
    failed: count(byState, "failed"),
    recentBuilds: recent.map((c) => ({ id: String(c._id), title: c.title, status: c.status, ...c.generation })),
  }
}
