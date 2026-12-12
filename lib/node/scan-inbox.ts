import { toInstant } from "@handijitcom/data";
import { createWatchedFolder } from "@handijitcom/data/node";
import type { WatchedFile } from "@handijitcom/data/node";
import {
  extensionOf,
  fileTypeOfExtension,
} from "@handijitcom/domain-attachment";
import type { FileKind, ScanFile } from "@handijitcom/domain-attachment";

type ScanInboxOptions = {
  /** The folder the scanner's own software saves into (chosen by the user in the settings). */
  directory: string;
  /** How long a file must stay unchanged before it counts as written whole. Default 3 s. */
  minAgeMs?: number;
  /** The kinds listed. Default images and PDFs. */
  kinds?: readonly FileKind[];
  /** The most files listed, newest first. Default 200. */
  maxFiles?: number;
  /** The subfolder an attached or dismissed scan is moved into. Default `islenenler`. */
  doneFolder?: string;
  /** How often `start` looks again. Default 2 s. */
  intervalMs?: number;
  /** The clock in milliseconds; default `Date.now()`. */
  now?: () => number;
};

/** The scan inbox (`createScanInbox`). */
type ScanInbox = {
  readonly directory: string;
  /** The scans waiting, newest first. A missing folder lists nothing. */
  list: () => Promise<ScanFile[]>;
  /** The full path of a scan; throws `TypeError` for an id that is not a plain file name. */
  pathOf: (id: string) => string;
  /** Moves a scan into the done folder (or deletes it with `remove`). */
  done: (id: string, options?: { remove?: boolean }) => Promise<void>;
  /**
   * Calls `onScans` with the scans that settled since the last call, every `intervalMs`, so the
   * panel can say "2 new scans"; polling, which network drives and synced folders need.
   */
  start: (
    onScans: (scans: ScanFile[]) => void,
    onError?: (error: unknown) => void
  ) => void;
  stop: () => void;
  /**
   * Looks now, between `start` and `stop`, and resolves once that look is done (its scans went to
   * `onScans`); a look already running is joined. Outside `start` it resolves at once. For a
   * "look now" button, and for tests that wait on a look instead of on the clock.
   */
  check: () => Promise<void>;
};

/**
 * The folder a scanner saves into, read as an inbox: `@handijitcom/data`'s watched folder (the
 * portfolio's one implementation, catalog Ç19) offering the images and PDFs that arrived there.
 * Programs cannot drive a scanner without a native driver module, which the desktop programs do
 * not ship; every scanner's own software can save into a folder. A file still being written
 * (changed in the last `minAgeMs`) is not offered yet; a handled one is moved aside.
 */
const createScanInbox = ({
  directory,
  kinds = ["image", "pdf"],
  ...options
}: ScanInboxOptions): ScanInbox => {
  if (typeof directory !== "string" || directory === "")
    throw new TypeError(
      "createScanInbox: directory must be the scan folder's path"
    );
  const wanted = new Set(kinds);
  const kindOf = (name: string): FileKind | null => {
    const type = fileTypeOfExtension(extensionOf(name));
    return type !== null && wanted.has(type.kind) ? type.kind : null;
  };
  const folder = createWatchedFolder({
    directory,
    accept: (name) => kindOf(name) !== null,
    ...options,
  });
  const toScan = (file: WatchedFile): ScanFile => ({
    id: file.id,
    size: file.size,
    modifiedAt: toInstant(file.modifiedAt),
    kind: kindOf(file.id) as FileKind,
  });
  return {
    directory,
    list: async () => (await folder.list()).map(toScan),
    pathOf: (id) => folder.pathOf(id),
    done: (id, done) => folder.done(id, done),
    start: (onScans, onError) => {
      folder.start((files) => {
        onScans(files.map(toScan));
      }, onError);
    },
    stop: () => {
      folder.stop();
    },
    check: () => folder.check(),
  };
};

export type { ScanInbox, ScanInboxOptions };
export { createScanInbox };
