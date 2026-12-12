import type { FileKind, FileType } from "../../types/document";

// The types the module knows, by canonical extension. Images and PDFs are recognised by their
// first bytes as well (a photo saved as `.pdf` is still a photo); the rest by extension.
const TYPES: readonly FileType[] = [
  { extension: "jpg", mime: "image/jpeg", kind: "image" },
  { extension: "png", mime: "image/png", kind: "image" },
  { extension: "gif", mime: "image/gif", kind: "image" },
  { extension: "webp", mime: "image/webp", kind: "image" },
  { extension: "bmp", mime: "image/bmp", kind: "image" },
  { extension: "tif", mime: "image/tiff", kind: "image" },
  { extension: "heic", mime: "image/heic", kind: "image" },
  { extension: "pdf", mime: "application/pdf", kind: "pdf" },
  { extension: "doc", mime: "application/msword", kind: "document" },
  {
    extension: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    kind: "document",
  },
  {
    extension: "odt",
    mime: "application/vnd.oasis.opendocument.text",
    kind: "document",
  },
  { extension: "rtf", mime: "application/rtf", kind: "document" },
  { extension: "xls", mime: "application/vnd.ms-excel", kind: "spreadsheet" },
  {
    extension: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    kind: "spreadsheet",
  },
  {
    extension: "ods",
    mime: "application/vnd.oasis.opendocument.spreadsheet",
    kind: "spreadsheet",
  },
  {
    extension: "ppt",
    mime: "application/vnd.ms-powerpoint",
    kind: "presentation",
  },
  {
    extension: "pptx",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kind: "presentation",
  },
  {
    extension: "odp",
    mime: "application/vnd.oasis.opendocument.presentation",
    kind: "presentation",
  },
  { extension: "txt", mime: "text/plain", kind: "text" },
  { extension: "md", mime: "text/markdown", kind: "text" },
  { extension: "csv", mime: "text/csv", kind: "data" },
  { extension: "xml", mime: "application/xml", kind: "data" },
  { extension: "json", mime: "application/json", kind: "data" },
  { extension: "eml", mime: "message/rfc822", kind: "email" },
  { extension: "msg", mime: "application/vnd.ms-outlook", kind: "email" },
  { extension: "zip", mime: "application/zip", kind: "archive" },
  { extension: "7z", mime: "application/x-7z-compressed", kind: "archive" },
  { extension: "rar", mime: "application/vnd.rar", kind: "archive" },
  { extension: "mp4", mime: "video/mp4", kind: "media" },
  { extension: "webm", mime: "video/webm", kind: "media" },
  { extension: "mov", mime: "video/quicktime", kind: "media" },
  { extension: "mp3", mime: "audio/mpeg", kind: "media" },
  { extension: "m4a", mime: "audio/mp4", kind: "media" },
  { extension: "wav", mime: "audio/wav", kind: "media" },
];

const BY_EXTENSION: ReadonlyMap<string, FileType> = new Map(
  TYPES.map((type) => [type.extension, type])
);

// Spellings of the same type.
const ALIASES: ReadonlyMap<string, string> = new Map([
  ["jpeg", "jpg"],
  ["jpe", "jpg"],
  ["jfif", "jpg"],
  ["tiff", "tif"],
  ["heif", "heic"],
]);

/**
 * Extensions that run code when opened (programs, scripts, shortcuts, installers, macro-enabled
 * Office files). They are refused whatever the program allows: the panel opens attachments with
 * the OS's default program, and a stored attachment must never be a way to run something.
 */
const BLOCKED_EXTENSIONS: ReadonlySet<string> = new Set([
  "exe",
  "com",
  "bat",
  "cmd",
  "scr",
  "pif",
  "msi",
  "msp",
  "msix",
  "appx",
  "dll",
  "cpl",
  "sys",
  "lnk",
  "url",
  "inf",
  "reg",
  "hta",
  "js",
  "jse",
  "mjs",
  "cjs",
  "vbs",
  "vbe",
  "wsf",
  "wsh",
  "ps1",
  "psm1",
  "sh",
  "bash",
  "zsh",
  "command",
  "app",
  "dmg",
  "pkg",
  "jar",
  "py",
  "pyw",
  "rb",
  "pl",
  "php",
  "html",
  "htm",
  "xhtml",
  "svg",
  "docm",
  "dotm",
  "xlsm",
  "xltm",
  "xlam",
  "pptm",
  "potm",
  "ppam",
  "ppsm",
  "iso",
  "img",
  "vhd",
  "vhdx",
  "apk",
  "deb",
  "rpm",
]);

/** The kinds a program accepts unless it says otherwise: everything but sound and video. */
const DEFAULT_KINDS: readonly FileKind[] = [
  "image",
  "pdf",
  "document",
  "spreadsheet",
  "presentation",
  "text",
  "data",
  "email",
  "archive",
];

const EXTENSION_PATTERN = /\.([a-z0-9]{1,8})$/;

/** A file name's extension, lower case and without the dot; "" when it has none. */
const extensionOf = (fileName: string): string =>
  EXTENSION_PATTERN.exec(fileName.trim().toLowerCase())?.[1] ?? "";

/** The known type of an extension (aliases folded: `jpeg` is `jpg`), or null. */
const fileTypeOfExtension = (extension: string): FileType | null => {
  const lower = extension.toLowerCase();
  return BY_EXTENSION.get(ALIASES.get(lower) ?? lower) ?? null;
};

