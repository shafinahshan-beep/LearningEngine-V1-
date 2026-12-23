/**
 * Decisions about a finished course that must come out the same whoever runs the steps: the server,
 * which saves each step as it goes, and generate(), which keeps everything in memory.
 */

/** Without captions there is nothing true to write notes (or a quiz) from; the lesson only follows the video's chapters. */
export const canHaveNotes = (lesson: { sourceQuality?: string | null }) => lesson.sourceQuality !== "metadata-only"

/** Below this much spoken text (music, silence, missing captions) anything written about a lesson would be made up. */
const MIN_SPOKEN_CHARS = 300
export const hasEnoughSpeech = (lines: string) =>
  lines.replace(/^\[\d{2}:\d{2}:\d{2}\]\s*/gm, "").replace(/\s+/g, " ").trim().length >= MIN_SPOKEN_CHARS

/**
 * A course with one module names it after the course. When the AI then gives the course a better
 * title, that module must be renamed with it.
 */
export const moduleSharesCourseTitle = (modules: { title: string }[], courseTitle: string) =>
  modules.length === 1 && modules[0]!.title === courseTitle

/** What whoever reviews the course should know about it. */
export function courseWarnings(counts: {
  videosWithoutCaptions: number
  lessonsFailed: number
  /** Lessons that have captions, but too little speech in them. */
  lessonsTooQuiet: number
  videosLeftOut: number
}): string[] {
  const { videosWithoutCaptions, lessonsFailed, lessonsTooQuiet, videosLeftOut } = counts
  const warnings: string[] = []
  if (videosWithoutCaptions) {
    warnings.push(`${videosWithoutCaptions} video${videosWithoutCaptions === 1 ? " has" : "s have"} no captions; their lessons follow chapters only and have no notes.`)
  }
  if (lessonsFailed) {
    warnings.push(`${lessonsFailed} lesson${lessonsFailed === 1 ? " has" : "s have"} no notes because the AI failed. Rebuild to retry them.`)
  }
  if (lessonsTooQuiet) {
    warnings.push(
      `${lessonsTooQuiet} lesson${lessonsTooQuiet === 1 ? " has" : "s have"} too little speech for notes (music or silence?). Check ${lessonsTooQuiet === 1 ? "it" : "them"}, or write notes by hand.`
    )
  }
  if (videosLeftOut) {
    warnings.push(`${videosLeftOut} private, deleted or live video${videosLeftOut === 1 ? " was" : "s were"} left out.`)
  }
  return warnings
}
