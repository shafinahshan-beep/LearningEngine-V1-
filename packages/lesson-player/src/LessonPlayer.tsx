import { useEffect, useRef, useState, type ReactNode } from "react"

import { clipLength, clock, type Clip } from "./clip"
import { useClipPlayer } from "./useClipPlayer"

export type LessonPlayerProps = Clip & {
  title: string
  /** Start playing at once, for a learner who came from the end of the previous lesson. */
  startNow?: boolean
  /** Offered when the lesson ends. */
  next?: { label: string; title?: string; onSelect: () => void }
}

const RATES = [0.75, 1, 1.25, 1.5, 2]
const barButton = "grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-white hover:bg-white/15"
const cardButton = "cursor-pointer rounded-lg px-5 py-2.5 font-bold"

/**
 * One lesson as its own video: its own title and length, a timeline from 0:00 to its end, and a stop
 * there. It streams from YouTube, but the rest of the full video can't be reached from its controls.
 * Give it a `key` per lesson.
 */
export function LessonPlayer({ videoId, startSeconds, endSeconds, title, startNow = false, next }: LessonPlayerProps) {
  const clip = { videoId, startSeconds, endSeconds }
  const length = clipLength(clip)
  const player = useClipPlayer(clip, title, startNow)
  const { phase, time, volume } = player
  const frame = useRef<HTMLDivElement>(null)
  const full = useFullscreen(frame)
  const waiting = phase === "cover" || phase === "failed"

  return (
    <div ref={frame} role="group" aria-label={`Video: ${title}`} className={`flex flex-col bg-black text-white ${full.on ? "h-full w-full" : ""}`} style={{ colorScheme: "dark" }}>
      <div className={`relative ${full.on ? "min-h-0 flex-1" : "aspect-video"}`}>
        {/* Hidden rather than covered while a card shows: YouTube doesn't allow anything on top of its player. */}
        <div ref={player.host} className={`absolute inset-0 ${phase === "over" || waiting ? "invisible" : ""}`} />

        {phase === "cover" && (
          <button type="button" onClick={player.toggle} className="group absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-4 p-6 text-center">
            <span className="grid size-16 place-items-center rounded-full bg-white text-black transition-transform group-hover:scale-105">
              <Icon path={PLAY} className="size-8" />
            </span>
            <span className="line-clamp-3 max-w-xl text-xl font-bold text-balance sm:text-2xl">{title}</span>
            <span className="tabular-nums text-white/75">{clock(length)}</span>
          </button>
        )}

        {phase === "over" && (
          <Card intro={next?.title && "Up next"} heading={next?.title ?? "That's the end of this lesson"}>
            {next && <button type="button" autoFocus onClick={next.onSelect} className={`${cardButton} bg-white text-black hover:bg-white/85`}>{next.label}</button>}
            <button type="button" onClick={player.replay} className={`${cardButton} ring-1 ring-white/40 hover:bg-white/15`}>Watch again</button>
          </Card>
        )}

        {phase === "failed" && (
          <Card heading="This video can't be played here" text="Check your connection and try again. If it still doesn't play, its owner may have removed it or blocked it on other sites.">
            <button type="button" onClick={player.toggle} className={`${cardButton} bg-white text-black hover:bg-white/85`}>Try again</button>
          </Card>
        )}
      </div>

      {/* The controls that fit depend on the player's own width: it is narrow in the dashboard even on a wide screen. */}
      <div className="@container">
        <div className="flex items-center gap-1 px-2 py-1.5 @lg:gap-2 @lg:px-3">
          <button type="button" onClick={player.toggle} aria-label={phase === "playing" ? "Pause" : phase === "over" ? "Watch again" : "Play"} className={barButton}>
            <Icon path={phase === "playing" ? PAUSE : phase === "over" ? REPLAY : PLAY} />
          </button>
          <span className="shrink-0 text-sm tabular-nums">{clock(time)}</span>
          <input
            type="range"
            min={0}
            max={length}
            step={1}
            value={Math.floor(time)}
            disabled={waiting || phase === "loading"}
            onChange={(e) => player.seek(Number(e.target.value))}
            aria-label="Position in this lesson"
            aria-valuetext={`${clock(time)} of ${clock(length)}`}
            className="h-8 min-w-0 flex-1 cursor-pointer accent-white disabled:cursor-default"
          />
          <span className="shrink-0 text-sm text-white/75 tabular-nums">{clock(length)}</span>
          <button type="button" onClick={player.toggleMuted} aria-label="Mute" aria-pressed={volume.muted} className={barButton}>
            <Icon path={volume.muted ? MUTED : SOUND} />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={volume.muted ? 0 : volume.level}
            onChange={(e) => player.setVolume(Number(e.target.value))}
            aria-label="Volume"
            className="hidden h-8 w-20 cursor-pointer accent-white @2xl:block"
          />
          <select value={player.rate} onChange={(e) => player.setRate(Number(e.target.value))} aria-label="Speed" className="hidden h-10 w-16 cursor-pointer rounded-lg bg-black px-1 text-sm font-bold hover:bg-white/15 @md:block">
            {RATES.map((r) => <option key={r} value={r} className="bg-black">{r}×</option>)}
          </select>
          <button type="button" onClick={player.toggleCaptions} aria-label="Captions" aria-pressed={player.captions} className={`${barButton} text-sm font-bold ${player.captions ? "underline decoration-2 underline-offset-4" : "text-white/75"}`}>
            CC
          </button>
          {full.available && (
            <button type="button" onClick={full.toggle} aria-label={full.on ? "Leave full screen" : "Full screen"} className={barButton}>
              <Icon path={full.on ? SHRINK : EXPAND} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function Card({ intro, heading, text, children }: { intro?: string; heading: string; text?: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-y-auto p-6 text-center">
      {intro && <p className="text-white/75">{intro}</p>}
      <p className="max-w-xl text-lg font-bold text-balance sm:text-xl">{heading}</p>
      {text && <p className="max-w-md text-balance text-white/75">{text}</p>}
      <div className="mt-3 flex flex-wrap justify-center gap-3">{children}</div>
    </div>
  )
}

/** Full screen for the video together with this player's own controls. iPhones don't offer it for anything but a bare video. */
function useFullscreen(frame: { current: HTMLElement | null }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const update = () => setOn(Boolean(frame.current) && document.fullscreenElement === frame.current)
    document.addEventListener("fullscreenchange", update)
    return () => document.removeEventListener("fullscreenchange", update)
  }, [frame])
  return {
    on,
    available: Boolean(document.fullscreenEnabled),
    toggle: () => void (on ? document.exitFullscreen() : frame.current?.requestFullscreen())?.catch(() => {}),
  }
}

const PLAY = "M8 5v14l11-7z"
const PAUSE = "M6 5h4v14H6zM14 5h4v14h-4z"
const REPLAY = "M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"
const SOUND = "M3 9v6h4l5 5V4L7 9zM16.5 12A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"
const MUTED = "M3 9v6h4l5 5V4L7 9zM21 9.4 19.6 8 17 10.6 14.4 8 13 9.4l2.6 2.6-2.6 2.6 1.4 1.4 2.6-2.6 2.6 2.6 1.4-1.4-2.6-2.6z"
const EXPAND = "M5 5h6v2H7v4H5zM13 5h6v6h-2V7h-4zM5 13h2v4h4v2H5zM17 13h2v6h-6v-2h4z"
const SHRINK = "M9 5h2v6H5V9h4zM13 5h2v4h4v2h-6zM5 13h6v6H9v-4H5zM13 13h6v2h-4v4h-2z"

function Icon({ path, className = "size-6" }: { path: string; className?: string }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}><path d={path} /></svg>
}
