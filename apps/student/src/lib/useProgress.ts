import { useSyncExternalStore } from "react"

import { markLesson, parseProgress, visitLesson, type Progress } from "./progress"

const KEY = "learning-engine-progress"
const listeners = new Set<() => void>()

function read(): Progress {
  try {
    return parseProgress(localStorage.getItem(KEY))
  } catch {
    return {} // Storage is blocked: progress lasts until the tab closes.
  }
}

// Cached, because useSyncExternalStore needs the same object back until something changes.
let current = read()

function update(change: (p: Progress) => Progress) {
  // Another tab may have saved since; start from what is stored now.
  let stored: string | null = null
  try {
    stored = localStorage.getItem(KEY)
  } catch { /* storage is blocked */ }
  current = change(stored === null ? current : parseProgress(stored))
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch { /* storage is blocked or full */ }
  listeners.forEach((l) => l())
}

window.addEventListener("storage", (e) => {
  if (e.key !== KEY && e.key !== null) return
  current = read()
  listeners.forEach((l) => l())
})

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const useProgress = () => useSyncExternalStore(subscribe, () => current)
export const visit = (courseId: string, lessonId: string) => update((p) => visitLesson(p, courseId, lessonId, Date.now()))
export const setDone = (courseId: string, lessonId: string, done: boolean) => update((p) => markLesson(p, courseId, lessonId, done, Date.now()))