const startsWith = (
  head: Uint8Array,
  signature: readonly number[],
  offset = 0
): boolean => signature.every((byte, index) => head[offset + index] === byte);

const ascii = (text: string): number[] =>
  [...text].map((character) => character.charCodeAt(0));

const u32 = (head: Uint8Array, at: number): number =>
  ((head[at] as number) |
    ((head[at + 1] as number) << 8) |
    ((head[at + 2] as number) << 16) |
    ((head[at + 3] as number) << 24)) >>>
  0;

// The sizes of the DIB headers a BMP file can carry (BITMAPCOREHEADER 12, OS/2 16 and 64,
// BITMAPINFOHEADER 40, the V2 52, V3 56, V4 108 and V5 124 headers).
const BMP_HEADER_SIZES: ReadonlySet<number> = new Set([
  12, 16, 40, 52, 56, 64, 108, 124,
]);

/**
 * Whether the first bytes are a BMP file's: "BM" alone is two letters a text or CSV file may
 * start with ("BMW 320i", "BM;Ad;Tutar"), so the reserved words (bytes 6–9) must be zero, the
 * pixel data must start past the headers (bytes 10–13) and the DIB header size (bytes 14–17)
 * must be one a BMP has.
 */
const isBmp = (head: Uint8Array): boolean =>
  head.length >= 18 &&
  startsWith(head, ascii("BM")) &&
  startsWith(head, [0, 0, 0, 0], 6) &&
  BMP_HEADER_SIZES.has(u32(head, 14)) &&
  u32(head, 10) >= 14 + u32(head, 14);

// First bytes of the types that carry a signature; a file whose bytes say otherwise is
// recorded as what its bytes say.
const SIGNATURES: readonly {
  extension: string;
  test: (head: Uint8Array) => boolean;
}[] = [
  { extension: "jpg", test: (head) => startsWith(head, [0xff, 0xd8, 0xff]) },
  {
    extension: "png",
    test: (head) =>
      startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  {
    extension: "gif",
    test: (head) =>
      startsWith(head, ascii("GIF87a")) || startsWith(head, ascii("GIF89a")),
  },
  {
    extension: "webp",
    test: (head) =>
      startsWith(head, ascii("RIFF")) && startsWith(head, ascii("WEBP"), 8),
  },
  {
    extension: "tif",
    test: (head) =>
      startsWith(head, [0x49, 0x49, 0x2a, 0x00]) ||
      startsWith(head, [0x4d, 0x4d, 0x00, 0x2a]),
  },
  {
    extension: "heic",
    test: (head) =>
      startsWith(head, ascii("ftyp"), 4) &&
      ["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].some((brand) =>
        startsWith(head, ascii(brand), 8)
      ),
  },
  { extension: "bmp", test: (head) => isBmp(head) },
  { extension: "pdf", test: (head) => startsWith(head, ascii("%PDF-")) },
];

/** How many first bytes `detectFileType` reads. */
const SIGNATURE_BYTES = 32;

/**
 * The type a file's first bytes prove (JPEG, PNG, GIF, WebP, TIFF, HEIC, BMP, PDF), or null when
 * they prove none (Office files, text: their extension decides).
 */
const detectFileType = (head: Uint8Array): FileType | null => {
  const match = SIGNATURES.find((signature) => signature.test(head));
  return match === undefined ? null : fileTypeOfExtension(match.extension);
};

/** What `resolveFileType` found. */
type ResolvedType =
  { ok: true; type: FileType } | { ok: false; reason: "blocked" | "unknown" };

/**
 * The type a file is stored as: what its first bytes prove, else what its known extension says.
 * A blocked extension is refused even when the bytes look harmless (`fatura.pdf.exe`), and so
 * is a file whose type is unknown.
 */
const resolveFileType = (fileName: string, head: Uint8Array): ResolvedType => {
  const extension = extensionOf(fileName);
  if (BLOCKED_EXTENSIONS.has(extension))
    return { ok: false, reason: "blocked" };
  const detected = detectFileType(head) ?? fileTypeOfExtension(extension);
  return detected === null
    ? { ok: false, reason: "unknown" }
    : { ok: true, type: detected };
};

/** The extensions of the kinds given, for a file dialog's filter. */
const extensionsOfKinds = (kinds: readonly FileKind[]): string[] => {
  const wanted = new Set(kinds);
  const names = TYPES.filter((type) => wanted.has(type.kind)).map(
    (type) => type.extension
  );
  // Every alias names a known type.
  for (const [alias, extension] of ALIASES)
    if (wanted.has((BY_EXTENSION.get(extension) as FileType).kind))
      names.push(alias);
  return names;
};

/** Every known type, in a stable order. */
const FILE_TYPES: readonly FileType[] = TYPES;

/** The MIME types a page can draw from a `data:` URL. */
const VIEWABLE_IMAGE_MIMES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/bmp",
]);

export type { ResolvedType };
export {
  BLOCKED_EXTENSIONS,
  DEFAULT_KINDS,
  detectFileType,
  extensionOf,
  extensionsOfKinds,
  FILE_TYPES,
  fileTypeOfExtension,
  resolveFileType,
  SIGNATURE_BYTES,
  VIEWABLE_IMAGE_MIMES,
};
