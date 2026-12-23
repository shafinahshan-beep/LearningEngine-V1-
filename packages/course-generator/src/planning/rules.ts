/** How long lessons should be, in one place. Each lesson is shown as its own short video about one topic. */
export const LESSON = {
  targetMinMinutes: 2,
  targetMaxMinutes: 5,
  /** What most lessons come to; the model is told how many to expect from it. */
  typicalSeconds: 3 * 60,
  /** Pieces shorter than this are merged into a neighbour. */
  minSeconds: 60,
  /** Pieces shorter than this are joined with the next one, if together they stay within the target. */
  joinSeconds: 75,
  /** Lessons longer than this probably hold several topics, so they are planned again on their own. */
  replanSeconds: 6 * 60,
  /** Lessons still longer than this after that are split evenly. */
  maxSeconds: 8 * 60,
  /** Videos shorter than this are a single lesson. */
  singleLessonSeconds: 4 * 60,
}

export const PLANNING = {
  /** Long videos are planned in windows of about this length. */
  windowSeconds: 15 * 60,
  /** A window boundary moves onto a chapter start this close to it. */
  windowSnapSeconds: 2 * 60,
  /** A lesson start moves onto a chapter start this close to it. */
  chapterSnapSeconds: 30,
}

export const MODULES = { minLessons: 2, targetLessons: 8, maxLessons: 12 }

/** Lists of lessons longer than this leave out the summaries, so a course of hundreds of lessons still fits the model. */
export const MAX_OUTLINE_CHARS = 24_000

/** The fewest lessons a stretch of video can be split into and keep every lesson within the target. */
export function minLessonsFor(seconds: number): number {
  if (seconds < LESSON.singleLessonSeconds) return 1
  return Math.ceil(seconds / (LESSON.targetMaxMinutes * 60))
}
