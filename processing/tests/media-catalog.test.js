import { jest } from "@jest/globals";

const mockProbeUrl = jest.fn();

// Must run before any import of lib/media-catalog.js (which imports
// lib/download.js statically) - mock registration has to precede the
// dynamic import below under native ESM.
jest.unstable_mockModule("../lib/download.js", () => ({
  probeUrl: mockProbeUrl,
}));

const { buildMediaCatalog } = await import("../lib/media-catalog.js");

describe("buildMediaCatalog", () => {
  afterEach(() => {
    mockProbeUrl.mockReset();
  });

  test("groups formats into video and audio, assigning flat 0-up identifiers", async () => {
    mockProbeUrl.mockResolvedValue({
      thumbnail: "https://example.com/thumb.jpg",
      formats: [
        {
          formatId: "137",
          ext: "mp4",
          width: 1920,
          height: 1080,
          vcodec: "avc1",
          acodec: null,
          fps: 30,
          filesizeBytes: 123456,
        },
        {
          formatId: "140",
          ext: "m4a",
          width: null,
          height: null,
          vcodec: null,
          acodec: "mp4a",
          fps: null,
          filesizeBytes: 54321,
        },
        {
          formatId: "18",
          ext: "mp4",
          width: 640,
          height: 360,
          vcodec: "avc1",
          acodec: "mp4a",
          fps: 30,
          filesizeBytes: 65000,
        },
      ],
    });

    const { media, lookup } = await buildMediaCatalog("https://example.com/watch?v=abc");

    expect(media).toEqual([
      {
        mediaType: "video",
        thumbnailUrl: "https://example.com/thumb.jpg",
        files: [
          { identifier: 0, resolution: "1920x1080", ext: "mp4", fps: 30, filesizeBytes: 123456 },
          { identifier: 1, resolution: "640x360", ext: "mp4", fps: 30, filesizeBytes: 65000 },
        ],
      },
      {
        mediaType: "audio",
        thumbnailUrl: "https://example.com/thumb.jpg",
        files: [
          { identifier: 2, resolution: null, ext: "m4a", fps: null, filesizeBytes: 54321 },
        ],
      },
    ]);

    expect(lookup.get(0)).toEqual({ formatId: "137", ext: "mp4" });
    expect(lookup.get(1)).toEqual({ formatId: "18", ext: "mp4" });
    expect(lookup.get(2)).toEqual({ formatId: "140", ext: "m4a" });
  });

  test("omits an empty group entirely", async () => {
    mockProbeUrl.mockResolvedValue({
      thumbnail: null,
      formats: [
        {
          formatId: "140",
          ext: "m4a",
          width: null,
          height: null,
          vcodec: null,
          acodec: "mp4a",
          fps: null,
          filesizeBytes: 54321,
        },
      ],
    });

    const { media } = await buildMediaCatalog("https://example.com/audio");

    expect(media).toHaveLength(1);
    expect(media[0].mediaType).toBe("audio");
  });

  test("returns an empty media array when there are no usable formats", async () => {
    mockProbeUrl.mockResolvedValue({ thumbnail: null, formats: [] });

    const { media, lookup } = await buildMediaCatalog("https://example.com/nothing");

    expect(media).toEqual([]);
    expect(lookup.size).toBe(0);
  });
});
