/** How long lessons should be, in one place. */
export const LESSON = {
  targetMinMinutes: 8,
  targetMaxMinutes: 15,
  /** Pieces shorter than this are merged into a neighbour. */
  minSeconds: 4 * 60,
  /** Lessons longer than this are planned again on their own, then split evenly if still too long. */
  maxSeconds: 18 * 60,
  /** Videos shorter than this are a single lesson. */
  singleLessonSeconds: 12 * 60,
}

export const PLANNING = {
  /** Long videos are planned in windows of about this length. */
  windowSeconds: 30 * 60,
  /** A window boundary moves onto a chapter start this close to it. */
  windowSnapSeconds: 3 * 60,
  /** A lesson start moves onto a chapter start this close to it. */
  chapterSnapSeconds: 90,
}

export const MODULES = { minLessons: 2, targetLessons: 6, maxLessons: 10 }

/** The fewest lessons a stretch of video can be split into and keep every lesson ≤ 15 minutes. */
export function minLessonsFor(seconds: number): number {
  if (seconds < LESSON.singleLessonSeconds) return 1
  return Math.max(2, Math.ceil(seconds / (LESSON.targetMaxMinutes * 60)))
}
