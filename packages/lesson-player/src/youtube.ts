/** The parts of YouTube's IFrame Player API used here: https://developers.google.com/youtube/iframe_api_reference */
export type YouTubePlayer = {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getVolume(): number
  setVolume(volume: number): void
  isMuted(): boolean
  mute(): void
  unMute(): void
  setPlaybackRate(rate: number): void
  loadModule(name: "captions"): void
  unloadModule(name: "captions"): void
  destroy(): void
}

type YouTubeApi = {
  Player: new (
    iframe: HTMLIFrameElement,
    options: {
      host: string
      events: {
        onReady: () => void
        onStateChange: (event: { data: number }) => void
        onError: () => void
      }
    }
  ) => YouTubePlayer
}

declare global {
  interface Window {
    YT?: YouTubeApi
    onYouTubeIframeAPIReady?: () => void
  }
}

export const STATE = { ended: 0, playing: 1, paused: 2, buffering: 3 }

let loading: Promise<YouTubeApi> | null = null

/** Loads YouTube's script once, when the first lesson is played. A failed load can be tried again. */
export function loadYouTube(): Promise<YouTubeApi> {
  loading ??= new Promise<YouTubeApi>((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT)
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!)
    const script = document.createElement("script")
    script.src = "https://www.youtube.com/iframe_api"
    script.onerror = () => {
      script.remove()
      loading = null
      reject(new Error("YouTube's player didn't load"))
    }
    document.head.append(script)
  })
  return loading
}
