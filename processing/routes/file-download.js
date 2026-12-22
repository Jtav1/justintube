import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { Router } from "express";
import {
  DownloadValidationError,
  downloadFormatToTempDir,
  parseYtDlpOptions,
} from "../lib/download.js";
import { buildMediaCatalog } from "../lib/media-catalog.js";
import { mimeTypeForExtension } from "../lib/media-mime.js";
import { logger } from "../lib/logger.js";

/**
 * Validates the required `identifier` field — a non-negative integer
 * referring to one entry of a `/linkMediaResolve` response.
 *
 * @param {unknown} value Raw value from the request body.
 * @returns {number} Validated identifier.
 * @throws {DownloadValidationError} When missing or not a non-negative integer.
 */
function validateIdentifier(value) {
  if (!Number.isInteger(value) || value < 0) {
    throw new DownloadValidationError("identifier is required and must be a non-negative integer");
  }
  return value;
}

/**
 * Creates the unauthenticated file-download router (`POST /` when mounted at
 * `/fileDownload`). Re-resolves `identifier` against a fresh probe of `url`
 * (same grouping/ordering as `/linkMediaResolve` — see {@link
 * module:../lib/media-catalog.buildMediaCatalog}), downloads just that
 * format into a temp directory, and streams it back as the response body,
 * deleting the temp directory once the response is done.
 *
 * @returns {import('express').Router} Router handling file-download requests.
 */
export function createFileDownloadRouter() {
  const router = Router();

  router.post("/", async (req, res) => {
    const { url, identifier } = req.body || {};
    logger.info(`[fileDownload] request received: ${url} (identifier=${identifier})`);

    let cleanup;
    try {
      const validatedIdentifier = validateIdentifier(identifier);
      const options = parseYtDlpOptions(req.body);

      const { lookup } = await buildMediaCatalog(url, options);
      const entry = lookup.get(validatedIdentifier);
      if (!entry) {
        logger.warn(`[fileDownload] identifier not found: ${validatedIdentifier}`);
        res.status(404).json({ status: "error", message: "identifier not found" });
        return;
      }

      const result = await downloadFormatToTempDir(url, entry.formatId, options);
      cleanup = result.cleanup;

      const { size } = await stat(result.absolutePath);
      const contentType = mimeTypeForExtension(extname(result.filename)) || "application/octet-stream";
      res.setHeader("Content-Type", contentType);
      res.setHeader("Content-Length", String(size));
      res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);

      let cleanedUp = false;
      const cleanupOnce = async () => {
        if (cleanedUp) {
          return;
        }
        cleanedUp = true;
        try {
          await cleanup();
        } catch (err) {
          logger.error({ err }, "[fileDownload] temp cleanup failed");
        }
      };

      const stream = createReadStream(result.absolutePath);
      stream.on("error", (err) => {
        logger.error({ err }, "[fileDownload] stream failed");
        void cleanupOnce();
        if (!res.headersSent) {
          res.status(500).json({ status: "error", message: "failed to stream file" });
        } else {
          res.destroy(err);
        }
      });
      res.on("close", () => {
        void cleanupOnce();
      });

      logger.info(
        `[fileDownload] request succeeded: ${url} (identifier=${validatedIdentifier}, filename=${result.filename})`,
      );
      stream.pipe(res);
    } catch (err) {
      if (cleanup) {
        try {
          await cleanup();
        } catch (cleanupErr) {
          logger.error({ err: cleanupErr }, "[fileDownload] temp cleanup failed");
        }
      }

      if (err instanceof DownloadValidationError) {
        logger.warn(`[fileDownload] request rejected: ${err.message}`);
        res.status(400).json({ status: "error", message: err.message });
        return;
      }

      const message = err instanceof Error ? err.message : "request failed";
      logger.error({ message }, "[fileDownload] request failed");
      res.status(500).json({ status: "error", message });
    }
  });

  return router;
}
