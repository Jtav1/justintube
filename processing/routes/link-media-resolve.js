import { Router } from "express";
import { DownloadValidationError, parseYtDlpOptions } from "../lib/download.js";
import { buildMediaCatalog } from "../lib/media-catalog.js";
import { logger } from "../lib/logger.js";

/**
 * Creates the unauthenticated link-resolution router (`POST /` when mounted
 * at `/linkMediaResolve`). Lets a caller discover every downloadable
 * media file at a URL — media type, thumbnail, resolutions, and a numeric
 * `identifier` to pass to `/fileDownload` — without downloading anything.
 *
 * @returns {import('express').Router} Router handling link-resolution requests.
 */
export function createLinkMediaResolveRouter() {
  const router = Router();

  /**
   * Probes a URL via yt-dlp (no download) and returns its available media
   * grouped by type, each format assigned a flat numeric `identifier`.
   *
   * @param {import('express').Request} req Incoming request with
   *   `{ url, cookies?, rateLimit?, retries? }`.
   * @param {import('express').Response} res Express response.
   * @returns {Promise<void>} Sends JSON `{ status, media }` or an error payload.
   */
  router.post("/", async (req, res) => {
    logger.info(`[linkMediaResolve] request received: ${req.body?.url}`);
    try {
      const options = parseYtDlpOptions(req.body);
      const { media } = await buildMediaCatalog(req.body?.url, options);
      logger.info(
        `[linkMediaResolve] request succeeded: ${req.body?.url} (${media.length} group(s))`,
      );
      res.status(200).json({ status: "ok", media });
    } catch (err) {
      if (err instanceof DownloadValidationError) {
        logger.warn(`[linkMediaResolve] request rejected: ${err.message}`);
        res.status(400).json({ status: "error", message: err.message });
        return;
      }

      const message = err instanceof Error ? err.message : "request failed";
      logger.error({ message }, "[linkMediaResolve] request failed");
      res.status(500).json({ status: "error", message });
    }
  });

  return router;
}
