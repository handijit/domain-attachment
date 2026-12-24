import type {
  AttachmentDocument,
  AttachmentVersion,
  DocumentDetails,
  DocumentPatch,
  DocumentRef,
  EntityRef,
  FileKind,
  VersionSource,
} from "./document";

/**
 * The data contract's refusal code of an `AttachmentError` (§10): `INVALID` (a file the size,
 * type or reading rules refuse), `NOT_FOUND` (no such document, its file is gone, no program
 * opens it, no scan inbox), `WRONG_STATUS` (a locked document or one in the bin), `BLOCKED` (the
 * current version cannot be taken out), `LIMIT_REACHED` (the record holds as many documents as
 * it may), `CONFLICT` (the registry number was taken meanwhile). `details.reason` names the
 * refusal itself (`AttachmentRefusal`). A stale `version` is data's `VERSION_CONFLICT`.
 */
type AttachmentErrorCode =
  | "INVALID"
  | "NOT_FOUND"
  | "WRONG_STATUS"
  | "BLOCKED"
  | "LIMIT_REACHED"
  | "CONFLICT";

/** The refusal behind an `AttachmentError`, in its `details.reason`. */
type AttachmentRefusal =
  | "tooLarge"
  | "emptyFile"
  | "typeNotAllowed"
  | "blockedType"
  | "tooMany"
  | "notFound"
  | "locked"
  | "deleted"
  | "currentVersion"
  | "unreadable"
  | "fileMissing"
  | "noFile"
  | "openFailed"
  | "openBlocked"
  | "noScanInbox"
  | "registryNoTaken";

/** What became of one file given to attach. */
type AttachOutcome =
  | {
      status: "added";
      document: AttachmentDocument;
      /** The same content was already in the files folder; nothing new was written. */
      deduplicated: boolean;
    }
  | {
      /** The record already had a document with this content; it is returned as it is. */
      status: "existing";
      document: AttachmentDocument;
    }
  | {
      status: "rejected";
      fileName: string;
      /** The refusal code: an `AttachmentErrorCode`, or data's (`VERSION_CONFLICT`, `NOT_FOUND`). */
      code: string;
      /** The refusal itself: an `AttachmentRefusal`, else the code (data's). */
      reason: string;
      /** A sentence for the user (Turkish by default). */
      message: string;
    };

/** A file handed over as bytes (dropped on the panel, pasted, photographed). */
type BytesFile = {
  name: string;
  bytes: Uint8Array;
};

/** How the user meant to add files from a dialog. */
type PickPurpose = "file" | "scan" | "photo";

/** What the viewer draws for a version. */
type AttachmentPreview = {
  documentId: string;
  no: number;
  fileName: string;
  kind: FileKind;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  /** A `data:` URL of the image (shrunk when it is large), or null when it cannot be shown. */
  image: string | null;
  /** A `data:` URL of the thumbnail (images and, where the OS draws one, PDFs), or null. */
  thumbnail: string | null;
};

/** A file waiting in the scan inbox (the folder the scanner's own software saves into). */
type ScanFile = {
  /** The file's name in the inbox; what `attachScans` and `dismissScan` take. */
  id: string;
  size: number;
  /** Its last change, an ISO 8601 UTC instant. */
  modifiedAt: string;
  kind: FileKind;
};

/** Options shared by every way of attaching. */
type AttachOptions = {
  /** The document type given to every file attached. */
  category?: string;
  /** How the files arrived; default `file` (a dialog may say `scan`). */
  source?: VersionSource;
  /** The tag given to every file attached (`ATTACHMENT_TAGS` or the program's own). */
  tag?: string;
  /** The side or view every photo attached shows. */
  angle?: string;
};

/** A version of a document to show, open or save: the current one unless `no` is given. */
type VersionRef = {
  documentId: string;
  no?: number;
};

