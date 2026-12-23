import { useSyncExternalStore } from "react"

import { parseProgress, type Progress } from "./progress"

/** Progress of a learner who isn't signed in. Signing in moves it to the account and empties this. */
const KEY = "learning-engine-progress"
const listeners = new Set<() => void>()

function stored(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null // Storage is blocked: progress lasts until the tab closes.
  }
}

// Cached, because useSyncExternalStore needs the same object back until something changes.
let current = parseProgress(stored())

function set(next: Progress) {
  current = next
  try {
    if (Object.keys(next).length) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch { /* storage is blocked or full */ }
  listeners.forEach((l) => l())
}

/** What is saved now, including changes from other tabs. */
export function readLocal(): Progress {
  const raw = stored()
  return raw === null ? current : parseProgress(raw)
}

export const updateLocal = (change: (p: Progress) => Progress) => set(change(readLocal()))

/** Empties it after `sent` has reached the account, unless something was added in the meantime. */
export function clearLocal(sent: Progress) {
  if (JSON.stringify(readLocal()) === JSON.stringify(sent)) set({})
}

window.addEventListener("storage", (e) => {
  if (e.key !== KEY && e.key !== null) return
  current = parseProgress(stored())
  listeners.forEach((l) => l())
})

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const useLocalProgress = () => useSyncExternalStore(subscribe, () => current)
