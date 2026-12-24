import { formatBytes } from "@handijitcom/app-kit";
import { DATA_TEXTS, DataError, newId, toInstant } from "@handijitcom/data";
import type { ServiceError } from "@handijitcom/data";
import {
  ATTACHMENT_TEXTS,
  attachmentError,
  refusalOf,
  MAX_ANGLE,
  MAX_TITLE,
  parseEntity,
  parsePatch,
  parseTag,
  parseText,
  resolveFileType,
  resolveLimits,
  safeFileName,
  SIGNATURE_BYTES,
  storedFileName,
  thumbnailFileName,
  titleFromFileName,
  VIEWABLE_IMAGE_MIMES,
} from "@handijitcom/domain-attachment";
import type {
  AttachOutcome,
  BytesFile,
  DocumentId,
  DocumentRef,
  AttachmentApi,
  AttachmentDocument,
  AttachmentLimits,
  AttachmentVersion,
  EntityRef,
  ScanFile,
  VersionId,
  VersionSource,
} from "@handijitcom/domain-attachment";

type MemoryAttachmentApiOptions = {
  /** What the "file dialog" picks each time `pick` or `pickVersion` is called; default none. */
  picks?: () => BytesFile[] | Promise<BytesFile[]>;
  /** The scan inbox's files; without it the API has no `scans`. */
  scans?: BytesFile[];
  limits?: Partial<AttachmentLimits>;
  /** The clock in milliseconds; default `Date.now()`. */
  now?: () => number;
};

/** A document's tag and angle. */
type Labels = { tag: string; angle: string };

/** The memory API, with what a test wants to look at. */
type MemoryAttachmentApi = AttachmentApi & {
  /** Every call made, in order: `["list", input]`. */
  readonly calls: [string, unknown][];
  /** The documents opened with `open` and saved with `saveAs`, by id. */
  readonly opened: string[];
  readonly saved: string[];
};

