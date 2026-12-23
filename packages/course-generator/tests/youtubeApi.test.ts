import { afterEach, describe, expect, it, vi } from "vitest"

import { fetchSource, fetchVideos, SourceError } from "../src/youtube/youtubeApi.js"

const KEY = "test-youtube-key"

type Handler = (url: URL) => { status?: number; body: unknown }

function mockYouTube(handler: Handler) {
  const calls: URL[] = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL) => {
      const url = new URL(input)
      calls.push(url)
      const { status = 200, body } = handler(url)
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
    })
  )
  return calls
}

const video = (id: string, duration = "PT10M", extra: Record<string, unknown> = {}) => ({
  id,
  snippet: {
    title: `Video ${id}`,
    description: "0:00 Intro\n2:00 Middle\n5:00 End",
    channelTitle: "Chan",
    thumbnails: { high: { url: `https://i.ytimg.com/${id}.jpg` } },
    liveBroadcastContent: "none",
    ...extra,
  },
  contentDetails: { duration },
})

afterEach(() => vi.unstubAllGlobals())

describe("fetchVideos", () => {
  it("batches 50 ids per call, keeps order, parses duration and chapters", async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `vid${String(i).padStart(8, "0")}`)
    const calls = mockYouTube((url) => ({
      body: { items: url.searchParams.get("id")!.split(",").reverse().map((id) => video(id)) },
    }))

    const result = await fetchVideos(ids, KEY)

    expect(calls).toHaveLength(3)
    expect(calls[0]!.searchParams.get("key")).toBe("test-youtube-key")
    expect(result.map((v) => v.youtubeId)).toEqual(ids)
    expect(result[0]).toMatchObject({ durationSeconds: 600, chapters: [{ title: "Intro", startSeconds: 0 }, {}, {}] })
  })

  it("leaves out live streams, premieres and missing videos", async () => {
    mockYouTube(() => ({
      body: {
        items: [
          video("aaaaaaaaaaa"),
          video("bbbbbbbbbbb", "P0D", { liveBroadcastContent: "live" }),
          video("ccccccccccc", "P0D", { liveBroadcastContent: "upcoming" }),
        ],
      },
    }))
    const result = await fetchVideos(["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"], KEY)
    expect(result.map((v) => v.youtubeId)).toEqual(["aaaaaaaaaaa"])
  })
})

describe("fetchSource", () => {
  it("pages through a playlist in order and counts skipped entries", async () => {
    const calls = mockYouTube((url) => {
      if (url.pathname.endsWith("/playlists"))
        return { body: { items: [{ snippet: { title: "Express course", description: "d", channelTitle: "Chan" } }] } }
      if (url.pathname.endsWith("/playlistItems")) {
        const page2 = url.searchParams.get("pageToken") === "p2"
        const ids = page2 ? ["vid00000003", "vid00000004"] : ["vid00000001", "vid00000002"]
        return { body: { items: ids.map((videoId) => ({ contentDetails: { videoId } })), nextPageToken: page2 ? undefined : "p2" } }
      }
      // vid00000004 is private: the API leaves it out
      return { body: { items: ["vid00000001", "vid00000002", "vid00000003"].map((id) => video(id)) } }
    })

    const source = await fetchSource({ type: "playlist", id: "PLtest12345" }, KEY)

    expect(source).toMatchObject({ type: "playlist", title: "Express course", totalSeconds: 1800, skipped: 1 })
    expect(source.videos.map((v) => v.youtubeId)).toEqual(["vid00000001", "vid00000002", "vid00000003"])
    expect(source.thumbnailUrl).toBe("https://i.ytimg.com/vid00000001.jpg")
    expect(calls.filter((c) => c.pathname.endsWith("/playlistItems"))).toHaveLength(2)
  })

  it.each([
    ["a signed playlist image, which would expire", "https://i9.ytimg.com/s_p/PL/maxres.jpg?sqp=abc&rs=def", "https://i.ytimg.com/vid00000001.jpg"],
    ["a permanent playlist image", "https://i.ytimg.com/vi/other/hq.jpg", "https://i.ytimg.com/vi/other/hq.jpg"],
  ])("picks the right course image for %s", async (_name, image, expected) => {
    mockYouTube((url) => {
      if (url.pathname.endsWith("/playlists")) return { body: { items: [{ snippet: { title: "t", description: "", channelTitle: "", thumbnails: { high: { url: image } } } }] } }
      if (url.pathname.endsWith("/playlistItems")) return { body: { items: [{ contentDetails: { videoId: "vid00000001" } }] } }
      return { body: { items: [video("vid00000001")] } }
    })
    expect((await fetchSource({ type: "playlist", id: "PLtest12345" }, KEY)).thumbnailUrl).toBe(expected)
  })

  it("rejects sources over 20 hours", async () => {
    mockYouTube(() => ({ body: { items: [video("aaaaaaaaaaa", "PT21H")] } }))
    await expect(fetchSource({ type: "video", id: "aaaaaaaaaaa" }, KEY)).rejects.toMatchObject({ code: "TOO_LARGE" })
  })

  it("rejects a missing video", async () => {
    mockYouTube(() => ({ body: { items: [] } }))
    await expect(fetchSource({ type: "video", id: "aaaaaaaaaaa" }, KEY)).rejects.toMatchObject({ code: "NOT_FOUND" })
  })

  it("maps quota errors to a clear message", async () => {
    mockYouTube(() => ({ status: 403, body: { error: { errors: [{ reason: "quotaExceeded" }] } } }))
    const err = await fetchSource({ type: "video", id: "aaaaaaaaaaa" }, KEY).catch((e) => e)
    expect(err).toBeInstanceOf(SourceError)
    expect(err.code).toBe("QUOTA_EXCEEDED")
  })
})
