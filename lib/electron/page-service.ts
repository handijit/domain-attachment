import { mergeTexts } from "@handijitcom/app-kit";
import {
  ATTACHMENT_TEXTS,
  attachmentError,
  isContentHash,
  MAX_ANGLE,
  MAX_CATEGORY,
  MAX_TITLE,
  parseEntity,
  parseId,
  parseNo,
  parsePatch,
  parseRef,
  parseTag,
  parseText,
} from "@handijitcom/domain-attachment";
import type {
  AttachOutcome,
  BytesFile,
  DocumentDetails,
  DocumentPatch,
  DocumentRef,
  AttachmentDocument,
  AttachmentPageService,
  AttachmentPreview,
  AttachmentTextsOverrides,
  AttachmentVersion,
  EntityRef,
  FileKind,
  PickPurpose,
  ScanFile,
  VersionRef,
  VersionSource,
} from "@handijitcom/domain-attachment";

import type { DialogModule } from "./file-dialogs";
import { chooseSavePath, pickFiles } from "./file-dialogs";

/**
 * The part of the Node entry's service the page service calls (`createAttachmentService` returns
 * it). Declared here so this entry stays free of Node.
 */
type AttachmentServiceLike = {
  limits: { allowedKinds: readonly FileKind[] };
  attachFiles: (
    input: { entity: EntityRef; paths: readonly string[] } & AttachExtras
  ) => Promise<AttachOutcome[]>;
  attachBytes: (
    input: { entity: EntityRef; files: readonly BytesFile[] } & AttachExtras
  ) => Promise<AttachOutcome[]>;
  create: (
    input: DocumentDetails & { entity: EntityRef }
  ) => Promise<AttachmentDocument>;
  addVersionFromFile: (
    input: DocumentRef & { path: string; source?: VersionSource }
  ) => Promise<AttachOutcome>;
  addVersionFromBytes: (
    input: DocumentRef & { file: BytesFile; source?: VersionSource }
  ) => Promise<AttachOutcome>;
  list: (entity: EntityRef) => Promise<AttachmentDocument[]>;
  versions: (documentId: string) => Promise<AttachmentVersion[]>;
  thumbnails: (
    hashes: readonly string[]
  ) => Promise<Record<string, string | null>>;
  preview: (input: VersionRef) => Promise<AttachmentPreview>;
  update: (
    input: DocumentRef & { patch: DocumentPatch }
  ) => Promise<AttachmentDocument>;
  setLocked: (
    input: DocumentRef & { locked: boolean }
  ) => Promise<AttachmentDocument>;
  setCurrentVersion: (
    input: DocumentRef & { no: number }
  ) => Promise<AttachmentDocument>;
  deleteVersion: (
    input: DocumentRef & { no: number }
  ) => Promise<AttachmentDocument>;
  remove: (input: DocumentRef) => Promise<AttachmentDocument>;
  restore: (input: DocumentRef) => Promise<AttachmentDocument>;
  openCopy: (input: VersionRef) => Promise<string>;
  suggestedName: (input: VersionRef) => Promise<string>;
  saveCopy: (input: VersionRef & { path: string }) => Promise<void>;
};

/** The part of the Node entry's scan inbox the page service calls (`createScanInbox`). */
type ScanInboxLike = {
  list: () => Promise<ScanFile[]>;
  pathOf: (id: string) => string;
  done: (id: string, options?: { remove?: boolean }) => Promise<void>;
};

type AttachExtras = {
  category?: string;
  source?: VersionSource;
  tag?: string;
  angle?: string;
};

/**
 * The part of Electron's `shell` the page service uses (pass `shell` from "electron"):
 * `openPath(path)` resolves "" on success and an error message otherwise
 * (https://www.electronjs.org/docs/latest/api/shell#shellopenpathpath).
 */
type ShellModule = { openPath: (path: string) => Promise<string> };

type AttachmentPageServiceOptions<Window> = {
  service: AttachmentServiceLike;
  dialog: DialogModule<Window>;
  shell: ShellModule;
  /** The window a dialog belongs to (the one that asked); null for none. */
  window: () => Window;
  /** The scan inbox; without it the scan calls refuse with `noScanInbox`. */
  scans?: ScanInboxLike;
  /** Called after the page attached, changed or removed something (to refresh counts, search). */
  onChange?: (method: keyof AttachmentPageService) => void;
  texts?: AttachmentTextsOverrides;
};

const PURPOSES: ReadonlySet<string> = new Set<PickPurpose>([
  "file",
  "scan",
  "photo",
]);
// What the page may say about bytes it hands over; a scan or an import comes through main.
const PAGE_SOURCES: ReadonlySet<string> = new Set<VersionSource>([
  "file",
  "paste",
  "camera",
]);
const MAX_PAGE_FILES = 50;
const MAX_THUMBNAILS = 200;

