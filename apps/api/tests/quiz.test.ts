import type { Worker } from "bullmq"
import request from "supertest"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { clock } from "@learning-engine/course-generator"

import { createApp } from "../src/app.js"
import { closeQueue, courseQueue } from "../src/jobs/queue.js"
import { startCourseWorker } from "../src/jobs/worker.js"
import { Course, CourseModule, Lesson, Video } from "../src/models/index.js"
import { LlmError, resetModelHealth, type LlmModel } from "../src/providers/llm/index.js"
import { writeQuiz } from "../src/services/writing/writeQuiz.js"
import { fakeLlm } from "./fakes.js"
import { ADMIN, createAdmin, useTestDb } from "./helpers.js"

const app = createApp()
const question = { question: "What is a route?", choices: ["A path", "A database"], answer: 0, explanation: "It maps a path." }

const until = async (check: () => Promise<boolean>, ms = 15_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error("timed out")
}

/** A published course: three normal lessons, one almost silent, one without captions. */
async function seed() {
  const lines = Array.from({ length: 60 }, (_, i) => `[${clock(i * 30)}] words about building an API with Express`).join("\n")
  await Video.create({ youtubeId: "vidA0000001", title: "Video", durationSeconds: 3000, transcript: { status: "available", lines } })
  const course = await Course.create({
    title: "Express",
    slug: "express",
    status: "published",
    source: { type: "video", url: "https://www.youtube.com/watch?v=vidA0000001", youtubeId: "vidA0000001" },
    videoIds: ["vidA0000001"],
    lessonCount: 5,
    generation: { state: "completed", progress: 100 },
  })
  const module = await CourseModule.create({ courseId: course._id, position: 1, title: "Basics" })
  const lesson = (position: number, over = {}) => ({ courseId: course._id, moduleId: module._id, position, videoId: "vidA0000001", startSeconds: (position - 1) * 600, endSeconds: position * 600, title: `Lesson ${position}`, notesStatus: "written", ...over })
  const lessons = await Lesson.insertMany([lesson(1), lesson(2), lesson(3), lesson(4, { notesStatus: "skipped" }), lesson(5, { notesStatus: "skipped", sourceQuality: "metadata-only" })])
  return { id: course.id as string, lessons: lessons.map((l) => l.id as string) }
}

