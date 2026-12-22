import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import type { DataKey } from "@handijitcom/data";
import { isSealed, openSealedFile } from "@handijitcom/data/node";
import {
  hashOfStoredName,
  isAttachmentFileName,
} from "@handijitcom/domain-attachment";

/** What copying stored files into another folder did. */
type CopyReport = {
  /** Stored names copied now. */
  copied: number;
  /** Stored names the target already had (the same name and size: a content never changes). */
  skipped: number;
  /** Bytes copied. */
  bytes: number;
  /** Stored names not in the source folder. */
  missing: string[];
  /** Stored files whose bytes no longer match their hash; not copied. */
  damaged: string[];
};

/** What `relocateFilesFolder` did. */
type RelocateReport = CopyReport & {
  /** Stored names removed from the old folder (only when every file arrived whole). */
  removed: number;
};

const sizeOf = async (path: string): Promise<number | null> => {
  try {
    const info = await stat(path);
    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
};

const sha256Of = async (path: string): Promise<string> => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path))
    hash.update(chunk as Buffer);
  return hash.digest("hex");
};

/** An encrypted file's start: its own id is in it, so two encryptions of one content differ. */
const HEAD_BYTES = 1024;

const headOf = async (path: string): Promise<Buffer> => {
  const file = await open(path, "r");
  try {
    const head = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await file.read(head, 0, HEAD_BYTES, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
};

/** The hash of an encrypted file's content; null when it does not open. */
const contentHashOf = async (
  key: DataKey,
  name: string,
  path: string
): Promise<string | null> => {
  const bytes = await readFile(path);
  try {
    const content = isSealed(bytes) ? openSealedFile(key, name, bytes) : bytes;
    return createHash("sha256").update(content).digest("hex");
  } catch {
    return null;
  }
};

/**
 * Copies the stored names (`<hash>.<ext>`, `<hash>-thumb.jpg`; any other name is passed over)
 * from one folder to another, incrementally: a name the target has at the same size is
 * skipped. Each copy goes to a partial file, its hash is checked against its name (a
 * thumbnail's size only), and only then does it take its name, so a cut-off copy never looks
 * whole. `dataKey` (1.5): the files are encrypted; they are copied as they are, and a copy an
 * earlier key made is replaced.
 */
const copyStoredFiles = async ({
  from,
  to,
  names,
  dataKey,
}: {
  from: string;
  to: string;
  names: readonly string[];
  dataKey?: () => Promise<DataKey>;
}): Promise<CopyReport> => {
  const report: CopyReport = {
    copied: 0,
    skipped: 0,
    bytes: 0,
    missing: [],
    damaged: [],
  };
  const key = await dataKey?.();
  await mkdir(to, { recursive: true });
  for (const name of [...new Set(names)].filter(isAttachmentFileName).sort()) {
    const source = join(from, name);
    const size = await sizeOf(source);
    if (size === null) {
      report.missing.push(name);
      continue;
    }
    if (
      (await sizeOf(join(to, name))) === size &&
      (key === undefined ||
        (await headOf(source)).equals(await headOf(join(to, name))))
    ) {
      report.skipped += 1;
      continue;
    }
    const partial = join(to, `.attachment-${randomUUID()}.part`);
    await copyFile(source, partial);
    const hash = hashOfStoredName(name) as string;
    if (
      !name.endsWith("-thumb.jpg") &&
      (await (key === undefined
        ? sha256Of(partial)
        : contentHashOf(key, name, partial))) !== hash
    ) {
      await rm(partial, { force: true });
      report.damaged.push(name);
      continue;
    }
    await rename(partial, join(to, name));
    report.copied += 1;
    report.bytes += size;
  }
  return report;
};

/**
 * Moves the files folder to another place, such as a second disk (`data`'s backups then name
 * the new folder): every stored name is copied and checked as `copyStoredFiles` does; with
 * `removeSource`, the old folder's stored names are removed, but only when none was missing
 * or damaged. Other files in either folder are not touched. The program then makes its file
 * store and service on the new folder. Refuses a target that is the folder or inside it.
 */
const relocateFilesFolder = async ({
  from,
  to,
  removeSource = false,
  dataKey,
}: {
  from: string;
  to: string;
  removeSource?: boolean;
  /** The key of an encrypted folder (1.5). */
  dataKey?: () => Promise<DataKey>;
}): Promise<RelocateReport> => {
  // Another drive on Windows answers an absolute path: outside too.
  const path = relative(resolve(from), resolve(to));
  if (!(path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)))
    throw new TypeError(
      "relocateFilesFolder: the new folder must be outside the files folder"
    );
  const names = (await readdir(from)).filter(isAttachmentFileName);
  const report = await copyStoredFiles({
    from,
    to,
    names,
    ...(dataKey === undefined ? {} : { dataKey }),
  });
  let removed = 0;
  if (removeSource && report.damaged.length === 0)
    for (const name of names) {
      await rm(join(from, name));
      removed += 1;
    }
  return { ...report, removed };
};

export type { CopyReport, RelocateReport };
export { copyStoredFiles, relocateFilesFolder };
