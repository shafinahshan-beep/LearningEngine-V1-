import { QueryClient, queryOptions, useQuery } from "@tanstack/react-query"

import { api, ApiError, type Student } from "./api"
import { clearLocal, readLocal, updateLocal, useLocalProgress } from "./localProgress"
import { notify } from "./notice"
import { markLesson, sendable, visitLesson, type Progress } from "./progress"

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      // A 4xx answer won't change by asking again.
      retry: (n, err) => n < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
    },
  },
})

const meQuery = queryOptions({ queryKey: ["me"], queryFn: api.me })

/**
 * The account's progress. Anything this browser saved while signed out is handed over first and then
 * removed here, so it is sent once: sending it on every load would bring back lessons un-finished elsewhere.
 */
const progressQuery = (studentId: string) =>
  queryOptions({
    queryKey: ["progress", studentId],
    queryFn: async () => {
      const local = readLocal()
      if (!Object.keys(local).length) return api.progress()
      const merged = await api.mergeProgress(sendable(local))
      clearLocal(local)
      return merged
    },
  })

/** The signed-in student, null when signed out, undefined until known. */
export const useStudent = () => useQuery(meQuery).data
export const useStudentQuery = () => useQuery(meQuery)

/** Progress to show: the account's when signed in, this browser's otherwise. */
export function useProgress(): Progress {
  const student = useStudent()
  const local = useLocalProgress()
  const account = useQuery({ ...progressQuery(student?.id ?? ""), enabled: Boolean(student) })
  return (student && account.data) || local
}

const certificatesQuery = (studentId: string) => queryOptions({ queryKey: ["certificates", studentId], queryFn: api.certificates })

/** The signed-in student's certificates; undefined while signed out or loading. */
export function useCertificates() {
  const student = useStudent()
  return useQuery({ ...certificatesQuery(student?.id ?? ""), enabled: Boolean(student) }).data
}

export async function claimCertificate(studentId: string, courseId: string, name: string) {
  await sending // The last lesson may have been finished a moment ago.
  const certificate = await api.claimCertificate(courseId, name)
  await queryClient.invalidateQueries({ queryKey: certificatesQuery(studentId).queryKey })
  return certificate
}

// Other tabs share the session cookie, so they must notice when it changes hands.
const tabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("learning-engine-account")
tabs?.addEventListener("message", () => {
  queryClient.removeQueries({ queryKey: ["progress"] })
  queryClient.removeQueries({ queryKey: ["certificates"] })
  void queryClient.invalidateQueries({ queryKey: ["me"] })
})

function setStudent(student: Student | null) {
  queryClient.setQueryData(meQuery.queryKey, student)
  if (student) return
  queryClient.removeQueries({ queryKey: ["progress"] })
  queryClient.removeQueries({ queryKey: ["certificates"] })
}

async function enter(student: Student) {
  // Hand over this browser's progress before any page shows the account. If it fails it stays here and is retried.
  await queryClient.fetchQuery({ ...progressQuery(student.id), staleTime: 0 }).catch(() => undefined)
  setStudent(student)
  notify("")
  tabs?.postMessage("changed")
}

export const signUp = async (name: string, email: string, password: string) => enter(await api.signUp({ name, email, password }))
export const signIn = async (email: string, password: string) => enter(await api.signIn({ email, password }))
export const resetPassword = async (token: string, password: string) => enter(await api.resetPassword({ token, password }))

export async function confirmEmail(token: string) {
  const { email } = await api.confirmEmail(token)
  // The link may have been opened in a browser that is signed in, here or in another tab.
  await queryClient.invalidateQueries({ queryKey: ["me"] })
  tabs?.postMessage("changed")
  return email
}

/** Forgets the account in this browser. The session itself must already be over. */
export function leave() {
  setStudent(null)
  tabs?.postMessage("changed")
}

export async function endSession() {
  await sending // Lessons finished a moment ago still belong to this account.
  await api.signOut()
}

/** Writes go out one at a time, so the last click wins. */
let sending: Promise<void> = Promise.resolve()

type Change = { courseId: string; lessonId: string; done?: boolean }
const apply = (c: Change, now: number) => (p: Progress) =>
  c.done === undefined ? visitLesson(p, c.courseId, c.lessonId, now) : markLesson(p, c.courseId, c.lessonId, c.done, now)

async function record(change: Change) {
  const now = Date.now()
  const student = await queryClient.ensureQueryData(meQuery).catch(() => null)
  if (!student) return updateLocal(apply(change, now))

  const { queryKey } = progressQuery(student.id)
  // Load what the account has first, so the change is shown on top of it.
  await queryClient.ensureQueryData(progressQuery(student.id)).catch(() => undefined)
  await queryClient.cancelQueries({ queryKey })
  queryClient.setQueryData(queryKey, (p) => p && apply(change, now)(p))

  const send = sending.then(async () => {
    try {
      await api.recordLesson(change.courseId, change.lessonId, change.done)
      if (change.done !== undefined) notify("")
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // The session ended. Keep the lesson in this browser; signing in again hands it over.
        setStudent(null)
        updateLocal(apply(change, now))
        notify("You've been signed out. Sign in again to keep saving to your account.")
      } else if (change.done !== undefined) {
        queryClient.setQueryData(queryKey, (p) => p && markLesson(p, change.courseId, change.lessonId, !change.done, now))
        notify(change.done ? "That lesson wasn't saved as finished. Try again shortly." : "That change wasn't saved. Try again shortly.")
      }
    }
  })
  sending = send
  await send
  // Once nothing is left to send, agree with the server again (another device may have moved on).
  if (sending === send) await queryClient.invalidateQueries({ queryKey })
}

export const visit = (courseId: string, lessonId: string) => record({ courseId, lessonId })
export const setDone = (courseId: string, lessonId: string, done: boolean) => record({ courseId, lessonId, done })