describe("lesson quizzes", () => {
  useTestDb()
  let auth = {}
  let worker: Worker | null = null
  const work = (model: LlmModel) => {
    worker = startCourseWorker({ fetchSource: async () => { throw new Error("not a build") }, models: [model] })
  }

  beforeAll(async () => {
    await courseQueue().obliterate({ force: true })
  })
  beforeEach(async () => {
    resetModelHealth()
    await createAdmin()
    auth = { Authorization: `Bearer ${(await request(app).post("/api/v1/auth/login").send(ADMIN)).body.data.token}` }
  })
  afterEach(async () => {
    await worker?.close()
    worker = null
    await courseQueue().obliterate({ force: true })
  })
  afterAll(closeQueue)

  const base = (id: string) => `/api/v1/admin/courses/${id}`
  const publicQuiz = async (n: number) => (await request(app).get(`/api/v1/courses/express/lessons/${n}`).expect(200)).body.data.quiz

  it("writes the missing quizzes, hidden from learners until approved", async () => {
    const { id, lessons } = await seed()
    await request(app).patch(`${base(id)}/lessons/${lessons[0]}`).set(auth).send({ quiz: [question] }).expect(200)

    const res = await request(app).post(`${base(id)}/quizzes`).set(auth).expect(202)
    expect(res.body.data).toEqual({ queued: 2 }) // not the one with a quiz, nor the two without speech
    work(fakeLlm())
    await until(async () => (await Lesson.countDocuments({ courseId: id, quizJob: "queued" })) === 0)

    expect((await Lesson.findById(lessons[0]))!.quiz[0]!.question).toBe("What is a route?")
    const written = (await Lesson.findById(lessons[1]))!.toObject()
    expect(written).toMatchObject({ quizApproved: false, quizJob: "idle" })
    expect(written.quiz.map((q) => q.choices[q.answer])).toEqual(["right 1", "right 2", "right 3"])
    expect(await publicQuiz(2)).toEqual([])

    await request(app).patch(`${base(id)}/lessons/${lessons[1]}`).set(auth).send({ quizApproved: true }).expect(200)
    expect(await publicQuiz(2)).toHaveLength(3)
    expect(JSON.stringify((await request(app).get("/api/v1/courses/express")).body)).not.toContain("right 1")
    await request(app).post(`${base(id)}/quizzes`).set(auth).expect(409) // nothing left to write
    expect((await Course.findById(id))!.generation!.state).toBe("completed")
  })

  it("keeps the old quiz showing when writing it again fails", async () => {
    const { id, lessons } = await seed()
    const url = `${base(id)}/lessons/${lessons[0]}`
    await request(app).patch(url).set(auth).send({ quiz: [question], quizApproved: true }).expect(200)
    work(fakeLlm({ quiz: () => { throw new LlmError("model down", false) } }))
    await request(app).post(`${url}/quiz`).set(auth).expect(202)
    await until(async () => (await Lesson.findById(lessons[0]))!.quizJob === "failed")

    expect(await publicQuiz(1)).toHaveLength(1)
    expect((await Course.findById(id))!.generation!.state).toBe("completed") // a failed quiz isn't a failed build
  })

  it("never overwrites a quiz saved by hand while the AI was writing", async () => {
    const { id, lessons } = await seed()
    const url = `${base(id)}/lessons/${lessons[0]}`
    let started = () => {}
    let release = () => {}
    const writing = new Promise<void>((r) => (started = r))
    const gate = new Promise<void>((r) => (release = r))
    const model = fakeLlm()
    work({ id: "slow", chat: async (req) => { started(); await gate; return model.chat(req) } })
    await request(app).post(`${url}/quiz`).set(auth).expect(202)
    await writing
    await request(app).patch(url).set(auth).send({ quiz: [question] }).expect(200)
    release()
    await until(async () => !(await courseQueue().getJob(`quiz-${lessons[0]}`)))
    expect((await Lesson.findById(lessons[0]))!.quiz.map((q) => q.question)).toEqual(["What is a route?"])
  })

  it("reports a quiz whose job was lost as failed, so it can be asked for again", async () => {
    const { id, lessons } = await seed()
    await request(app).post(`${base(id)}/lessons/${lessons[0]}/quiz`).set(auth).expect(202)
    const job = async () => (await request(app).get(base(id)).set(auth).expect(200)).body.data.modules[0].lessons[0].quizJob
    expect(await job()).toBe("queued")
    await courseQueue().obliterate({ force: true })
    expect(await job()).toBe("failed")
    await request(app).post(`${base(id)}/lessons/${lessons[0]}/quiz`).set(auth).expect(202)
  })

  it("checks quizzes saved by hand", async () => {
    const { id, lessons } = await seed()
    const save = (body: object) => request(app).patch(`${base(id)}/lessons/${lessons[0]}`).set(auth).send(body)
    await save({ quiz: [{ ...question, answer: 2 }] }).expect(400)
    await save({ quiz: [{ ...question, choices: ["Same", "same"] }] }).expect(400)
    await save({ quiz: [{ ...question, choices: ["Only one"] }] }).expect(400)
    await save({ quizApproved: true }).expect(400) // nothing to show

    await save({ quiz: [question], quizApproved: true }).expect(200)
    const emptied = await save({ quiz: [] }).expect(200)
    expect(emptied.body.data).toMatchObject({ quiz: [], quizApproved: false })
  })

  it("refuses lessons without a transcript, and visitors who aren't admins", async () => {
    const { id, lessons } = await seed()
    await request(app).post(`${base(id)}/lessons/${lessons[4]}/quiz`).set(auth).expect(400)
    await request(app).post(`${base(id)}/quizzes`).expect(401)
    await request(app).post(`${base(id)}/lessons/${lessons[0]}/quiz`).expect(401)
  })

  it("handles lessons saved before quizzes existed", async () => {
    const { id } = await seed()
    await Lesson.collection.updateMany({}, { $unset: { quiz: "", quizApproved: "", quizJob: "" } })
    expect(await publicQuiz(1)).toEqual([])
    const res = await request(app).get(base(id)).set(auth).expect(200)
    expect(res.body.data.modules[0].lessons[0]).toMatchObject({ quiz: [], quizApproved: false, quizJob: "idle" })
    expect((await request(app).post(`${base(id)}/quizzes`).set(auth).expect(202)).body.data.queued).toBe(3)
  })

  it("asks once for rewording when a quiz talks about its source, but keeps it if that doesn't help", async () => {
    let calls = 0
    const model: LlmModel = {
      id: "wordy",
      chat: async () => {
        calls++
        return { text: JSON.stringify({ questions: [1, 2, 3].map((n) => ({ question: `Q${n}`, correct: "Yes", wrong: ["Never", "No", "Maybe"], explanation: "The lesson states so." })) }) }
      },
    }
    const input = { courseTitle: "c", lessonTitle: "l", startSeconds: 0, lines: "[00:00:00] hi" }
    expect((await writeQuiz({ ...input, models: [model] })).questions).toHaveLength(3)
    expect(calls).toBe(2)
  })

  it("sends back an answer with the same choice twice", async () => {
    let calls = 0
    const model: LlmModel = {
      id: "dup",
      chat: async () => ({ text: JSON.stringify({ questions: [1, 2, 3].map((n) => ({ question: `Q${n}`, correct: "Yes", wrong: [calls++ ? "Never" : "yes", "No", "Maybe"], explanation: "x" })) }) }),
    }
    const { questions } = await writeQuiz({ courseTitle: "c", lessonTitle: "l", startSeconds: 0, lines: "[00:00:00] hi", models: [model] })
    expect(questions.every((q) => q.choices.length === 4 && q.choices[q.answer] === "Yes")).toBe(true)
    expect(calls).toBeGreaterThan(3)
  })
})
