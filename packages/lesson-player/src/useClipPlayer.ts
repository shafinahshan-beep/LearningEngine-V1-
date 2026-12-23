import { useCallback, useEffect, useRef, useState } from "react"

import { embedUrl, isOver, toLessonTime, toVideoTime, type Clip } from "./clip"
import { loadYouTube, STATE, type YouTubePlayer } from "./youtube"

/** cover: not started. over: the lesson reached its end. */
export type Phase = "cover" | "loading" | "playing" | "paused" | "over" | "failed"

/** What the learner chose, kept while they go from lesson to lesson: each one is a new player. */
const chosen = { volume: { level: 100, muted: false }, rate: 1, captions: false }

/** After a jump YouTube still reports the old time for a moment. */
const JUMP_MS = 500

const showCaptions = (player: YouTubePlayer, on: boolean) => (on ? player.loadModule("captions") : player.unloadModule("captions"))

/**
 * Plays one part of a YouTube video as if it were the whole video: times run from 0:00 to the
 * lesson's length, and playback never leaves the lesson. Put `host` on an empty element.
 */
export function useClipPlayer(clip: Clip, title: string, startNow: boolean) {
  const { videoId, startSeconds, endSeconds } = clip
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<YouTubePlayer | null>(null)
  const [phase, setPhaseState] = useState<Phase>(startNow ? "loading" : "cover")
  // Also kept outside React, for the timer and the events from YouTube.
  const now = useRef(phase)
  const setPhase = useCallback((next: Phase) => {
    now.current = next
    setPhaseState(next)
  }, [])
  const [time, setTime] = useState(0)
  const [volume, setVolumeState] = useState(chosen.volume)
  const [rate, setRateState] = useState(chosen.rate)
  const [captions, setCaptionsState] = useState(chosen.captions)
  const jumpedAt = useRef(0)
  // For the player, which is ready only a moment after it is made.
  const latest = useRef({ rate, volume, captions })
  latest.current = { rate, volume, captions }
  useEffect(() => void Object.assign(chosen, { volume, rate, captions }), [volume, rate, captions])

  const finish = useCallback(() => {
    setPhase("over")
    setTime(endSeconds - startSeconds)
    player.current?.pauseVideo()
  }, [startSeconds, endSeconds, setPhase])

  const started = phase !== "cover" && phase !== "failed"

  useEffect(() => {
    if (!started) return
    const part = { videoId, startSeconds, endSeconds }
    let live = true
    let current: YouTubePlayer | null = null
    let captionsSet = false
    const iframe = document.createElement("iframe")
    iframe.src = embedUrl(part, location.origin)
    iframe.title = title
    iframe.allow = "autoplay; encrypted-media; picture-in-picture"
    // YouTube refuses to play embeds that don't say which site they are on.
    iframe.referrerPolicy = "strict-origin-when-cross-origin"
    iframe.className = "size-full"
    host.current?.replaceChildren(iframe)
    const element = host.current

    const watch = setInterval(() => {
      if (!player.current || now.current !== "playing" || Date.now() - jumpedAt.current < JUMP_MS) return
      const at = player.current.getCurrentTime()
      if (isOver(part, at)) finish()
      else setTime(toLessonTime(part, at))
    }, 200)

    loadYouTube().then(
      (YT) => {
        if (!live) return
        current = new YT.Player(iframe, {
          host: "https://www.youtube-nocookie.com",
          events: {
            onReady: () => {
              if (!live) return
              player.current = current
              const { rate, volume } = latest.current
              current!.setPlaybackRate(rate)
              current!.setVolume(volume.level)
              if (volume.muted) current!.mute()
              current!.playVideo()
            },
            onStateChange: ({ data }) => {
              if (!live) return
              if (data === STATE.playing) setPhase("playing")
              // YouTube may show captions nobody asked for, and its captions can be changed only once it plays.
              if (data === STATE.playing && !captionsSet) {
                captionsSet = true
                showCaptions(current!, latest.current.captions)
              }
              // Stopping at the end of the lesson also reports "paused"; it stays over.
              if (data === STATE.paused && now.current !== "over") setPhase("paused")
              if (data === STATE.ended) finish()
            },
            onError: () => live && setPhase("failed"),
          },
        })
      },
      () => live && setPhase("failed")
    )

    return () => {
      live = false
      clearInterval(watch)
      player.current = null
      current?.destroy()
      element?.replaceChildren()
    }
  }, [started, videoId, startSeconds, endSeconds, title, setPhase, finish])

  const seek = useCallback(
    (to: number) => {
      const part = { videoId, startSeconds, endSeconds }
      const target = toVideoTime(part, to)
      if (isOver(part, target)) return finish()
      jumpedAt.current = Date.now()
      setTime(to)
      player.current?.seekTo(target, true)
      if (now.current === "over") player.current?.playVideo()
    },
    [videoId, startSeconds, endSeconds, finish]
  )

  return {
    host,
    phase,
    time,
    volume,
    rate,
    captions,
    seek,
    replay: () => seek(0),
    toggle: () => {
      if (phase === "cover" || phase === "failed") setPhase("loading")
      else if (phase === "over") seek(0)
      else if (phase === "playing") player.current?.pauseVideo()
      else player.current?.playVideo()
    },
    setVolume: (level: number) => {
      player.current?.setVolume(level)
      player.current?.unMute()
      setVolumeState({ level, muted: level === 0 })
    },
    toggleMuted: () => {
      if (volume.muted) player.current?.unMute()
      else player.current?.mute()
      setVolumeState({ level: volume.muted && volume.level === 0 ? 50 : volume.level, muted: !volume.muted })
    },
    setRate: (next: number) => {
      player.current?.setPlaybackRate(next)
      setRateState(next)
    },
    toggleCaptions: () => {
      if (player.current) showCaptions(player.current, !captions)
      setCaptionsState(!captions)
    },
  }
}
