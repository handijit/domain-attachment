import { randomUUID } from "node:crypto";
import {
  chmod,
  mkdir,
  open,
  readdir,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { basename, join } from "node:path";

import { formatBytes, mergeTexts } from "@handijitcom/app-kit";
import { isServiceError } from "@handijitcom/data";
import {
  BLOCKED_EXTENSIONS,
  ATTACHMENT_TEXTS,
  attachmentError,
  refusalOf,
  E_DOCUMENT_CATEGORY,
  extensionOf,
  hasFile,
  isContentHash,
  looksLikePdf,
  looksLikeXml,
  MAX_ANGLE,
  MAX_CATEGORY,
  parseEntity,
  parseId,
  parseNo,
  parseEttn,
  parseRef,
  parseTag,
  parseText,
  readExifDate,
  resolveFileType,
  resolveLimits,
  safeFileName,
  SIGNATURE_BYTES,
  uniqueFileNames,
  VIEWABLE_IMAGE_MIMES,
  withExtension,
} from "@handijitcom/domain-attachment";
import type {
  VersionRef,
  AttachOptions,
  AttachOutcome,
  BytesFile,
  DocumentDetails,
  DocumentPatch,
  DocumentRef,
  DocumentWithFile,
  AttachmentDocument,
  AttachmentLimits,
  AttachmentPreview,
  AttachmentRecordsLike,
  AttachmentTextsOverrides,
  AttachmentVersion,
  EntityRef,
  FileType,
  ImageCodec,
  StoredFile,
  VersionSource,
} from "@handijitcom/domain-attachment";

import type { CopyReport } from "./file-mirror";
import type { FileStore, PutResult } from "./file-store";

type AttachmentServiceOptions = {
  /** The records: `createAttachmentStore(db)` in the same process, `createRecordsOverData` in main. */
  records: AttachmentRecordsLike;
  /** The files folder (`createFileStore`). */
  files: FileStore;
  /** Thumbnails, photo shrinking and image sizes; without it attachments still work, plainer. */
  codec?: ImageCodec;
  limits?: Partial<AttachmentLimits>;
  /**
   * Where read-only copies are made for the OS's program to open (a folder of the program's
   * own, such as `<userData>/acilan-belgeler`); `clearOpenCopies` empties it.
   */
  openDirectory: string;
  /**
   * The company's IANA time zone (`data_company.time_zone`), in which a photo's EXIF time
   * without an offset is read before it is stored as UTC. Default `Europe/Istanbul`.
   */
  timeZone?: string;
  /** The clock in milliseconds; default `Date.now()`. */
  now?: () => number;
  texts?: AttachmentTextsOverrides;
};

/** Options of every attach call. */
type AttachInput = AttachOptions & {
  /** What happens when the record already has this content: `reuse` (default) or `allow`. */
  duplicates?: "reuse" | "allow";
};

/** A file taken in without a document (`intake`): from disk or as bytes. */
type IntakeInput =
  | { path: string; source?: VersionSource }
  | { file: BytesFile; source?: VersionSource };

/** A file already in the files folder attached to a record (`attachStored`). */
type AttachStoredInput = AttachInput & {
  entity: EntityRef;
  /** The stored file's SHA-256 (what `intake` answered). */
  hash: string;
  /** The name the document's version goes by; default `<first 12 of the hash>.<extension>`. */
  fileName?: string;
};

/** What `cleanup` takes. */
type CleanupOptions = {
  /** How long an unreferenced file is kept after it was last stored; default a day. */
  graceMs?: number;
  /**
   * Stored files kept whatever their age (at most 10 000 hashes): the ones taken in with
   * `intake` that the program still holds for a record not saved yet.
   */
  keep?: readonly string[];
};

/** An outgoing letter numbered by the registry and its file (`issueOutgoing`). */
type IssueOutgoingInput = {
  entity: EntityRef;
  /** The registry day, `YYYY-MM-DD`. */
  on: string;
  /**
   * Makes the file with the number it carries (the letter's PDF with its `sayı`); called again
   * with the new number when another entry took the announced one meanwhile.
   */
  render: (no: string) => BytesFile | Promise<BytesFile>;
  title?: string;
  category?: string;
  note?: string;
  tag?: string;
  /** How many numbers are tried before `registryNoTaken` is thrown; default 3. */
  attempts?: number;
};

/** An e-document's files for the local archive (catalog Ç40). */
type EDocumentArchiveInput = {
  /** The e-document's record in its owner (`@handijitcom/connect-e-document`'s sent or received one). */
  entity: EntityRef;
  /** Its ETTN, the UUID GİB knows it by, in any case; titles and names use it in upper case. */
  ettn: string;
  /** `incoming`: received through the integrator; `outgoing`: written here and sent. */
  direction: "incoming" | "outgoing";
  /** The UBL-TR XML exactly as it was sent or received. */
  xml: Uint8Array;
  /** Its PDF view, when one was made. */
  pdf?: Uint8Array;
};

/** The archived documents of an e-document, locked. */
type EDocumentArchive = {
  xml: AttachmentDocument;
  pdf: AttachmentDocument | null;
};

/** What `cleanup` did. */
type CleanupReport = {
  /** Files (and thumbnails) removed from the folder. */
  removedFiles: number;
  freedBytes: number;
};

/** What `verify` found. */
type VerifyReport = {
  checked: number;
  /** Stored names the records refer to that are not in the folder. */
  missing: string[];
  /** Stored files whose bytes no longer match their hash. */
  damaged: string[];
};

/** A record's attachment prepared for a printed document. */
type PrintableAttachment = {
  document: AttachmentDocument;
  /** A `data:` URL of the image, shrunk for print; null for a file that is not an image. */
  image: string | null;
};

/** A file to put into a zip (`@handijitcom/data/node`'s `writeArchive` takes these as they are). */
type ArchiveFile = { name: string; path: string };

/** A file to put into a zip with its content (`archiveData`). */
type ArchiveData = { name: string; data: Uint8Array };

/** A source being attached: from disk or from the page. */
type Source =
  | { from: "path"; path: string; fileName: string }
  | { from: "bytes"; bytes: Uint8Array; fileName: string };

/** A source stored in the folder and recorded. */
type Stored = { put: PutResult; file: StoredFile; capturedAt: string | null };

/** The module's service (`createAttachmentService`). */
type AttachmentService = {
  /** The limits in effect. */
  readonly limits: AttachmentLimits;
  /** Attaches files from disk (what a file dialog or the scan inbox gave) to a record. */
  attachFiles: (
    input: AttachInput & { entity: EntityRef; paths: readonly string[] }
  ) => Promise<AttachOutcome[]>;
  /** Attaches files the page handed over as bytes (dropped, pasted, photographed). */
  attachBytes: (
    input: AttachInput & { entity: EntityRef; files: readonly BytesFile[] }
  ) => Promise<AttachOutcome[]>;
  /**
   * Writes down a document whose file is not there yet: its expiry day is watched and its number
   * found like any other's, and a new version is its first file. Refused when the record holds as
   * many documents as it may.
   */
  create: (
    input: DocumentDetails & { entity: EntityRef }
  ) => Promise<AttachmentDocument>;
  /** Adds a new version to a document from a file on disk (`version`: the one the caller read). */
  addVersionFromFile: (
    input: DocumentRef & {
      path: string;
      source?: VersionSource;
      note?: string;
    }
  ) => Promise<AttachOutcome>;
  /** Adds a new version to a document from bytes. */
  addVersionFromBytes: (
    input: DocumentRef & {
      file: BytesFile;
      source?: VersionSource;
      note?: string;
    }
  ) => Promise<AttachOutcome>;
  list: (entity: EntityRef) => Promise<AttachmentDocument[]>;
  versions: (documentId: string) => Promise<AttachmentVersion[]>;
  get: (documentId: string) => Promise<AttachmentDocument | null>;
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
  copy: (input: {
    from: EntityRef;
    to: EntityRef;
  }) => Promise<AttachmentDocument[]>;
  /** Thumbnails by content hash as `data:` URLs (drawn now when missing and a codec is set). */
  thumbnails: (
    hashes: readonly string[]
  ) => Promise<Record<string, string | null>>;
  /** What the viewer draws for a version (the current one unless `no` is given). */
  preview: (input: VersionRef) => Promise<AttachmentPreview>;
  /** A read-only copy of a version under its title, for `shell.openPath`. */
  openCopy: (input: VersionRef) => Promise<string>;
  /** Removes the read-only copies `openCopy` made (call it at start-up and on quit). */
  clearOpenCopies: () => Promise<number>;
  /** Saves a copy of a version to `path` (what a save dialog answered). */
  saveCopy: (input: VersionRef & { path: string }) => Promise<void>;
  /** The name a saved copy is offered under (the save dialog's default). */
  suggestedName: (input: VersionRef) => Promise<string>;
  /** Copies the current versions of documents into a folder under their titles. */
  exportTo: (input: {
    directory: string;
    documentIds: readonly string[];
  }) => Promise<string[]>;
  /** Every document in use as files of a zip (`<prefix><type>/<id>/<title>.<ext>`). */
  archiveEntries: (options?: { prefix?: string }) => Promise<ArchiveFile[]>;
  /**
   * The same files with their contents in memory (1.5): what an encrypted store gives for a zip,
   * where `archiveEntries` refuses since the files on the disk are encrypted.
   */
  archiveData: (options?: { prefix?: string }) => Promise<ArchiveData[]>;
  /** A record's attachments for a printed document, images shrunk to `maxSide`. */
  printables: (input: {
    entity: EntityRef;
    maxSide?: number;
  }) => Promise<PrintableAttachment[]>;
  /**
   * Keeps an e-document's XML (and PDF) as locked documents of its record under the type
   * `E_DOCUMENT_CATEGORY` (the local e-document archive, catalog Ç40). Called again with the
   * same files it answers the same documents.
   */
  archiveEDocument: (input: EDocumentArchiveInput) => Promise<EDocumentArchive>;
  /** Forgets unreferenced files and removes them from the folder; the bin is kept. */
  cleanup: (options?: CleanupOptions) => Promise<CleanupReport>;
  /** Checks that every recorded file is in the folder and still matches its hash. */
  verify: () => Promise<VerifyReport>;
  /**
   * Stores a file in the folder and records it without a document (a scan or a file read
   * before the record it belongs to is known): answers the stored file, whose hash
   * `attachStored`, the records' `setExtractedText` and a record's own column take. `cleanup`
   * keeps it for its grace time from this call (the same content taken in again counts anew)
   * and always while its hash is in `cleanup`'s `keep`; a file still unattached after that is
   * forgotten. Refusals (type, size, an unreadable file) are thrown as `AttachmentError`.
   */
  intake: (input: IntakeInput) => Promise<StoredFile>;
  /** Attaches a file already stored (`intake`) to a record, as `attachBytes` attaches one. */
  attachStored: (input: AttachStoredInput) => Promise<AttachOutcome>;
  /**
   * Issues an outgoing letter: asks the registry for the next number (`nextRegistryNo`), has
   * `render` make the file carrying it, stores it and records the document with its registry
   * entry in one write (`registry.expectedNo`), so the number and the file never part and the
   * series keeps no gap. If another entry took the number meanwhile, it renders again with the
   * new one. The file is kept whatever the program's allowed kinds (`generated`); a refusal is
   * thrown (`AttachmentError`).
   */
  issueOutgoing: (input: IssueOutgoingInput) => Promise<AttachmentDocument>;
  /**
   * The incremental attachment backup: copies into `directory` (another disk, a network
   * folder) every stored file and thumbnail the records name that it lacks, each checked
   * against its hash on arrival (`copyStoredFiles`). Names the records no longer use stay.
   */
  mirrorFiles: (input: { directory: string }) => Promise<CopyReport>;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const SOURCES: ReadonlySet<string> = new Set<VersionSource>([
  "file",
  "scan",
  "camera",
  "paste",
  "import",
  "generated",
]);
const MAX_THUMBNAILS = 200;
const PRINT_SIDE = 1200;

const dataUrl = (mime: string, bytes: Uint8Array): string =>
  `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;

const readHead = async (path: string): Promise<Uint8Array> => {
  const handle = await open(path, "r");
  try {
    const head = new Uint8Array(SIGNATURE_BYTES);
    const { bytesRead } = await handle.read(head, 0, SIGNATURE_BYTES, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};

/**
 * The module in main (or wherever the files folder lives): attaching files from disk or from the
 * page, versions, thumbnails and previews, read-only copies for the OS's program, export, the
 * files of a zip, print images, cleanup of what nothing refers to and an integrity check.
 *
 * A file the limits or the type rules refuse becomes a `rejected` outcome with a sentence for
 * the user; a failure of the disk or the data process is thrown as it is.
 */
const createAttachmentService = ({
  records,
  files,
  codec,
  limits: limitOptions,
  openDirectory,
  timeZone = "Europe/Istanbul",
  now = () => Date.now(),
  texts: overrides,
}: AttachmentServiceOptions): AttachmentService => {
  if (typeof openDirectory !== "string" || openDirectory === "") {
    throw new TypeError(
      "createAttachmentService: openDirectory must be a folder for read-only copies"
    );
  }
  const limits = resolveLimits(limitOptions);
  const texts = mergeTexts(ATTACHMENT_TEXTS, overrides);
  const { errors } = texts;
  const allowed = new Set(limits.allowedKinds);
  const maxSize = (): string => formatBytes(limits.maxFileBytes);

  /** A refusal (the module's, or data's stale version) as the outcome of one file; else thrown. */
  const reject = (fileName: string, error: unknown): AttachOutcome => {
    if (!isServiceError(error)) throw error;
    return {
      status: "rejected",
      fileName,
      code: error.code,
      reason: refusalOf(error),
      message: error.message,
    };
  };

  /**
   * The type a source is stored as, or the reason it is refused. `anyKind`: the program's
   * allowed kinds do not apply (an archive the law asks for, not a user's attachment).
   */
  const typeOf = (
    fileName: string,
    head: Uint8Array,
    anyKind: boolean
  ): FileType => {
    const resolved = resolveFileType(fileName, head);
    if (!resolved.ok) {
      throw resolved.reason === "blocked"
        ? attachmentError(errors.blockedType(fileName), "blockedType")
        : attachmentError(errors.typeNotAllowed(fileName), "typeNotAllowed");
    }
    if (!anyKind && !allowed.has(resolved.type.kind))
      throw attachmentError(errors.typeNotAllowed(fileName), "typeNotAllowed");
    return resolved.type;
  };

  const checkSize = (fileName: string, size: number): void => {
    if (size === 0)
      throw attachmentError(errors.emptyFile(fileName), "emptyFile");
    if (size > limits.maxFileBytes)
      throw attachmentError(errors.tooLarge(fileName, maxSize()), "tooLarge");
  };

  /** A large JPEG photo shrunk to the limit when that makes it smaller; scans are kept whole. */
  const optimise = (
    bytes: Uint8Array,
    type: FileType,
    source: VersionSource
  ): Uint8Array => {
    if (
      codec === undefined ||
      limits.imageMaxSide === 0 ||
      type.extension !== "jpg" ||
      source === "scan"
    )
      return bytes;
    const size = codec.inspect(bytes);
    if (
      size === null ||
      Math.max(size.width, size.height) <= limits.imageMaxSide
    )
      return bytes;
    const shrunk = codec.toJpeg(bytes, {
      maxSide: limits.imageMaxSide,
      quality: limits.imageQuality,
    });
    return shrunk !== null && shrunk.length < bytes.length ? shrunk : bytes;
  };

  const thumbnailOf = async (file: StoredFile): Promise<string | null> => {
    if (codec === undefined || (file.kind !== "image" && file.kind !== "pdf"))
      return null;
    try {
      if (files.isEncrypted) {
        // The OS thumbnailer reads a plain file and keeps what it drew in a cache of its own, so an
        // encrypted store draws from memory; a PDF has no thumbnail there.
        if (file.kind === "pdf") return null;
        const drawn = codec.toJpeg(await files.read(file.storedName), {
          maxSide: limits.thumbnailSide,
          quality: limits.imageQuality,
        });
        return drawn === null
          ? null
          : await files.writeThumbnail(file.hash, drawn);
      }
      const bytes = await codec.thumbnail(
        files.pathOf(file.storedName),
        limits.thumbnailSide
      );
      return bytes === null || bytes.length === 0
        ? null
        : await files.writeThumbnail(file.hash, bytes);
    } catch {
      // A thumbnail is a convenience: a codec or OS that cannot draw one leaves it out.
      return null;
    }
  };

  /** Stores a source in the folder and records its file, with a thumbnail when one is drawn. */
  const store = async (
    source: Source,
    origin: VersionSource,
    { anyKind = false }: { anyKind?: boolean } = {}
  ): Promise<Stored> => {
    const { fileName } = source;
    let head: Uint8Array;
    let size: number;
    if (source.from === "bytes") {
      head = source.bytes.subarray(0, SIGNATURE_BYTES);
      size = source.bytes.length;
    } else {
      try {
        const info = await stat(source.path);
        if (!info.isFile()) throw new Error("not a file");
        size = info.size;
        head = await readHead(source.path);
      } catch {
        throw attachmentError(errors.unreadable(fileName), "unreadable");
      }
    }
    checkSize(fileName, size);
    const type = typeOf(fileName, head, anyKind);
    let put: PutResult;
    let pixels: { width: number; height: number } | null = null;
    let capturedAt: string | null = null;
    if (source.from === "bytes" || type.kind === "image") {
      let bytes: Uint8Array;
      if (source.from === "bytes") bytes = source.bytes;
      else {
        try {
          bytes = await readFile(source.path);
        } catch {
          throw attachmentError(errors.unreadable(fileName), "unreadable");
        }
      }
      checkSize(fileName, bytes.length);
      capturedAt = readExifDate(bytes, { timeZone });
      const kept = optimise(bytes, type, origin);
      pixels =
        type.kind === "image" && codec !== undefined
          ? codec.inspect(kept)
          : null;
      put = await files.putBytes(kept, type.extension);
    } else {
      let streamed: PutResult | null;
      try {
        streamed = await files.putFile(source.path, type.extension, {
          maxBytes: limits.maxFileBytes,
        });
      } catch {
        throw attachmentError(errors.unreadable(fileName), "unreadable");
      }
      if (streamed === null)
        throw attachmentError(errors.tooLarge(fileName, maxSize()), "tooLarge");
      put = streamed;
    }
    const known = await records.findFile(put.hash);
    const base: StoredFile = {
      hash: put.hash,
      storedName: known?.storedName ?? put.storedName,
      size: put.size,
      mime: type.mime,
      extension: known?.extension ?? type.extension,
      kind: known?.kind ?? type.kind,
      width: pixels?.width ?? null,
      height: pixels?.height ?? null,
      thumbnail: known?.thumbnail ?? null,
    };
    const thumbnail =
      base.thumbnail !== null && (await files.has(base.thumbnail))
        ? base.thumbnail
        : await thumbnailOf(base);
    // A thumbnail's name follows from the hash, so the row ends up naming this one.
    const file = await records.putFile({ ...base, thumbnail });
    return { put, file, capturedAt };
  };

  /** Attaches a recorded file to a record (or answers the record's document holding it). */
  const attachHash = async (
    entity: EntityRef,
    file: { hash: string; created: boolean; fileName: string },
    capturedAt: string | null,
    {
      category,
      source: origin = "file",
      duplicates = "reuse",
      tag,
      angle,
    }: AttachInput
  ): Promise<AttachOutcome> => {
    if (duplicates === "reuse") {
      const existing = await records.findByContent({ entity, hash: file.hash });
      if (existing !== null) return { status: "existing", document: existing };
    }
    const document = await records.createDocument({
      entity,
      ...(category === undefined ? {} : { category }),
      ...(tag === undefined ? {} : { tag }),
      ...(angle === undefined ? {} : { angle }),
      file: {
        hash: file.hash,
        fileName: file.fileName,
        source: origin,
        capturedAt,
      },
      maxDocuments: limits.maxDocumentsPerEntity,
    });
    return { status: "added", document, deduplicated: !file.created };
  };

  const attachOne = async (
    entity: EntityRef,
    source: Source,
    options: AttachInput
  ): Promise<AttachOutcome> => {
    try {
      const { put, capturedAt } = await store(source, options.source ?? "file");
      return await attachHash(
        entity,
        { hash: put.hash, created: put.created, fileName: source.fileName },
        capturedAt,
        options
      );
    } catch (error) {
      return reject(source.fileName, error);
    }
  };

  const fromPath = (path: string): Source => {
    if (typeof path !== "string" || path === "")
      throw new TypeError(
        "createAttachmentService: a path must be a file's path"
      );
    return { from: "path", path, fileName: safeFileName(basename(path)) };
  };

  const fromBytes = (file: BytesFile): Source => {
    if (
      typeof file !== "object" ||
      file === null ||
      !(file.bytes instanceof Uint8Array) ||
      typeof file.name !== "string"
    )
      throw new TypeError(
        "createAttachmentService: a file must be { name, bytes }"
      );
    return {
      from: "bytes",
      bytes: file.bytes,
      fileName: safeFileName(file.name),
    };
  };

  /**
   * The options of an attach call, checked before any file is stored: a malformed category,
   * tag, angle, source or duplicates rule is the caller's mistake (`TypeError`) for the whole
   * call, wherever the records run, never a refusal of each file.
   */
  const checkOptions = (options: AttachInput, where: string): AttachInput => {
    const { category, tag, angle, source, duplicates } = options;
    if (category !== undefined)
      parseText(category, `${where}.category`, { max: MAX_CATEGORY });
    if (tag !== undefined) parseTag(tag, `${where}.tag`);
    if (angle !== undefined)
      parseText(angle, `${where}.angle`, { max: MAX_ANGLE });
    if (source !== undefined && !SOURCES.has(source))
      throw new TypeError(
        `${where}.source: expected one of ${[...SOURCES].join(", ")}`
      );
    if (
      duplicates !== undefined &&
      duplicates !== "reuse" &&
      duplicates !== "allow"
    )
      throw new TypeError(`${where}.duplicates: expected "reuse" or "allow"`);
    return options;
  };

  const attachMany = async (
    entity: EntityRef,
    sources: Source[],
    options: AttachInput
  ): Promise<AttachOutcome[]> => {
    const outcomes: AttachOutcome[] = [];
    // One at a time: the record's limit and the reuse of a content see the previous file.
    for (const source of sources)
      outcomes.push(await attachOne(entity, source, options));
    return outcomes;
  };

  const addVersion = async (
    ref: DocumentRef,
    source: Source,
    { source: origin = "file", note }: { source?: VersionSource; note?: string }
  ): Promise<AttachOutcome> => {
    try {
      const { put, capturedAt } = await store(source, origin);
      const document = await records.addVersion({
        ...ref,
        file: {
          hash: put.hash,
          fileName: source.fileName,
          source: origin,
          capturedAt,
          ...(note === undefined ? {} : { note }),
        },
      });
      return { status: "added", document, deduplicated: !put.created };
    } catch (error) {
      return reject(source.fileName, error);
    }
  };

  const requireDocument = async (
    documentId: string
  ): Promise<AttachmentDocument> => {
    const document = await records.getDocument(
      parseId(documentId, "documentId")
    );
    if (document === null) throw attachmentError(errors.notFound, "notFound");
    return document;
  };

  /** A version of a document: the one numbered `no`, else the current one. */
  const versionOf = async ({
    documentId,
    no,
  }: VersionRef): Promise<{
    document: AttachmentDocument;
    version: AttachmentVersion;
  }> => {
    const document = await requireDocument(documentId);
    if (document.current === null)
      throw attachmentError(errors.noFile, "noFile");
    if (no === undefined || no === document.current.no)
      return { document, version: document.current };
    const wanted = parseNo(no, "no");
    const version = (await records.listVersions(document.id)).find(
      (candidate) => candidate.no === wanted
    );
    if (version === undefined)
      throw attachmentError(errors.notFound, "notFound");
    return { document, version };
  };

  const requirePresent = async (storedName: string): Promise<void> => {
    if (!(await files.has(storedName)))
      throw attachmentError(errors.fileMissing, "fileMissing");
  };

  /** The name a copy of a version goes by outside the program: its title and extension. */
  const outsideName = (
    document: AttachmentDocument,
    version: AttachmentVersion
  ): string => withExtension(safeFileName(document.title), version.extension);

  const thumbnailUrl = async (file: StoredFile): Promise<string | null> => {
    let name = file.thumbnail;
    if (name === null || !(await files.has(name))) {
      if (!(await files.has(file.storedName))) return null;
      name = await thumbnailOf(file);
      if (name === null) return null;
      await records.setThumbnail({ hash: file.hash, thumbnail: name });
    }
    return dataUrl("image/jpeg", await files.read(name));
  };

  /** Those of the documents whose file is in the folder. */
  const withFiles = async (
    documents: readonly AttachmentDocument[]
  ): Promise<DocumentWithFile[]> => {
    const present: DocumentWithFile[] = [];
    for (const document of documents)
      if (hasFile(document) && (await files.has(document.current.storedName)))
        present.push(document);
    return present;
  };

  /**
   * A version's image as a `data:` URL: whole when a page can draw it and it is at most
   * `maxBytes`, else shrunk to `maxSide` by the codec, else whole if a page can draw it.
   */
  const imageUrl = async (
    version: AttachmentVersion,
    maxSide: number,
    maxBytes: number
  ): Promise<string | null> => {
    if (version.kind !== "image") return null;
    const bytes = await files.read(version.storedName);
    const drawable = VIEWABLE_IMAGE_MIMES.has(version.mime);
    if (drawable && version.size <= maxBytes)
      return dataUrl(version.mime, bytes);
    const shrunk =
      codec?.toJpeg(bytes, { maxSide, quality: limits.imageQuality }) ?? null;
    if (shrunk !== null) return dataUrl("image/jpeg", shrunk);
    return drawable ? dataUrl(version.mime, bytes) : null;
  };

  /** The present documents in use, named as a zip holds them. */
  const archiveNames = async ({
    prefix = "ekler/",
  }: { prefix?: string } = {}): Promise<
    { name: string; storedName: string }[]
  > => {
    const byFolder = new Map<string, AttachmentDocument[]>();
    for (let afterId: string | null = null; ;) {
      const page = await records.pageDocuments({ afterId });
      if (page.length === 0) break;
      for (const document of page) {
        const folder = `${prefix}${document.entityType}/${safeFileName(document.entityId.replace(/[\\/]/g, " "), "kayit")}/`;
        byFolder.set(folder, [...(byFolder.get(folder) ?? []), document]);
      }
      afterId = (page.at(-1) as AttachmentDocument).id;
    }
    const entries: { name: string; storedName: string }[] = [];
    for (const [folder, documents] of byFolder) {
      const present = await withFiles(documents);
      const names = uniqueFileNames(
        present.map((document) => outsideName(document, document.current))
      );
      present.forEach((document, index) => {
        entries.push({
          name: `${folder}${names[index] as string}`,
          storedName: document.current.storedName,
        });
      });
    }
    return entries;
  };

  return {
    /** The limits in effect. */
    limits,

    /** Attaches files from disk (what a file dialog or the scan inbox gave) to a record. */
    attachFiles: async ({
      entity,
      paths,
      ...options
    }: AttachInput & { entity: EntityRef; paths: readonly string[] }): Promise<
      AttachOutcome[]
    > => {
      const checked = parseEntity(entity, "attachFiles.entity");
      if (!Array.isArray(paths))
        throw new TypeError("attachFiles.paths: expected an array");
      return attachMany(
        checked,
        paths.map(fromPath),
        checkOptions(options, "attachFiles")
      );
    },

    /** Attaches files the page handed over as bytes (dropped, pasted, photographed). */
    attachBytes: async ({
      entity,
      files: given,
      ...options
    }: AttachInput & {
      entity: EntityRef;
      files: readonly BytesFile[];
    }): Promise<AttachOutcome[]> => {
      const checked = parseEntity(entity, "attachBytes.entity");
      if (!Array.isArray(given))
        throw new TypeError("attachBytes.files: expected an array");
      return attachMany(
        checked,
        given.map(fromBytes),
        checkOptions(options, "attachBytes")
      );
    },

    create: async ({
      entity,
      ...details
    }: DocumentDetails & {
      entity: EntityRef;
    }): Promise<AttachmentDocument> =>
      records.createDocument({
        ...details,
        entity,
        maxDocuments: limits.maxDocumentsPerEntity,
      }),

    /** Adds a new version to a document from a file on disk. */
    addVersionFromFile: async ({
      path,
      source,
      note,
      ...ref
    }: DocumentRef & {
      path: string;
      source?: VersionSource;
      note?: string;
    }): Promise<AttachOutcome> =>
      addVersion(parseRef(ref, "addVersionFromFile"), fromPath(path), {
        ...(source === undefined ? {} : { source }),
        ...(note === undefined ? {} : { note }),
      }),

    /** Adds a new version to a document from bytes. */
    addVersionFromBytes: async ({
      file,
      source,
      note,
      ...ref
    }: DocumentRef & {
      file: BytesFile;
      source?: VersionSource;
      note?: string;
    }): Promise<AttachOutcome> =>
      addVersion(parseRef(ref, "addVersionFromBytes"), fromBytes(file), {
        ...(source === undefined ? {} : { source }),
        ...(note === undefined ? {} : { note }),
      }),

    list: async (entity: EntityRef): Promise<AttachmentDocument[]> =>
      Promise.all(
        (await records.listDocuments({ entity })).map(async (document) =>
          document.current === null ||
          (await files.has(document.current.storedName))
            ? document
            : { ...document, fileProblem: errors.fileMissing }
        )
      ),
    versions: async (documentId: string): Promise<AttachmentVersion[]> =>
      records.listVersions(documentId),
    get: async (documentId: string): Promise<AttachmentDocument | null> =>
      records.getDocument(documentId),
    update: async (
      input: DocumentRef & { patch: DocumentPatch }
    ): Promise<AttachmentDocument> => records.updateDocument(input),
    setLocked: async (
      input: DocumentRef & { locked: boolean }
    ): Promise<AttachmentDocument> => records.setLocked(input),
    setCurrentVersion: async (
      input: DocumentRef & { no: number }
    ): Promise<AttachmentDocument> => records.setCurrentVersion(input),
    deleteVersion: async (
      input: DocumentRef & { no: number }
    ): Promise<AttachmentDocument> => records.deleteVersion(input),
    remove: async (input: DocumentRef): Promise<AttachmentDocument> =>
      records.removeDocument(input),
    restore: async (input: DocumentRef): Promise<AttachmentDocument> =>
      records.restoreDocument(input),
    copy: async (input: {
      from: EntityRef;
      to: EntityRef;
    }): Promise<AttachmentDocument[]> => records.copyDocuments(input),

    /** Thumbnails by content hash as `data:` URLs (drawn now when missing and a codec is set). */
    thumbnails: async (
      hashes: readonly string[]
    ): Promise<Record<string, string | null>> => {
      if (!Array.isArray(hashes) || hashes.length > MAX_THUMBNAILS)
        throw new TypeError(
          `thumbnails: expected at most ${String(MAX_THUMBNAILS)} hashes`
        );
      const result: Record<string, string | null> = {};
      for (const hash of new Set(hashes)) {
        if (!isContentHash(hash))
          throw new TypeError("thumbnails: expected SHA-256 hex digests");
        const file = await records.findFile(hash);
        result[hash] = file === null ? null : await thumbnailUrl(file);
      }
      return result;
    },

    /** What the viewer draws for a version (the current one unless `no` is given). */
    preview: async (ref: VersionRef): Promise<AttachmentPreview> => {
      const { document, version } = await versionOf(ref);
      await requirePresent(version.storedName);
      const file = (await records.findFile(version.hash)) as StoredFile;
      return {
        documentId: document.id,
        no: version.no,
        fileName: version.fileName,
        kind: version.kind,
        mime: version.mime,
        size: version.size,
        width: version.width,
        height: version.height,
        image: await imageUrl(
          version,
          limits.previewSide,
          limits.previewMaxBytes
        ),
        thumbnail: await thumbnailUrl(file),
      };
    },

    /**
     * A read-only copy of a version under its title, for `shell.openPath`: the stored file is
     * never handed out, so a program that saves over what it opened cannot change it. A type that
     * runs code is refused here too, not only when it is attached: a record may come from a
     * restored backup or an import.
     */
    openCopy: async (ref: VersionRef): Promise<string> => {
      const { document, version } = await versionOf(ref);
      const name = outsideName(document, version);
      if (
        [version.storedName, name].some((each) =>
          BLOCKED_EXTENSIONS.has(extensionOf(each))
        )
      )
        throw attachmentError(errors.openBlocked(name), "openBlocked");
      await requirePresent(version.storedName);
      const folder = join(openDirectory, randomUUID());
      await mkdir(folder, { recursive: true });
      const target = join(folder, name);
      await files.copyTo(version.storedName, target);
      await chmod(target, 0o444);
      return target;
    },

    /** Removes the read-only copies `openCopy` made (call it at start-up and on quit). */
    clearOpenCopies: async (): Promise<number> => {
      let removed = 0;
      let folders: string[];
      try {
        folders = await readdir(openDirectory);
      } catch {
        return 0;
      }
      for (const folder of folders) {
        const path = join(openDirectory, folder);
        try {
          // Windows will not delete a read-only file; give the write bit back first.
          for (const name of await readdir(path))
            await chmod(join(path, name), 0o644);
          await rm(path, { recursive: true, force: true });
          removed += 1;
        } catch {
          // Still open in another program: it goes next time.
        }
      }
      return removed;
    },

    /** Saves a copy of a version to `path` (what a save dialog answered). */
    saveCopy: async ({
      path,
      ...ref
    }: VersionRef & { path: string }): Promise<void> => {
      const { version } = await versionOf(ref);
      await requirePresent(version.storedName);
      await files.copyTo(version.storedName, path);
    },

    /** The name a saved copy is offered under (the save dialog's default). */
    suggestedName: async (ref: VersionRef): Promise<string> => {
      const { document, version } = await versionOf(ref);
      return outsideName(document, version);
    },

    /**
     * Copies the current versions of documents into a folder under their titles (names that
     * collide get " (2)"); answers the paths written. A document whose file is missing is
     * skipped.
     */
    exportTo: async ({
      directory,
      documentIds,
    }: {
      directory: string;
      documentIds: readonly string[];
    }): Promise<string[]> => {
      const documents: AttachmentDocument[] = [];
      for (const id of documentIds) documents.push(await requireDocument(id));
      const present = await withFiles(documents);
      const names = uniqueFileNames(
        present.map((document) => outsideName(document, document.current))
      );
      await mkdir(directory, { recursive: true });
      const written: string[] = [];
      for (const [index, document] of present.entries()) {
        const target = join(directory, names[index] as string);
        await files.copyTo(document.current.storedName, target);
        written.push(target);
      }
      return written;
    },

    /**
     * Every document in use as files of a zip, `<prefix><type>/<id>/<title>.<ext>` (default
     * prefix `ekler/`): hand them to `writeArchive` beside the tables of a full data export.
     * Files missing from the folder are left out.
     */
    archiveEntries: async (options): Promise<ArchiveFile[]> => {
      if (files.isEncrypted)
        throw new TypeError(
          "archiveEntries: the stored files are encrypted; take archiveData"
        );
      return (await archiveNames(options)).map(({ name, storedName }) => ({
        name,
        path: files.pathOf(storedName),
      }));
    },

    archiveData: async (options): Promise<ArchiveData[]> => {
      const entries: ArchiveData[] = [];
      for (const { name, storedName } of await archiveNames(options))
        entries.push({ name, data: await files.read(storedName) });
      return entries;
    },

    /** A record's attachments for a printed document, images shrunk to `maxSide` (1200). */
    printables: async ({
      entity,
      maxSide = PRINT_SIDE,
    }: {
      entity: EntityRef;
      maxSide?: number;
    }): Promise<PrintableAttachment[]> => {
      const printable: PrintableAttachment[] = [];
      for (const document of await records.listDocuments({ entity })) {
        const version = document.current;
        printable.push({
          document,
          image:
            version !== null && (await files.has(version.storedName))
              ? await imageUrl(version, maxSide, 0)
              : null,
        });
      }
      return printable;
    },

    /**
     * Keeps an e-document's XML (and PDF) as locked documents of its record (catalog Ç40): one
     * document each, titled with the ETTN, typed `E_DOCUMENT_CATEGORY`, whatever kinds the
     * program allows its users to attach and however many documents the record has. A content
     * the record already has is reused (and locked if it was not). Bytes that are not XML (or
     * PDF) are refused with `typeNotAllowed`, the size limit with `tooLarge`.
     */
    archiveEDocument: async (
      input: EDocumentArchiveInput
    ): Promise<EDocumentArchive> => {
      if (typeof input !== "object" || input === null)
        throw new TypeError(
          "archiveEDocument: expected { entity, ettn, direction, xml, pdf? }"
        );
      const entity = parseEntity(input.entity, "archiveEDocument.entity");
      const ettn = parseEttn(input.ettn);
      if (ettn === null)
        throw new TypeError("archiveEDocument.ettn: expected the ETTN, a UUID");
      if (input.direction !== "incoming" && input.direction !== "outgoing")
        throw new TypeError(
          'archiveEDocument.direction: expected "incoming" or "outgoing"'
        );
      if (!(input.xml instanceof Uint8Array))
        throw new TypeError("archiveEDocument.xml: expected bytes");
      if (input.pdf !== undefined && !(input.pdf instanceof Uint8Array))
        throw new TypeError("archiveEDocument.pdf: expected bytes or nothing");
      const origin: VersionSource =
        input.direction === "incoming" ? "import" : "generated";
      const parts: [Uint8Array, "xml" | "pdf"][] = [[input.xml, "xml"]];
      if (input.pdf !== undefined) parts.push([input.pdf, "pdf"]);
      // Every file is checked before any is kept: a refused PDF leaves no XML behind.
      for (const [bytes, extension] of parts) {
        const fileName = `${ettn}.${extension}`;
        checkSize(fileName, bytes.length);
        if (!(extension === "xml" ? looksLikeXml(bytes) : looksLikePdf(bytes)))
          throw attachmentError(
            errors.typeNotAllowed(fileName),
            "typeNotAllowed"
          );
      }
      const keep = async (
        bytes: Uint8Array,
        extension: "xml" | "pdf"
      ): Promise<AttachmentDocument> => {
        const fileName = `${ettn}.${extension}`;
        const { put } = await store(
          { from: "bytes", bytes, fileName },
          origin,
          { anyKind: true }
        );
        const document =
          (await records.findByContent({ entity, hash: put.hash })) ??
          (await records.createDocument({
            entity,
            title: ettn,
            category: E_DOCUMENT_CATEGORY,
            file: { hash: put.hash, fileName, source: origin },
          }));
        return document.locked
          ? document
          : records.setLocked({
              documentId: document.id,
              version: document.version,
              locked: true,
            });
      };
      const xml = await keep(input.xml, "xml");
      const pdf = input.pdf === undefined ? null : await keep(input.pdf, "pdf");
      return { xml, pdf };
    },

    /**
     * Forgets the files no version refers to and removes from the folder every stored file the
     * records do not name and that is older than `graceMs` (default a day, so a file being
     * attached right now is never taken; a content attached again counts as new). Other files
     * in the folder are not touched. The documents in the bin and their versions keep their
     * files: nothing is destroyed but by a disposal (data contract §9.1, §9.5;
     * `disposeDocument` of the records), whose contents the next cleanup frees.
     */
    cleanup: async ({
      graceMs = DAY_MS,
      keep,
    }: CleanupOptions = {}): Promise<CleanupReport> => {
      const time = now();
      // A file taken in and not attached yet is kept for the grace time, as on disk, and for
      // as long as the program holds it (`keep`): its row stays, so its name stays named.
      await records.pruneFiles({
        olderThan: new Date(time - graceMs).toISOString(),
        ...(keep === undefined ? {} : { keep }),
      });
      const named = new Set(await records.fileNames());
      let removedFiles = 0;
      let freedBytes = 0;
      for (const entry of await files.list()) {
        if (named.has(entry.name) || entry.modifiedAt >= time - graceMs)
          continue;
        if (await files.remove(entry.name)) {
          removedFiles += 1;
          freedBytes += entry.size;
        }
      }
      await files.removePartials(time - graceMs);
      return { removedFiles, freedBytes };
    },

    /** Checks that every recorded file is in the folder and still matches its hash. */
    verify: async (): Promise<VerifyReport> => {
      const report: VerifyReport = { checked: 0, missing: [], damaged: [] };
      for (const name of await records.fileNames()) {
        report.checked += 1;
        const hash = await files.hashOf(name);
        if (hash === null) report.missing.push(name);
        else if (!name.endsWith("-thumb.jpg") && !name.startsWith(hash))
          report.damaged.push(name);
      }
      return report;
    },

    /** Stores and records a file without a document (`intake`). */
    intake: async (input: IntakeInput): Promise<StoredFile> => {
      if (typeof input !== "object" || input === null)
        throw new TypeError("intake: expected { path } or { file }");
      const source =
        "path" in input ? fromPath(input.path) : fromBytes(input.file);
      return (await store(source, input.source ?? "file")).file;
    },

    /** Attaches a stored file to a record (`attachStored`). */
    attachStored: async ({
      entity,
      hash,
      fileName,
      ...options
    }: AttachStoredInput): Promise<AttachOutcome> => {
      const checked = parseEntity(entity, "attachStored.entity");
      if (!isContentHash(hash))
        throw new TypeError("attachStored.hash: expected a SHA-256 hex digest");
      checkOptions(options, "attachStored");
      const named = fileName === undefined ? null : safeFileName(fileName);
      try {
        const file = await records.findFile(hash);
        if (file === null) throw attachmentError(errors.notFound, "notFound");
        await requirePresent(file.storedName);
        return await attachHash(
          checked,
          {
            hash,
            created: false,
            fileName: named ?? `${hash.slice(0, 12)}.${file.extension}`,
          },
          null,
          options
        );
      } catch (error) {
        return reject(named ?? hash, error);
      }
    },

    /** Issues an outgoing letter numbered by the registry (`issueOutgoing`). */
    issueOutgoing: async ({
      entity,
      on,
      render,
      title,
      category,
      note,
      tag,
      attempts = 3,
    }: IssueOutgoingInput): Promise<AttachmentDocument> => {
      const checked = parseEntity(entity, "issueOutgoing.entity");
      if (typeof render !== "function")
        throw new TypeError("issueOutgoing.render: expected a function");
      if (!(Number.isSafeInteger(attempts) && attempts >= 1 && attempts <= 10))
        throw new TypeError("issueOutgoing.attempts: expected 1 to 10");
      for (let attempt = 1; ; attempt += 1) {
        const no = await records.nextRegistryNo({ direction: "outgoing", on });
        const source = fromBytes(await render(no));
        const { put } = await store(source, "generated", { anyKind: true });
        try {
          return await records.createDocument({
            entity: checked,
            ...(title === undefined ? {} : { title }),
            ...(category === undefined ? {} : { category }),
            ...(note === undefined ? {} : { note }),
            ...(tag === undefined ? {} : { tag }),
            registry: { direction: "outgoing", on, expectedNo: no },
            file: {
              hash: put.hash,
              fileName: source.fileName,
              source: "generated",
            },
            maxDocuments: limits.maxDocumentsPerEntity,
          });
        } catch (error) {
          // The file of a number lost to another entry stays unattached; cleanup frees it.
          if (
            attempt >= attempts ||
            !isServiceError(error) ||
            refusalOf(error) !== "registryNoTaken"
          )
            throw error;
        }
      }
    },

    /** The incremental attachment backup into another folder. */
    mirrorFiles: async ({
      directory,
    }: {
      directory: string;
    }): Promise<CopyReport> => {
      if (typeof directory !== "string" || directory === "")
        throw new TypeError("mirrorFiles.directory: expected a folder");
      return files.mirrorTo(directory, await records.fileNames());
    },
  };
};

export type {
  ArchiveData,
  ArchiveFile,
  AttachInput,
  AttachStoredInput,
  IntakeInput,
  CleanupOptions,
  CleanupReport,
  AttachmentService,
  AttachmentServiceOptions,
  EDocumentArchive,
  EDocumentArchiveInput,
  IssueOutgoingInput,
  PrintableAttachment,
  VerifyReport,
};
export { createAttachmentService };