const objectOf = (value: unknown, where: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new TypeError(`${where}: expected an object`);
  return value as Record<string, unknown>;
};

const versionRef = (value: unknown, where: string): VersionRef => {
  const input = objectOf(value, where);
  const documentId = parseId(input.documentId, `${where}.documentId`);
  return input.no === undefined
    ? { documentId }
    : { documentId, no: parseNo(input.no, `${where}.no`) };
};

/** The type, tag and angle the page gives every file it attaches, each when given. */
const extrasOf = (
  request: Record<string, unknown>,
  where: string
): Omit<AttachExtras, "source"> => ({
  ...(request.category === undefined
    ? {}
    : {
        category: parseText(request.category, `${where}.category`, {
          max: MAX_CATEGORY,
        }),
      }),
  ...(request.tag === undefined
    ? {}
    : { tag: parseTag(request.tag, `${where}.tag`) }),
  ...(request.angle === undefined
    ? {}
    : {
        angle: parseText(request.angle, `${where}.angle`, { max: MAX_ANGLE }),
      }),
});

const purposeOf = (value: unknown, where: string): PickPurpose => {
  if (value === undefined) return "file";
  if (typeof value === "string" && PURPOSES.has(value))
    return value as PickPurpose;
  throw new TypeError(`${where}: expected file, scan or photo`);
};

const bytesFile = (value: unknown, where: string): BytesFile => {
  const input = objectOf(value, where);
  if (!(input.bytes instanceof Uint8Array))
    throw new TypeError(`${where}.bytes: expected a Uint8Array`);
  const name = parseText(input.name, `${where}.name`, {
    max: 1000,
    required: true,
  });
  return { name, bytes: input.bytes };
};

/**
 * The module as main answers the page (`AttachmentPageService`): every input is checked, since
 * the page is untrusted (a malformed one throws `TypeError`, which `createAttachmentDispatcher`
 * answers `INVALID_INPUT`); dialogs and `shell.openPath` run here and belong to `window()`, so
 * paths never cross to the page. Hand it to `createAttachmentDispatcher` and serve that with
 * `@handijitcom/data/electron`'s `serveServiceOverIpc` after the program's sender check.
 */
