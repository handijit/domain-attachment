import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  copyFile,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { DataKey } from "@handijitcom/data";
import { isSealed, openSealedFile, sealFile } from "@handijitcom/data/node";
import {
  isAttachmentFileName,
  storedFileName,
  thumbnailFileName,
} from "@handijitcom/domain-attachment";

import { copyStoredFiles } from "./file-mirror";
import type { CopyReport } from "./file-mirror";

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
  /**
   * The key of an encrypted data file (1.5, app-kit's `ProgramExtensionContext.dataKey`): every
   * file and thumbnail is then encrypted on the disk, its partial file too. Names, hashes and
   * sizes in the records stay those of the content.
   */
  dataKey?: () => Promise<DataKey>;
};

/** The content-addressed files folder (`createFileStore`). */
type FileStore = {
  readonly directory: string;
  /** Whether the files are encrypted on the disk: what `pathOf` names is then not the content. */
  readonly isEncrypted: boolean;
  /** The full path of a stored name; throws `TypeError` for any other name. */
  pathOf: (name: string) => string;
  has: (name: string) => Promise<boolean>;
  /** The content of a stored name, decrypted when the files are encrypted. */
  read: (name: string) => Promise<Buffer>;
  /** Writes the content of a stored name to a path outside the folder. */
  copyTo: (name: string, path: string) => Promise<void>;
  /**
   * Encrypts what an earlier version left plain in the folder and removes its partial files; 0
   * when the files are not encrypted. Reading works before it, so it may run beside the program.
   */
  sealPlain: () => Promise<number>;
  /** Copies stored names into another folder as they are, encrypted ones too (`copyStoredFiles`). */
  mirrorTo: (
    directory: string,
    names: readonly string[]
  ) => Promise<CopyReport>;
  /** Stores bytes under their SHA-256 with `extension`. */
  putBytes: (bytes: Uint8Array, extension: string) => Promise<PutResult>;
  /**
   * Copies a file in while hashing it, never holding it whole in memory (an encrypted store does:
   * no plain copy touches the disk). Resolves null (and leaves nothing behind) when it turns out
   * larger than `maxBytes`.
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
 * are ever read, written or deleted. With `dataKey` everything in the folder is encrypted.
 */
const createFileStore = ({
  directory,
  dataKey,
}: FileStoreOptions): FileStore => {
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

  /** The content of stored bytes: a file of an earlier version may still be plain. */
  const contentOf = async (name: string, bytes: Buffer): Promise<Buffer> =>
    dataKey === undefined || !isSealed(bytes)
      ? bytes
      : Buffer.from(openSealedFile(await dataKey(), name, bytes));

  const read: FileStore["read"] = async (name) =>
    contentOf(name, await readFile(pathOf(name)));

  /** Whether the encrypted folder holds this content whole, already encrypted. */
  const holds = async (name: string, hash: string): Promise<boolean> => {
    try {
      const bytes = await readFile(join(directory, name));
      return isSealed(bytes) && sha256(await contentOf(name, bytes)) === hash;
    } catch {
      // Not there, damaged or of another key: the new copy takes its place.
      return false;
    }
  };

  const writeSealed = async (
    key: DataKey,
    name: string,
    bytes: Uint8Array
  ): Promise<void> => {
    await mkdir(directory, { recursive: true });
    const partial = partialPath();
    try {
      await writeSynced(partial, sealFile(key, name, bytes));
      await rename(partial, join(directory, name));
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
  };

  const putSealed = async (
    key: DataKey,
    bytes: Uint8Array,
    extension: string
  ): Promise<PutResult> => {
    const hash = sha256(bytes);
    const storedName = storedFileName(hash, extension);
    const created = !(await holds(storedName, hash));
    if (created) await writeSealed(key, storedName, bytes);
    else await touch(join(directory, storedName));
    return { hash, storedName, size: bytes.length, created };
  };

  /** A file's bytes; null when there are more than `maxBytes`. */
  const readUpTo = async (
    path: string,
    maxBytes: number
  ): Promise<Buffer | null> => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of createReadStream(path)) {
      size += (chunk as Buffer).length;
      if (size > maxBytes) return null;
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
  };

  const putBytes: FileStore["putBytes"] = async (bytes, extension) => {
    if (dataKey !== undefined)
      return putSealed(await dataKey(), bytes, extension);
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
    if (dataKey !== undefined) {
      const bytes = await readUpTo(path, maxBytes);
      return bytes === null
        ? null
        : putSealed(await dataKey(), bytes, extension);
    }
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
    if (dataKey !== undefined) {
      await writeSealed(await dataKey(), name, bytes);
      return name;
    }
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
    if (dataKey !== undefined) {
      let bytes: Buffer;
      try {
        bytes = await readFile(path);
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
      try {
        return sha256(await contentOf(name, bytes));
      } catch {
        // It does not open: its own bytes' hash never matches the name.
        return sha256(bytes);
      }
    }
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

  const sealPlain: FileStore["sealPlain"] = async () => {
    if (dataKey === undefined) return 0;
    const key = await dataKey();
    // A partial file of an earlier version is plain; nothing is being written at a start.
    await removePartials(Infinity);
    let sealed = 0;
    for (const { name } of await list()) {
      const bytes = await readFile(join(directory, name));
      if (isSealed(bytes)) continue;
      await writeSealed(key, name, bytes);
      sealed += 1;
    }
    return sealed;
  };

  return {
    directory,
    isEncrypted: dataKey !== undefined,
    pathOf,
    has: async (name) => (await sizeOf(pathOf(name))) !== null,
    read,
    copyTo: async (name, path) => {
      if (dataKey === undefined) await copyFile(pathOf(name), path);
      else await writeFile(path, await read(name));
    },
    sealPlain,
    mirrorTo: (to, names) =>
      copyStoredFiles({
        from: directory,
        to,
        names,
        ...(dataKey === undefined ? {} : { dataKey }),
      }),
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