/**
 * The module as main answers the page, one method per call so `@handijitcom/data`'s service bridge
 * carries it (`createAttachmentPageService` makes it in main, `createAttachmentDispatcher` answers it,
 * `createAttachmentClient` calls it). Paths never cross to the page: dialogs run in main and the
 * page names documents by id.
 */
type AttachmentPageService = {
  list: (entity: EntityRef) => Promise<AttachmentDocument[]>;
  versions: (documentId: string) => Promise<AttachmentVersion[]>;
  /** Thumbnails by content hash; a hash without one maps to null. */
  thumbnails: (
    hashes: readonly string[]
  ) => Promise<Record<string, string | null>>;
  preview: (input: VersionRef) => Promise<AttachmentPreview>;
  /** Opens the OS file dialog in main and attaches what the user picks ([] when cancelled). */
  pick: (
    input: {
      entity: EntityRef;
      purpose?: PickPurpose;
    } & AttachOptions
  ) => Promise<AttachOutcome[]>;
  attachBytes: (
    input: {
      entity: EntityRef;
      files: readonly BytesFile[];
    } & AttachOptions
  ) => Promise<AttachOutcome[]>;
  /**
   * Writes down a document whose file is not there yet: its name, type, number and days, watched
   * like any other's. `pickVersion` and `addVersionBytes` add the file later.
   */
  create: (
    input: DocumentDetails & {
      entity: EntityRef;
    }
  ) => Promise<AttachmentDocument>;
  /** Opens the OS file dialog for a new version; null when cancelled. */
  pickVersion: (
    input: DocumentRef & {
      purpose?: PickPurpose;
    }
  ) => Promise<AttachOutcome | null>;
  addVersionBytes: (
    input: DocumentRef & {
      file: BytesFile;
    }
  ) => Promise<AttachOutcome>;
  update: (
    input: DocumentRef & {
      patch: DocumentPatch;
    }
  ) => Promise<AttachmentDocument>;
  setLocked: (
    input: DocumentRef & {
      locked: boolean;
    }
  ) => Promise<AttachmentDocument>;
  setCurrentVersion: (
    input: DocumentRef & {
      no: number;
    }
  ) => Promise<AttachmentDocument>;
  deleteVersion: (
    input: DocumentRef & {
      no: number;
    }
  ) => Promise<AttachmentDocument>;
  remove: (input: DocumentRef) => Promise<AttachmentDocument>;
  restore: (input: DocumentRef) => Promise<AttachmentDocument>;
  /** Opens a read-only copy in the OS's default program (the stored file is never handed out). */
  open: (input: VersionRef) => Promise<void>;
  /** Asks where to save a copy; false when cancelled. */
  saveAs: (input: VersionRef) => Promise<boolean>;
  /** The scans waiting in the inbox (`noScanInbox` when the program set none up). */
  listScans: () => Promise<ScanFile[]>;
  attachScans: (
    input: {
      entity: EntityRef;
      ids: readonly string[];
    } & AttachOptions
  ) => Promise<AttachOutcome[]>;
  dismissScan: (id: string) => Promise<void>;
};

/**
 * What the attachment panel and viewer call: the page service with the scan inbox grouped,
 * present only when the program set one up (`createAttachmentClient(invoke, { scans: true })`).
 * Every call resolves or rejects with a `ServiceError` (`AttachmentError`, data's `DataError`).
 */
type AttachmentApi = Omit<
  AttachmentPageService,
  "listScans" | "attachScans" | "dismissScan"
> & {
  /** The scan inbox, when the program set one up; otherwise absent. */
  scans?: {
    list: AttachmentPageService["listScans"];
    attach: AttachmentPageService["attachScans"];
    dismiss: AttachmentPageService["dismissScan"];
  };
};

export type {
  AttachmentApi,
  AttachmentErrorCode,
  AttachmentRefusal,
  AttachmentPageService,
  AttachmentPreview,
  AttachOptions,
  AttachOutcome,
  BytesFile,
  PickPurpose,
  ScanFile,
  VersionRef,
};
