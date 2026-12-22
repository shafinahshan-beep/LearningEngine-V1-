import { useSyncExternalStore } from "react"

import { tokenStore } from "./api"

const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

export const auth = {
  signIn(token: string) {
    tokenStore.set(token)
    notify()
  },
  signOut() {
    tokenStore.clear()
    notify()
  },
}

/** The admin is signed in while a token is stored (the API decides if it is still valid). */
export function useSignedIn(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      window.addEventListener("storage", l)
      return () => {
        listeners.delete(l)
        window.removeEventListener("storage", l)
      }
    },
    () => Boolean(tokenStore.get())
  )
}