const toHex = (buffer: ArrayBuffer): string =>
  [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

const base64 = (bytes: Uint8Array): string => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

/**
 * `AttachmentApi` in memory, for a program's page tests and screens without main: the same rules
 * as the real module (types, size and count limits, reuse of a content, locks, the bin,
 * versions, the optimistic lock), the same `AttachmentError` codes and sentences and data's
 * `VERSION_CONFLICT`, a thumbnail for every image (the image itself) and none for other files.
 * Ids are UUIDv7s and times ISO 8601 instants. No Node, so it runs in jsdom.
 */
const createMemoryAttachmentApi = ({
  picks = () => [],
  scans: scanFiles,
  limits: limitOptions,
  now = () => Date.now(),
}: MemoryAttachmentApiOptions = {}): MemoryAttachmentApi => {
  const limits = resolveLimits(limitOptions);
  const errors = ATTACHMENT_TEXTS.errors;
  const documents = new Map<string, AttachmentDocument>();
  const versions = new Map<string, AttachmentVersion[]>();
  // The highest number each document gave: a removed version's number is never given again.
  const lastNo = new Map<string, number>();
  const contents = new Map<string, { bytes: Uint8Array; mime: string }>();
  const inbox = new Map((scanFiles ?? []).map((file) => [file.name, file]));
  const calls: [string, unknown][] = [];
  const opened: string[] = [];
  const saved: string[] = [];
  const time = (): string => toInstant(now());

  const log = (name: string, input: unknown): void => {
    calls.push([name, input]);
  };

  const require = (documentId: string): AttachmentDocument => {
    const document = documents.get(documentId);
    if (document === undefined)
      throw new DataError(DATA_TEXTS.store.notFound, "NOT_FOUND");
    return document;
  };

  /** The document, checked to be at the version the caller read. */
  const current = ({
    documentId,
    version,
  }: DocumentRef): AttachmentDocument => {
    const document = require(documentId);
    if (document.version !== version)
      throw new DataError(
        DATA_TEXTS.store.versionConflict,
        "VERSION_CONFLICT",
        {
          details: { currentVersion: document.version },
        }
      );
    return document;
  };

  const writable = (ref: DocumentRef): AttachmentDocument => {
    const document = current(ref);
    if (document.deletedAt !== null)
      throw attachmentError(errors.deleted, "deleted");
    if (document.locked) throw attachmentError(errors.locked, "locked");
    return document;
  };

  /** Stores a change: the next version, now as its time. */
  const save = (document: AttachmentDocument): AttachmentDocument => {
    const list = versions.get(document.id) as AttachmentVersion[];
    const stored = {
      ...document,
      version: document.version + 1,
      updatedAt: time(),
      versionCount: list.length,
    };
    documents.set(document.id, stored);
    return stored;
  };

  const keyOf = (entity: EntityRef): { type: string; id: string } =>
    parseEntity(entity, "entity");

  /** Checks and "stores" a file, as the service does. */
  const store = async (
    file: BytesFile,
    documentId: DocumentId,
    no: number,
    source: VersionSource
  ): Promise<AttachmentVersion> => {
    const fileName = safeFileName(file.name);
    if (file.bytes.length === 0)
      throw attachmentError(errors.emptyFile(fileName), "emptyFile");
    if (file.bytes.length > limits.maxFileBytes)
      throw attachmentError(
        errors.tooLarge(fileName, formatBytes(limits.maxFileBytes)),
        "tooLarge"
      );
    const resolved = resolveFileType(
      fileName,
      file.bytes.subarray(0, SIGNATURE_BYTES)
    );
    if (!resolved.ok)
      throw resolved.reason === "blocked"
        ? attachmentError(errors.blockedType(fileName), "blockedType")
        : attachmentError(errors.typeNotAllowed(fileName), "typeNotAllowed");
    if (!limits.allowedKinds.includes(resolved.type.kind))
      throw attachmentError(errors.typeNotAllowed(fileName), "typeNotAllowed");
    const hash = toHex(
      await crypto.subtle.digest("SHA-256", Uint8Array.from(file.bytes))
    );
    contents.set(hash, { bytes: file.bytes, mime: resolved.type.mime });
    const isImage = resolved.type.kind === "image";
    return {
      id: newId<"attachment.version">() as VersionId,
      documentId,
      no,
      hash,
      storedName: storedFileName(hash, resolved.type.extension),
      fileName,
      size: file.bytes.length,
      mime: resolved.type.mime,
      extension: resolved.type.extension,
      kind: resolved.type.kind,
      width: null,
      height: null,
      thumbnail: isImage ? thumbnailFileName(hash) : null,
      note: "",
      source,
      capturedAt: null,
      createdAt: time(),
      createdBy: null,
    };
  };

  const inUse = (entity: { type: string; id: string }): AttachmentDocument[] =>
    [...documents.values()]
      .filter(
        (document) =>
          document.entityType === entity.type &&
          document.entityId === entity.id &&
          document.deletedAt === null
      )
      .sort((a, b) => b.id.localeCompare(a.id));

  const attachOne = async (
    entity: { type: string; id: string },
    file: BytesFile,
    category: string,
    source: VersionSource,
    labels: Labels
  ): Promise<AttachOutcome> => {
    const id = newId<"attachment.document">() as DocumentId;
    try {
      const version = await store(file, id, 1, source);
      const existing = inUse(entity).find(
        (document) => document.current?.hash === version.hash
      );
      if (existing !== undefined)
        return { status: "existing", document: existing };
      const limit = limits.maxDocumentsPerEntity;
      if (limit > 0 && inUse(entity).length >= limit)
        throw attachmentError(errors.tooMany(limit), "tooMany");
      const deduplicated = [...versions.values()].some((list) =>
        list.some((candidate) => candidate.hash === version.hash)
      );
      versions.set(id, [version]);
      const document = save({
        id,
        version: 0,
        entityType: entity.type,
        entityId: entity.id,
        title: titleFromFileName(version.fileName),
        category,
        note: "",
        locked: false,
        expiresOn: null,
        ...labels,
        number: "",
        issuedOn: null,
        takenOn: null,
        registry: null,
        versionCount: 1,
        current: version,
        createdAt: version.createdAt,
        updatedAt: version.createdAt,
        createdBy: null,
        deletedAt: null,
      });
      return { status: "added", document, deduplicated };
    } catch (error) {
      const failure = error as ServiceError;
      return {
        status: "rejected",
        fileName: safeFileName(file.name),
        code: failure.code,
        reason: refusalOf(failure),
        message: failure.message,
      };
    }
  };

  const attachAll = async (
    entity: EntityRef,
    files: readonly BytesFile[],
    category = "",
    source: VersionSource = "file",
    { tag, angle }: { tag?: string; angle?: string } = {}
  ): Promise<AttachOutcome[]> => {
    const key = keyOf(entity);
    const labels: Labels = {
      tag: parseTag(tag ?? "", "tag"),
      angle: parseText(angle ?? "", "angle", { max: MAX_ANGLE }),
    };
    const outcomes: AttachOutcome[] = [];
    for (const file of files)
      outcomes.push(await attachOne(key, file, category, source, labels));
    return outcomes;
  };

  const addVersion = async (
    ref: DocumentRef,
    file: BytesFile
  ): Promise<AttachOutcome> => {
    try {
      const document = writable(ref);
      const list = versions.get(document.id) as AttachmentVersion[];
      const no =
        (lastNo.get(document.id) ??
          Math.max(0, ...list.map((version) => version.no))) + 1;
      lastNo.set(document.id, no);
      const version = await store(file, document.id, no, "file");
      list.push(version);
      return {
        status: "added",
        document: save({ ...document, current: version }),
        deduplicated: false,
      };
    } catch (error) {
      const failure = error as ServiceError;
      return {
        status: "rejected",
        fileName: safeFileName(file.name),
        code: failure.code,
        reason: refusalOf(failure),
        message: failure.message,
      };
    }
  };

  const versionOf = (documentId: string, no?: number): AttachmentVersion => {
    const document = require(documentId);
    if (document.current === null)
      throw attachmentError(errors.noFile, "noFile");
    if (no === undefined) return document.current;
    const version = versions
      .get(documentId)
      ?.find((candidate) => candidate.no === no);
    if (version === undefined)
      throw new DataError(DATA_TEXTS.store.notFound, "NOT_FOUND");
    return version;
  };

  const dataUrlOf = (hash: string): string | null => {
    const content = contents.get(hash);
    return content === undefined || !VIEWABLE_IMAGE_MIMES.has(content.mime)
      ? null
      : `data:${content.mime};base64,${base64(content.bytes)}`;
  };

  const api: MemoryAttachmentApi = {
    calls,
    opened,
    saved,
    list: async (entity) => {
      log("list", entity);
      return inUse(keyOf(entity));
    },
    versions: async (documentId) => {
      log("versions", documentId);
      require(documentId);
      return [...(versions.get(documentId) as AttachmentVersion[])].sort(
        (a, b) => b.no - a.no
      );
    },
    thumbnails: async (hashes) => {
      log("thumbnails", hashes);
      return Object.fromEntries(hashes.map((hash) => [hash, dataUrlOf(hash)]));
    },
    preview: async ({ documentId, no }) => {
      log("preview", { documentId, no });
      const version = versionOf(documentId, no);
      const image = version.kind === "image" ? dataUrlOf(version.hash) : null;
      return {
        documentId,
        no: version.no,
        fileName: version.fileName,
        kind: version.kind,
        mime: version.mime,
        size: version.size,
        width: version.width,
        height: version.height,
        image,
        thumbnail: image,
      };
    },
    pick: async ({ entity, purpose, category, tag, angle }) => {
      log("pick", { entity, purpose, category });
      return attachAll(
        entity,
        await picks(),
        category,
        purpose === "scan" ? "scan" : "file",
        { tag, angle }
      );
    },
    attachBytes: async ({ entity, files, category, source, tag, angle }) => {
      log("attachBytes", { entity, count: files.length, category, source });
      return attachAll(entity, files, category, source, { tag, angle });
    },
    create: async ({ entity, ...details }) => {
      log("create", { entity, ...details });
      const key = keyOf(entity);
      const { title, ...rest } = parsePatch(details, "create");
      const limit = limits.maxDocumentsPerEntity;
      if (limit > 0 && inUse(key).length >= limit)
        throw attachmentError(errors.tooMany(limit), "tooMany");
      const id = newId<"attachment.document">() as DocumentId;
      const at = time();
      versions.set(id, []);
      return save({
        id,
        version: 0,
        entityType: key.type,
        entityId: key.id,
        title: parseText(title, "create.title", {
          max: MAX_TITLE,
          required: true,
        }),
        category: "",
        note: "",
        locked: false,
        expiresOn: null,
        tag: "",
        angle: "",
        number: "",
        issuedOn: null,
        takenOn: null,
        ...rest,
        registry: null,
        versionCount: 0,
        current: null,
        createdAt: at,
        updatedAt: at,
        createdBy: null,
        deletedAt: null,
      });
    },
    pickVersion: async ({ documentId, version }) => {
      log("pickVersion", { documentId, version });
      const [file] = await picks();
      return file === undefined
        ? null
        : addVersion({ documentId, version }, file);
    },
    addVersionBytes: async ({ documentId, version, file }) => {
      log("addVersionBytes", { documentId, version });
      return addVersion({ documentId, version }, file);
    },
    update: async ({ documentId, version, patch }) => {
      log("update", { documentId, version, patch });
      const document = writable({ documentId, version });
      const checked = parsePatch(patch, "patch");
      return save({
        ...document,
        ...checked,
        expiresOn:
          checked.expiresOn === undefined
            ? document.expiresOn
            : checked.expiresOn,
      });
    },
    setLocked: async ({ documentId, version, locked }) => {
      log("setLocked", { documentId, version, locked });
      const document = current({ documentId, version });
      if (document.deletedAt !== null)
        throw attachmentError(errors.deleted, "deleted");
      return save({ ...document, locked });
    },
    setCurrentVersion: async ({ documentId, version, no }) => {
      log("setCurrentVersion", { documentId, version, no });
      const document = writable({ documentId, version });
      return save({ ...document, current: versionOf(documentId, no) });
    },
    deleteVersion: async ({ documentId, version, no }) => {
      log("deleteVersion", { documentId, version, no });
      const document = writable({ documentId, version });
      versionOf(documentId, no);
      if (document.current?.no === no)
        throw attachmentError(errors.currentVersion, "currentVersion");
      versions.set(
        documentId,
        (versions.get(documentId) as AttachmentVersion[]).filter(
          (candidate) => candidate.no !== no
        )
      );
      // A change of the document, as in the store: its version goes up.
      return save(document);
    },
    remove: async ({ documentId, version }) => {
      log("remove", { documentId, version });
      const document = require(documentId);
      if (document.locked) throw attachmentError(errors.locked, "locked");
      if (document.deletedAt !== null) return document;
      return save({ ...current({ documentId, version }), deletedAt: time() });
    },
    restore: async ({ documentId, version }) => {
      log("restore", { documentId, version });
      const document = require(documentId);
      if (document.deletedAt === null) return document;
      return save({ ...current({ documentId, version }), deletedAt: null });
    },
    open: async ({ documentId, no }) => {
      log("open", { documentId, no });
      versionOf(documentId, no);
      opened.push(documentId);
    },
    saveAs: async ({ documentId, no }) => {
      log("saveAs", { documentId, no });
      versionOf(documentId, no);
      saved.push(documentId);
      return true;
    },
  };

  if (scanFiles !== undefined) {
    api.scans = {
      list: async () => {
        log("scans.list", undefined);
        const at = time();
        return [...inbox.values()].map((file): ScanFile => {
          const resolved = resolveFileType(
            file.name,
            file.bytes.subarray(0, SIGNATURE_BYTES)
          );
          return {
            id: file.name,
            size: file.bytes.length,
            modifiedAt: at,
            kind: resolved.ok ? resolved.type.kind : "image",
          };
        });
      },
      attach: async ({ entity, ids, category, tag, angle }) => {
        log("scans.attach", { entity, ids, category });
        const files = ids.map((id) => {
          const file = inbox.get(id);
          if (file === undefined)
            throw new DataError(DATA_TEXTS.store.notFound, "NOT_FOUND");
          return file;
        });
        const outcomes = await attachAll(entity, files, category, "scan", {
          tag,
          angle,
        });
        outcomes.forEach((outcome, index) => {
          if (outcome.status !== "rejected") inbox.delete(ids[index] as string);
        });
        return outcomes;
      },
      dismiss: async (id) => {
        log("scans.dismiss", id);
        inbox.delete(id);
      },
    };
  }
  return api;
};

export type { MemoryAttachmentApi, MemoryAttachmentApiOptions };
export { createMemoryAttachmentApi };
