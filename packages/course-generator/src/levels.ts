/** How hard a course is. The AI picks one of these for a finished course. */
export const COURSE_LEVELS = ["beginner", "intermediate", "advanced", "all-levels"] as const
export type CourseLevel = (typeof COURSE_LEVELS)[number]
