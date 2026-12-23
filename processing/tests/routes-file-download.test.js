import { jest } from "@jest/globals";
import express from "express";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";

const mockBuildMediaCatalog = jest.fn();
const mockDownloadFormatToTempDir = jest.fn();

// Must run before any import of routes/file-download.js (which imports
// lib/media-catalog.js and lib/download.js statically) - mock registration
// has to precede the dynamic import below under native ESM.
jest.unstable_mockModule("../lib/media-catalog.js", () => ({
  buildMediaCatalog: mockBuildMediaCatalog,
}));
jest.unstable_mockModule("../lib/download.js", () => ({
  DownloadValidationError: class DownloadValidationError extends Error {},
  downloadFormatToTempDir: mockDownloadFormatToTempDir,
  parseYtDlpOptions: (body) => ({
    cookies: body?.cookies,
    rateLimit: body?.rateLimit,
    retries: body?.retries,
  }),
}));

const { createFileDownloadRouter } = await import("../routes/file-download.js");
const { DownloadValidationError } = await import("../lib/download.js");

/**
 * Builds a minimal Express app mounting the file-download router for route
 * contract tests.
 *
 * @returns {import('express').Express} App mounted at `/fileDownload`.
 */
function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/fileDownload", createFileDownloadRouter());
  return app;
}

describe("POST /fileDownload", () => {
  let tempDir;

  afterEach(async () => {
    mockBuildMediaCatalog.mockReset();
    mockDownloadFormatToTempDir.mockReset();
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = undefined;
    }
  });

  test("streams the downloaded file and cleans up afterward", async () => {
    tempDir = await mkdtemp(join(tmpdir(), "jt-test-filedownload-"));
    const absolutePath = join(tempDir, "video.mp4");
    await writeFile(absolutePath, "fake video bytes");

    mockBuildMediaCatalog.mockResolvedValue({
      media: [],
      lookup: new Map([[0, { formatId: "137", ext: "mp4" }]]),
    });

    const cleanup = jest.fn().mockResolvedValue(undefined);
    mockDownloadFormatToTempDir.mockResolvedValue({
      absolutePath,
      filename: "video.mp4",
      cleanup,
    });

    const res = await request(createTestApp())
      .post("/fileDownload")
      .send({ url: "https://example.com/watch?v=abc", identifier: 0 });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("video/mp4");
    expect(res.headers["content-disposition"]).toContain('filename="video.mp4"');
    expect(Buffer.isBuffer(res.body) ? res.body.toString() : res.text).toBe("fake video bytes");
    expect(mockDownloadFormatToTempDir).toHaveBeenCalledWith(
      "https://example.com/watch?v=abc",
      "137",
      expect.any(Object),
    );
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  test("returns 404 when the identifier isn't in a fresh probe", async () => {
    mockBuildMediaCatalog.mockResolvedValue({ media: [], lookup: new Map() });

    const res = await request(createTestApp())
      .post("/fileDownload")
      .send({ url: "https://example.com/watch?v=abc", identifier: 0 });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ status: "error", message: "identifier not found" });
    expect(mockDownloadFormatToTempDir).not.toHaveBeenCalled();
  });

  test("returns 400 when identifier is missing or not a non-negative integer", async () => {
    const res = await request(createTestApp())
      .post("/fileDownload")
      .send({ url: "https://example.com/watch?v=abc" });

    expect(res.status).toBe(400);
    expect(res.body.status).toBe("error");
    expect(mockBuildMediaCatalog).not.toHaveBeenCalled();
  });

  test("returns 400 on a validation error from the catalog lookup", async () => {
    mockBuildMediaCatalog.mockRejectedValue(new DownloadValidationError("url is required"));

    const res = await request(createTestApp())
      .post("/fileDownload")
      .send({ identifier: 0 });

    expect(res.status).toBe(400);
    expect(res.body.status).toBe("error");
  });

  test("returns 500 on a generic download failure", async () => {
    mockBuildMediaCatalog.mockResolvedValue({
      media: [],
      lookup: new Map([[0, { formatId: "137", ext: "mp4" }]]),
    });
    mockDownloadFormatToTempDir.mockRejectedValue(new Error("yt-dlp failed"));

    const res = await request(createTestApp())
      .post("/fileDownload")
      .send({ url: "https://example.com/watch?v=abc", identifier: 0 });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ status: "error", message: "yt-dlp failed" });
  });

  test("is reachable with no Authorization header", async () => {
    mockBuildMediaCatalog.mockResolvedValue({ media: [], lookup: new Map() });

    const res = await request(createTestApp())
      .post("/fileDownload")
      .send({ url: "https://example.com/watch?v=abc", identifier: 0 });

    expect(res.status).not.toBe(401);
  });
});
