import { describe, expect, it } from "vitest"

import { parseYouTubeUrl } from "../../src/utils/youtubeUrl.js"

describe("parseYouTubeUrl", () => {
  it.each([
    ["https://www.youtube.com/watch?v=aircAruvnKk", { type: "video", id: "aircAruvnKk" }],
    ["https://youtube.com/watch?v=aircAruvnKk&t=42s", { type: "video", id: "aircAruvnKk" }],
    ["https://m.youtube.com/watch?v=aircAruvnKk", { type: "video", id: "aircAruvnKk" }],
    ["https://youtu.be/aircAruvnKk?si=abc", { type: "video", id: "aircAruvnKk" }],
    ["https://www.youtube.com/shorts/aircAruvnKk", { type: "video", id: "aircAruvnKk" }],
    ["https://www.youtube.com/live/aircAruvnKk", { type: "video", id: "aircAruvnKk" }],
    ["https://www.youtube.com/embed/aircAruvnKk", { type: "video", id: "aircAruvnKk" }],
    ["  https://www.youtube.com/watch?v=aircAruvnKk  ", { type: "video", id: "aircAruvnKk" }],
    [
      "https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi",
      { type: "playlist", id: "PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi" },
    ],
    [
      "https://www.youtube.com/watch?v=aircAruvnKk&list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi&index=1",
      { type: "playlist", id: "PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi" },
    ],
    // Auto-generated mix: keep the video
    ["https://www.youtube.com/watch?v=aircAruvnKk&list=RDaircAruvnKk", { type: "video", id: "aircAruvnKk" }],
  ])("%s", (url, expected) => {
    expect(parseYouTubeUrl(url)).toEqual(expected)
  })

  it.each([
    "not a url",
    "https://vimeo.com/123456",
    "https://evil.com/watch?v=aircAruvnKk",
    "https://youtube.com.evil.com/watch?v=aircAruvnKk",
    "http://169.254.169.254/latest/meta-data",
    "ftp://youtube.com/watch?v=aircAruvnKk",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/playlist",
    "https://www.youtube.com/@3blue1brown",
    "javascript:alert(1)",
  ])("rejects %s", (url) => {
    expect(parseYouTubeUrl(url)).toBeNull()
  })
})
