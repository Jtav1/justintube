import { probeUrl } from "./download.js";

/**
 * Builds the `files` list for one media-type group, assigning each format a
 * flat, 0-up `identifier` and recording its yt-dlp format id in `lookup` for
 * the caller to resolve later.
 *
 * @param {Array<Record<string, unknown>>} formats Mapped format entries (see
 *   `mapProbeFormat` in `download.js`).
 * @param {{ next: number }} counter Shared, mutated identifier counter so
 *   identifiers stay unique and in a fixed order across both groups.
 * @param {Map<number, { formatId: string, ext: string|null }>} lookup Shared
 *   identifier -> format lookup, mutated in place.
 * @returns {Array<{ identifier: number, resolution: string|null, ext: string|null, fps: number|null, filesizeBytes: number|null }>}
 *   Public-facing file entries for this group.
 */
function buildFiles(formats, counter, lookup) {
  return formats.map((format) => {
    const identifier = counter.next++;
    lookup.set(identifier, { formatId: format.formatId, ext: format.ext });
    return {
      identifier,
      resolution:
        format.width != null && format.height != null
          ? `${format.width}x${format.height}`
          : null,
      ext: format.ext,
      fps: format.fps,
      filesizeBytes: format.filesizeBytes,
    };
  });
}

/**
 * Probes a URL (no download) and groups its available formats into a
 * `/linkMediaResolve`-shaped `media` array plus an `identifier -> formatId`
 * lookup for `/fileDownload` to resolve a caller's chosen identifier against
 * a fresh probe. Both routes call this same function so the grouping/ordering
 * logic (and therefore what a given identifier means) can't drift between
 * "resolve" and "download" calls.
 *
 * Identifiers are assigned as a single flat 0-up counter across the whole
 * response, video group first then audio group, each preserving yt-dlp's own
 * `formats` order — so the same probe result always produces the same
 * identifier for the same format. A source's available formats can still
 * change between two separate calls (e.g. live content, or the site changing
 * its encoding ladder) — that's an inherent tradeoff of re-resolving by index
 * rather than storing a persisted id, acceptable for this unauthenticated,
 * no-session tool.
 *
 * @param {string} url Absolute http(s) URL to probe.
 * @param {object} [options] Optional yt-dlp options (see {@link
 *   module:./download.parseYtDlpOptions}).
 * @returns {Promise<{
 *   media: Array<{ mediaType: "video"|"audio", thumbnailUrl: string|null, files: object[] }>,
 *   lookup: Map<number, { formatId: string, ext: string|null }>
 * }>} The public media catalog and the internal identifier lookup.
 * @throws {import('./download.js').DownloadValidationError} When `url` is invalid.
 * @throws {Error} When yt-dlp fails or returns unparseable output.
 */
export async function buildMediaCatalog(url, options = {}) {
  const info = await probeUrl(url, options);
  const formats = Array.isArray(info.formats) ? info.formats : [];

  const videoFormats = formats.filter((format) => format.vcodec !== null);
  const audioFormats = formats.filter(
    (format) => format.vcodec === null && format.acodec !== null,
  );

  const counter = { next: 0 };
  const lookup = new Map();
  const media = [];

  const videoFiles = buildFiles(videoFormats, counter, lookup);
  if (videoFiles.length > 0) {
    media.push({ mediaType: "video", thumbnailUrl: info.thumbnail, files: videoFiles });
  }

  const audioFiles = buildFiles(audioFormats, counter, lookup);
  if (audioFiles.length > 0) {
    media.push({ mediaType: "audio", thumbnailUrl: info.thumbnail, files: audioFiles });
  }

  return { media, lookup };
}
