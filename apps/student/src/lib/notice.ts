import { useSyncExternalStore } from "react"

/** One short message shown at the bottom of the page, for problems that happen in the background. */
let text = ""
const listeners = new Set<() => void>()

export function notify(message: string) {
  text = message
  listeners.forEach((l) => l())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const useNotice = () => useSyncExternalStore(subscribe, () => text)
