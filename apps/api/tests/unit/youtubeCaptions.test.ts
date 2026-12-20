import { describe, expect, it } from "vitest"

import { json3ToChunks, pickTrack } from "../../src/providers/transcript/youtubeCaptions.js"

const t = (language_code: string, kind?: string) => ({ base_url: `https://x/${language_code}${kind ?? ""}`, language_code, kind })

describe("pickTrack", () => {
  it("prefers creator captions in the spoken language over auto-generated ones", () => {
    const tracks = [t("de"), t("en"), t("en", "asr")]
    expect(pickTrack(tracks)).toEqual(t("en"))
  })

  it("falls back to auto-generated captions when no creator captions match", () => {
    expect(pickTrack([t("de"), t("hi", "asr")])).toEqual(t("hi", "asr"))
  })

  it("honours a preferred language", () => {
    expect(pickTrack([t("en"), t("es"), t("en", "asr")], "es")).toEqual(t("es"))
    expect(pickTrack([t("en-US"), t("en", "asr")], "en")).toEqual(t("en-US"))
  })

  it("uses YouTube's default track when there is no auto-generated one (regression: picked Arabic)", () => {
    const tracks = [t("ar"), t("zh"), t("en"), t("fr")]
    expect(pickTrack(tracks, undefined, 2)).toEqual(t("en"))
  })

  it("lets the preferred language beat YouTube's default", () => {
    expect(pickTrack([t("ar"), t("en"), t("fr")], "fr", 1)).toEqual(t("fr"))
  })

  it("uses the first creator track when there is nothing else", () => {
    expect(pickTrack([t("fr"), t("de")])).toEqual(t("fr"))
    expect(pickTrack([])).toBeUndefined()
  })
})

describe("json3ToChunks", () => {
  it("joins segments and drops empty events", () => {
    expect(
      json3ToChunks({
        events: [
          { tStartMs: 0 },
          { tStartMs: 1000, segs: [{ utf8: "hello" }, { utf8: " world" }] },
          { tStartMs: 2000, segs: [{ utf8: "\n" }] },
          { tStartMs: 3000, segs: [{ utf8: "next" }] },
        ],
      })
    ).toEqual([
      { offsetMs: 1000, text: "hello world" },
      { offsetMs: 3000, text: "next" },
    ])
  })
})
