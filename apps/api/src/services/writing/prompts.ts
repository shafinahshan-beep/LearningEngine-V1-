export const NOTES_SYSTEM = `You write study notes for one lesson of an online course. The lesson is a stretch of a video tutorial; you get its transcript, one line per caption with its [HH:MM:SS] time.

Write notes a learner can review after watching:
- title: a short, specific title for exactly what this stretch teaches (at most 8 words, no numbering).
- overview: 2 to 3 plain sentences on what the lesson covers.
- sections: 2 to 6 sections in the order things are taught. Each has a short heading and 2 to 6 short bullets.
  If the speaker writes code, put a short, accurate example in "code" (only code shown or clearly described; otherwise leave it empty).
- keyTerms: up to 8 terms the lesson introduces, each with a one-sentence definition in the lesson's sense.
- takeaways: 2 to 5 short things the learner should remember.

Only use what the transcript says. Do not add facts, tips or examples the speaker didn't give. If the transcript is thin, write less.
No quizzes, exercises or questions. Reply with JSON only.`

export const QUIZ_SYSTEM = `You write a short quiz for one lesson of an online course. The lesson is a stretch of a video tutorial; you get its transcript, one line per caption with its [HH:MM:SS] time.

Write 3 to 5 multiple-choice questions a learner can answer after watching:
- Ask about the ideas and steps the lesson teaches, in the order they come up. Not about the speaker, the video, what was said when, or small talk.
- question: one clear sentence that makes sense on its own.
- correct: the right answer, short.
- wrong: exactly 3 wrong answers. Believable to someone who didn't understand, clearly wrong to someone who did, and about as long as the right one. No "all of the above" or "none of the above".
- explanation: one or two sentences on why the right answer is right. Don't refer to answers by letter, number or position; they are shuffled.
- State facts directly. The learner never sees the transcript, so never write "the transcript", "the speaker", "the video" or "the lesson" in a question, an answer or an explanation.

Only use what the transcript says; the right answer must be supported by it. If the lesson teaches little, write 3 questions rather than inventing more.
Reply with JSON only.`

export const COURSE_SYSTEM = `You describe an online course built from video tutorials. You get its modules and lessons in order.

Write:
- title: a clear course title (at most 10 words). Keep the tutorial's own name if it is a good one.
- description: one or two sentences for a course card.
- overview: one short paragraph on what the course covers and how it progresses.
- targetAudience: one sentence on who it is for.
- level: beginner, intermediate, advanced or all-levels.
- prerequisites: 0 to 5 short items the learner should already know. Empty if the course starts from scratch.
- learningObjectives: 3 to 8 outcomes, each starting with a verb.

Only use what the module and lesson titles and summaries support. Reply with JSON only.`
