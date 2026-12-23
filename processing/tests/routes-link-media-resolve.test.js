import { jest } from "@jest/globals";
import express from "express";
import request from "supertest";

const mockBuildMediaCatalog = jest.fn();

// Must run before any import of routes/link-media-resolve.js (which imports
// lib/media-catalog.js and lib/download.js statically) - mock registration
// has to precede the dynamic import below under native ESM.
jest.unstable_mockModule("../lib/media-catalog.js", () => ({
  buildMediaCatalog: mockBuildMediaCatalog,
}));
jest.unstable_mockModule("../lib/download.js", () => ({
  DownloadValidationError: class DownloadValidationError extends Error {},
  parseYtDlpOptions: (body) => ({
    cookies: body?.cookies,
    rateLimit: body?.rateLimit,
    retries: body?.retries,
  }),
}));

const { createLinkMediaResolveRouter } = await import("../routes/link-media-resolve.js");
const { DownloadValidationError } = await import("../lib/download.js");

/**
 * Builds a minimal Express app mounting the link-media-resolve router for
 * route contract tests.
 *
 * @returns {import('express').Express} App mounted at `/linkMediaResolve`.
 */
function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/linkMediaResolve", createLinkMediaResolveRouter());
  return app;
}

describe("POST /linkMediaResolve", () => {
  afterEach(() => {
    mockBuildMediaCatalog.mockReset();
  });

  test("returns the media catalog on success", async () => {
    const media = [
      {
        mediaType: "video",
        thumbnailUrl: "https://example.com/thumb.jpg",
        files: [{ identifier: 0, resolution: "1920x1080", ext: "mp4", fps: 30, filesizeBytes: 123 }],
      },
    ];
    mockBuildMediaCatalog.mockResolvedValue({ media, lookup: new Map() });

    const res = await request(createTestApp())
      .post("/linkMediaResolve")
      .send({ url: "https://example.com/watch?v=abc" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", media });
  });

  test("is reachable with no Authorization header", async () => {
    mockBuildMediaCatalog.mockResolvedValue({ media: [], lookup: new Map() });

    const res = await request(createTestApp())
      .post("/linkMediaResolve")
      .send({ url: "https://example.com/watch?v=abc" });

    expect(res.status).not.toBe(401);
  });

  test("returns 400 on a validation error", async () => {
    mockBuildMediaCatalog.mockRejectedValue(new DownloadValidationError("url is required"));

    const res = await request(createTestApp()).post("/linkMediaResolve").send({});

    expect(res.status).toBe(400);
    expect(res.body.status).toBe("error");
  });

  test("returns 500 on a generic probe failure", async () => {
    mockBuildMediaCatalog.mockRejectedValue(new Error("yt-dlp failed"));

    const res = await request(createTestApp())
      .post("/linkMediaResolve")
      .send({ url: "https://example.com/watch?v=abc" });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ status: "error", message: "yt-dlp failed" });
  });
});
