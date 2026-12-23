/**
 * Fixed extension -> MIME type map for the containers yt-dlp can plausibly
 * produce. `processing` has no MIME-detection dependency of its own and
 * doesn't import from `webapi` (see `webapi/lib/media-meta.js`'s
 * `mimeTypeForContainer` for the sibling copy used there).
 *
 * @type {Record<string, string>}
 */
const MIME_BY_EXTENSION = {
  mp4: "video/mp4",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  wmv: "video/x-ms-wmv",
  flv: "video/x-flv",
  mpg: "video/mpeg",
  mpeg: "video/mpeg",
  m4v: "video/x-m4v",
  "3gp": "video/3gpp",
  ts: "video/mp2t",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/opus",
  wma: "audio/x-ms-wma",
  aiff: "audio/aiff",
  aif: "audio/aiff",
  amr: "audio/amr",
};

/**
 * Infers a MIME type from a file extension (with or without a leading dot).
 *
 * @param {string} extension File extension, e.g. "mp4" or ".mp4".
 * @returns {string|null} MIME type, or null when unrecognized.
 */
export function mimeTypeForExtension(extension) {
  const key = String(extension || "")
    .trim()
    .toLowerCase()
    .replace(/^\./, "");
  return MIME_BY_EXTENSION[key] || null;
}
