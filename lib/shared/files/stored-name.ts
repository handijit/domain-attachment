import { FILE_TYPES } from "./file-types";

const HASH = /^[0-9a-f]{64}$/;
// `<sha256>.<extension>` for a file, `<sha256>-thumb.jpg` for its thumbnail. Nothing else is
// read, written, backed up or deleted, so no name can reach outside the files folder.
const STORED_NAME = new RegExp(
  `^([0-9a-f]{64})(?:\\.(${FILE_TYPES.map((type) => type.extension).join("|")})|-thumb\\.jpg)$`
);

/** Whether `value` is a SHA-256 in lower-case hex, as the module stores it. */
const isContentHash = (value: unknown): value is string =>
  typeof value === "string" && HASH.test(value);

/** The stored name of a file: `<hash>.<extension>`. */
const storedFileName = (hash: string, extension: string): string => {
  const name = `${hash}.${extension}`;
  if (!STORED_NAME.test(name)) {
    throw new TypeError(
      `storedFileName: expected a SHA-256 hex digest and a known extension, received ${JSON.stringify(name)}`
    );
  }
  return name;
};

/** The stored name of a file's thumbnail: `<hash>-thumb.jpg`. */
const thumbnailFileName = (hash: string): string => {
  if (!isContentHash(hash)) {
    throw new TypeError(
      `thumbnailFileName: expected a SHA-256 hex digest, received ${JSON.stringify(hash)}`
    );
  }
  return `${hash}-thumb.jpg`;
};

/**
 * Whether `name` is one of the module's stored names (a file or a thumbnail). Pass it to
 * `@handijitcom/data`'s backup service and data host as `isSafe`, alone or beside the program's
 * own attachment names.
 */
const isAttachmentFileName = (name: unknown): name is string =>
  typeof name === "string" && STORED_NAME.test(name);

/** The content hash a stored name carries, or null for a name that is not one. */
const hashOfStoredName = (name: string): string | null =>
  STORED_NAME.exec(name)?.[1] ?? null;

export {
  hashOfStoredName,
  isContentHash,
  isAttachmentFileName,
  storedFileName,
  thumbnailFileName,
};
