import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
} from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import {
  isAttachmentFileName,
  storedFileName,
  thumbnailFileName,
} from "@handijitcom/domain-attachment";

/** A file written into the folder (or found there already). */
type PutResult = {
  hash: string;
  storedName: string;
  size: number;
  /** False when the same content was already there: nothing new was written. */
  created: boolean;
};

/** A stored name in the folder, as `list` finds it. */
type FolderEntry = { name: string; size: number; modifiedAt: number };

type FileStoreOptions = {
  /** The files folder: next to the database (`<data>/files`), so a backup takes it along. */
  directory: string;
};

/** The content-addressed files folder (`createFileStore`). */
type FileStore = {
  readonly directory: string;
  /** The full path of a stored name; throws `TypeError` for any other name. */
  pathOf: (name: string) => string;
  has: (name: string) => Promise<boolean>;
  read: (name: string) => Promise<Buffer>;
  /** Stores bytes under their SHA-256 with `extension`. */
  putBytes: (bytes: Uint8Array, extension: string) => Promise<PutResult>;
  /**
   * Copies a file in while hashing it, never holding it whole in memory. Resolves null (and
   * leaves nothing behind) when it turns out larger than `maxBytes`.
   */
  putFile: (
    path: string,
    extension: string,
    options: { maxBytes: number }
  ) => Promise<PutResult | null>;
  /** Stores a JPEG thumbnail for a content hash; answers its stored name. */
  writeThumbnail: (hash: string, bytes: Uint8Array) => Promise<string>;
  /** Deletes a stored name; false when it was not there. */
  remove: (name: string) => Promise<boolean>;
  /** The stored names in the folder (other files, a program's own images, are left out). */
  list: () => Promise<FolderEntry[]>;
  /** The SHA-256 of a stored file as it is on disk now, or null when it is missing. */
  hashOf: (name: string) => Promise<string | null>;
  /** Deletes the partial files of writes that were cut off, older than `before` (epoch ms). */
  removePartials: (before: number) => Promise<number>;
};

const PARTIAL = /^\.attachment-[0-9a-f-]{36}\.part$/;

const isMissing = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException | null)?.code === "ENOENT";

const sha256 = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/**
 * The files folder of the module: every file stored once under `<sha256>.<extension>`, so the
 * same photo attached to ten records takes the room of one. A write goes to a partial file that
 * is synced and then renamed into place, so a power cut leaves either the whole file or none;
 * a damaged copy already there (a different size) is replaced by the new one. Only stored names
 * are ever read, written or deleted.
 */
const createFileStore = ({ directory }: FileStoreOptions): FileStore => {
  if (typeof directory !== "string" || directory === "") {
    throw new TypeError(
      "createFileStore: directory must be the files folder's path"
    );
  }

  const pathOf = (name: string): string => {
    if (!isAttachmentFileName(name)) {
      throw new TypeError(
        `createFileStore: ${JSON.stringify(name)} is not a stored name (<sha256>.<extension>)`
      );
    }
    return join(directory, name);
  };

  const sizeOf = async (path: string): Promise<number | null> => {
    try {
      return (await stat(path)).size;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  };

  const partialPath = (): string =>
    join(directory, `.attachment-${randomUUID()}.part`);

  /**
   * Marks a stored file as just used: the cleanup's grace period counts from its time, so a
   * content attached again while nothing refers to it is not taken before its row is written.
   */
  const touch = async (path: string): Promise<void> => {
    const time = new Date();
    try {
      await utimes(path, time, time);
    } catch {
      // Gone or read-only: the next write puts it back.
    }
  };

  /** Puts a synced partial file in place, unless the same content is already there whole. */
  const settle = async (
    partial: string,
    name: string,
    size: number
  ): Promise<boolean> => {
    const target = join(directory, name);
    if ((await sizeOf(target)) === size) {
      await rm(partial, { force: true });
      await touch(target);
      return false;
    }
    await rename(partial, target);
    return true;
  };

  const writeSynced = async (
    path: string,
    bytes: Uint8Array
  ): Promise<void> => {
    const handle = await open(path, "w");
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
  };

  const putBytes: FileStore["putBytes"] = async (bytes, extension) => {
    const hash = sha256(bytes);
    const storedName = storedFileName(hash, extension);
    const target = join(directory, storedName);
    if ((await sizeOf(target)) === bytes.length) {
      await touch(target);
      return { hash, storedName, size: bytes.length, created: false };
    }
    await mkdir(directory, { recursive: true });
    const partial = partialPath();
    try {
      await writeSynced(partial, bytes);
      const created = await settle(partial, storedName, bytes.length);
      return { hash, storedName, size: bytes.length, created };
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
  };

  const putFile: FileStore["putFile"] = async (
    path,
    extension,
    { maxBytes }
  ) => {
    await mkdir(directory, { recursive: true });
    const partial = partialPath();
    const hash = createHash("sha256");
    let size = 0;
    let tooLarge = false;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        if (size > maxBytes) {
          tooLarge = true;
          done(new RangeError("too large"));
          return;
        }
        hash.update(chunk);
        done(null, chunk);
      },
    });
    try {
      await pipeline(createReadStream(path), meter, createWriteStream(partial));
      const handle = await open(partial, "r+");
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      const digest = hash.digest("hex");
      const storedName = storedFileName(digest, extension);
      const created = await settle(partial, storedName, size);
      return { hash: digest, storedName, size, created };
    } catch (error) {
      await rm(partial, { force: true });
      if (tooLarge) return null;
      throw error;
    }
  };

  const writeThumbnail: FileStore["writeThumbnail"] = async (hash, bytes) => {
    const name = thumbnailFileName(hash);
    await mkdir(directory, { recursive: true });
    const partial = partialPath();
    try {
      await writeSynced(partial, bytes);
      await rename(partial, join(directory, name));
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
    return name;
  };

  const remove: FileStore["remove"] = async (name) => {
    const path = pathOf(name);
    if ((await sizeOf(path)) === null) return false;
    await rm(path, { force: true });
    return true;
  };

  const entries = async (): Promise<string[]> => {
    try {
      return await readdir(directory);
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  };

  const list: FileStore["list"] = async () => {
    const found: FolderEntry[] = [];
    for (const name of (await entries()).filter(isAttachmentFileName).sort()) {
      try {
        const info = await stat(join(directory, name));
        found.push({ name, size: info.size, modifiedAt: info.mtimeMs });
      } catch (error) {
        // Deleted between the listing and the look: it is simply not there any more.
        if (!isMissing(error)) throw error;
      }
    }
    return found;
  };

  const hashOf: FileStore["hashOf"] = async (name) => {
    const path = pathOf(name);
    const hash = createHash("sha256");
    try {
      for await (const chunk of createReadStream(path))
        hash.update(chunk as Buffer);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    return hash.digest("hex");
  };

  const removePartials: FileStore["removePartials"] = async (before) => {
    let removed = 0;
    for (const name of (await entries()).filter((entry) =>
      PARTIAL.test(entry)
    )) {
      const path = join(directory, name);
      try {
        if ((await stat(path)).mtimeMs < before) {
          await rm(path, { force: true });
          removed += 1;
        }
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    }
    return removed;
  };

  return {
    directory,
    pathOf,
    has: async (name) => (await sizeOf(pathOf(name))) !== null,
    read: (name) => readFile(pathOf(name)),
    putBytes,
    putFile,
    writeThumbnail,
    remove,
    list,
    hashOf,
    removePartials,
  };
};

export type { FileStore, FileStoreOptions, FolderEntry, PutResult };
export { createFileStore };