const createAttachmentPageService = <Window>({
  service,
  dialog,
  shell,
  window,
  scans,
  onChange = () => undefined,
  texts: overrides,
}: AttachmentPageServiceOptions<Window>): AttachmentPageService => {
  const texts = mergeTexts(ATTACHMENT_TEXTS, overrides);
  const kinds = service.limits.allowedKinds;

  /** Runs a write and tells `onChange` once it is done. */
  const writing =
    <Args extends unknown[], T>(
      method: keyof AttachmentPageService,
      work: (...args: Args) => Promise<T>
    ) =>
    async (...args: Args): Promise<T> => {
      const value = await work(...args);
      onChange(method);
      return value;
    };

  const requireScans = (): ScanInboxLike => {
    if (scans === undefined)
      throw attachmentError(texts.errors.noScanInbox, "noScanInbox");
    return scans;
  };

  return {
    list: async (entity) => service.list(parseEntity(entity, "list")),
    versions: async (documentId) =>
      service.versions(parseId(documentId, "versions")),
    thumbnails: async (hashes) => {
      if (
        !Array.isArray(hashes) ||
        hashes.length > MAX_THUMBNAILS ||
        !hashes.every((hash) => isContentHash(hash))
      )
        throw new TypeError("thumbnails: expected SHA-256 hex digests");
      return service.thumbnails(hashes);
    },
    preview: async (input) => service.preview(versionRef(input, "preview")),
    open: async (input) => {
      const path = await service.openCopy(versionRef(input, "open"));
      const failure = await shell.openPath(path);
      if (failure !== "")
        throw attachmentError(texts.errors.openFailed, "openFailed");
    },
    saveAs: async (input) => {
      const ref = versionRef(input, "saveAs");
      const path = await chooseSavePath(dialog, window(), {
        defaultPath: await service.suggestedName(ref),
        texts,
      });
      if (path === null) return false;
      await service.saveCopy({ ...ref, path });
      return true;
    },
    listScans: async () => requireScans().list(),

    pick: writing("pick", async (input: unknown) => {
      const request = objectOf(input, "pick");
      const entity = parseEntity(request.entity, "pick.entity");
      const purpose = purposeOf(request.purpose, "pick.purpose");
      const extras = extrasOf(request, "pick");
      const paths = await pickFiles(dialog, window(), {
        purpose,
        kinds,
        texts,
      });
      if (paths.length === 0) return [];
      return service.attachFiles({
        entity,
        paths,
        ...extras,
        source: purpose === "scan" ? "scan" : "file",
      });
    }),
    attachBytes: writing("attachBytes", async (input: unknown) => {
      const request = objectOf(input, "attachBytes");
      const entity = parseEntity(request.entity, "attachBytes.entity");
      if (
        !Array.isArray(request.files) ||
        request.files.length > MAX_PAGE_FILES
      )
        throw new TypeError(
          `attachBytes.files: expected at most ${String(MAX_PAGE_FILES)} files`
        );
      const files = request.files.map((file, index) =>
        bytesFile(file, `attachBytes.files[${String(index)}]`)
      );
      const source = request.source ?? "file";
      if (typeof source !== "string" || !PAGE_SOURCES.has(source))
        throw new TypeError(
          "attachBytes.source: expected file, paste or camera"
        );
      return service.attachBytes({
        entity,
        files,
        ...extrasOf(request, "attachBytes"),
        source: source as VersionSource,
      });
    }),
    create: writing("create", async (input: unknown) => {
      const { entity, ...details } = objectOf(input, "create");
      return service.create({
        ...parsePatch(details, "create"),
        title: parseText(details.title, "create.title", {
          max: MAX_TITLE,
          required: true,
        }),
        entity: parseEntity(entity, "create.entity"),
      });
    }),
    pickVersion: writing("pickVersion", async (input: unknown) => {
      const request = objectOf(input, "pickVersion");
      const ref = parseRef(request, "pickVersion");
      const purpose = purposeOf(request.purpose, "pickVersion.purpose");
      const [path] = await pickFiles(dialog, window(), {
        purpose: purpose === "file" ? "version" : purpose,
        multiple: false,
        kinds,
        texts,
      });
      if (path === undefined) return null;
      return service.addVersionFromFile({
        ...ref,
        path,
        source: purpose === "scan" ? "scan" : "file",
      });
    }),
    addVersionBytes: writing("addVersionBytes", async (input: unknown) =>
      service.addVersionFromBytes({
        ...parseRef(input, "addVersionBytes"),
        file: bytesFile(
          objectOf(input, "addVersionBytes").file,
          "addVersionBytes.file"
        ),
      })
    ),
    update: writing("update", async (input: unknown) =>
      service.update({
        ...parseRef(input, "update"),
        patch: parsePatch(objectOf(input, "update").patch, "update.patch"),
      })
    ),
    setLocked: writing("setLocked", async (input: unknown) => {
      const { locked } = objectOf(input, "setLocked");
      const ref = parseRef(input, "setLocked");
      if (typeof locked !== "boolean")
        throw new TypeError("setLocked.locked: expected true or false");
      return service.setLocked({ ...ref, locked });
    }),
    setCurrentVersion: writing("setCurrentVersion", async (input: unknown) =>
      service.setCurrentVersion({
        ...parseRef(input, "setCurrentVersion"),
        no: parseNo(
          objectOf(input, "setCurrentVersion").no,
          "setCurrentVersion.no"
        ),
      })
    ),
    deleteVersion: writing("deleteVersion", async (input: unknown) =>
      service.deleteVersion({
        ...parseRef(input, "deleteVersion"),
        no: parseNo(objectOf(input, "deleteVersion").no, "deleteVersion.no"),
      })
    ),
    remove: writing("remove", async (input: unknown) =>
      service.remove(parseRef(input, "remove"))
    ),
    restore: writing("restore", async (input: unknown) =>
      service.restore(parseRef(input, "restore"))
    ),
    attachScans: writing("attachScans", async (input: unknown) => {
      const inbox = requireScans();
      const request = objectOf(input, "attachScans");
      const entity = parseEntity(request.entity, "attachScans.entity");
      if (
        !Array.isArray(request.ids) ||
        request.ids.length > MAX_PAGE_FILES ||
        !request.ids.every((id) => typeof id === "string")
      )
        throw new TypeError("attachScans.ids: expected the ids of scans");
      const ids = request.ids as string[];
      const paths = ids.map((id) => inbox.pathOf(id));
      const outcomes = await service.attachFiles({
        entity,
        paths,
        ...extrasOf(request, "attachScans"),
        source: "scan",
      });
      // A scan leaves the inbox once it is attached (or was already on the record).
      for (const [index, outcome] of outcomes.entries())
        if (outcome.status !== "rejected")
          await inbox.done(ids[index] as string);
      return outcomes;
    }),
    dismissScan: writing("dismissScan", async (id: unknown) => {
      const inbox = requireScans();
      if (typeof id !== "string")
        throw new TypeError("dismissScan: expected a scan id");
      // Set aside, never deleted: it is the user's scan.
      await inbox.done(id);
    }),
  };
};

export type {
  AttachmentPageServiceOptions,
  AttachmentServiceLike,
  ScanInboxLike,
  ShellModule,
};
export { createAttachmentPageService };
