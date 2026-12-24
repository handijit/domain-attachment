import type { Id } from "@handijitcom/data";

/** A document's id (`attachment_document.id`): a UUIDv7. */
type DocumentId = Id<"attachment.document">;

/** A version's id (`attachment_version.id`): a UUIDv7. */
type VersionId = Id<"attachment.version">;

/**
 * The record an attachment belongs to (a polymorphic reference, data contract §3.2): a product,
 * an invoice, a work order, a company. `type` is the owner's short name and its entity
 * (`workorder.work_order`, `party.account`, `asset.asset`, `data.company`); `id` is the record's
 * UUIDv7.
 */
type EntityRef = {
  /** `<short name>.<entity>`: lower-case letters and digits, `_` in the entity; at most 60. */
  type: string;
  /** The record's id, a UUIDv7. */
  id: string;
};

/** What a file is, for icons, previews and limits. */
type FileKind =
  | "image"
  | "pdf"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "text"
  | "data"
  | "email"
  | "archive"
  | "media";

/** A file type the module knows: its canonical extension, its MIME type and its kind. */
type FileType = {
  /** Lower case, without the dot: `jpg`, `pdf`, `docx`. */
  extension: string;
  mime: string;
  kind: FileKind;
};

/** How a version reached the program. */
type VersionSource =
  "file" | "scan" | "camera" | "paste" | "import" | "generated";

/** One version of a document: a file stored once under its content hash. Never changed. */
type AttachmentVersion = {
  id: VersionId;
  documentId: DocumentId;
  /** 1, 2, 3 … within the document. */
  no: number;
  /** SHA-256 of the stored bytes, 64 lower-case hex digits. */
  hash: string;
  /** The stored file's name in the files folder: `<hash>.<extension>`. */
  storedName: string;
  /** The name the file had when it was added (made safe), shown to the user. */
  fileName: string;
  size: number;
  mime: string;
  extension: string;
  kind: FileKind;
  /** An image's size in pixels when this computer's codec could read it; otherwise null. */
  width: number | null;
  height: number | null;
  /** The thumbnail's stored name (`<hash>-thumb.jpg`), or null when none was drawn here. */
  thumbnail: string | null;
  note: string;
  source: VersionSource;
  /** When the photo or scan was taken (from the file), an ISO 8601 UTC instant; null if unknown. */
  capturedAt: string | null;
  /** When it was added, an ISO 8601 UTC instant. */
  createdAt: string;
  /** The `access` user who added it, or null. */
  createdBy: string | null;
};

/** Which way a correspondence entry (evrak) went: received or sent. */
type RegistryDirection = "incoming" | "outgoing";

/**
 * A document's entry in the correspondence registry (gelen giden evrak defteri): its direction,
 * its number (`sayı`) and day. An outgoing number is given by the registry and never given
 * again; a cancelled entry keeps its number with the cancellation note.
 */
type RegistryEntry = {
  direction: RegistryDirection;
  /** The number (`sayı`): `<year>/<0001>` from the registry, or the sender's for an incoming one. */
  no: string;
  /** The registry day, `YYYY-MM-DD`. */
  on: string;
  /** When it was cancelled, an ISO 8601 UTC instant; null while it stands. */
  cancelledAt: string | null;
  /** Why it was cancelled ("" while it stands). */
  cancelNote: string;
};

/** A document attached to a record, with its current version. */
type AttachmentDocument = {
  id: DocumentId;
  /** The optimistic lock (data contract §2.4): every change names the version it read. */
  version: number;
  entityType: string;
  entityId: string;
  title: string;
  /** The program's document type (`fatura`, `sozlesme`), or "" for none. */
  category: string;
  note: string;
  /** A locked document (approved, signed) takes no new version, edit or deletion until unlocked. */
  locked: boolean;
  /** The day a time-limited document (a licence, a certificate) runs out, `YYYY-MM-DD`; or null. */
  expiresOn: string | null;
  /**
   * The program's label of a photo or file in the record's story (`intake`, `delivery`,
   * `before`, `after`, `survey`, `incident`, `diagnosis`; `ATTACHMENT_TAGS`), or "" for none.
   */
  tag: string;
  /** The side or view a photo shows (`front-left`, `dashboard`), for before and after pairs; or "". */
  angle: string;
  /** The document's own number (a licence, a health report), or "". */
  number: string;
  /** The day a time-limited document was issued, `YYYY-MM-DD`; or null. */
  issuedOn: string | null;
  /**
   * The day a picture was taken as somebody wrote it, `YYYY-MM-DD`; null while nobody did (its day is then
   * its file's `capturedAt`, or the day it was added).
   */
  takenOn: string | null;
  /** Its correspondence registry entry, or null for a document that is not one. */
  registry: RegistryEntry | null;
  /** 0 while no file was added. */
  versionCount: number;
  /** The file in use; null for a document written down before its file is there (`create`). */
  current: AttachmentVersion | null;
  /** ISO 8601 UTC instants. */
  createdAt: string;
  updatedAt: string;
  /** The `access` user who attached it, or null. */
  createdBy: string | null;
  /** When it was moved to the bin (undo restores it); null while it is in use. */
  deletedAt: string | null;
  /**
   * Why the current version cannot be opened: its file is not in the files folder (a sentence for
   * the user). Only main's `AttachmentService.list` looks at the folder; left out when the file is
   * there, and by the records.
   */
  fileProblem?: string;
};

/** A document whose file is there (`hasFile`). */
type DocumentWithFile = AttachmentDocument & {
  current: AttachmentVersion;
};

/** The fields of a document a user edits. A field left out stays as it is. */
type DocumentPatch = {
  title?: string;
  category?: string;
  note?: string;
  expiresOn?: string | null;
  tag?: string;
  angle?: string;
  number?: string;
  issuedOn?: string | null;
  takenOn?: string | null;
};

/** What is known of a document written down before its file is there; only its name is required. */
type DocumentDetails = DocumentPatch & { title: string };

/** A document named for a change: its id and the version the caller read (optimistic lock). */
type DocumentRef = {
  documentId: string;
  version: number;
};

export type {
  DocumentDetails,
  DocumentId,
  DocumentWithFile,
  DocumentPatch,
  DocumentRef,
  AttachmentDocument,
  AttachmentVersion,
  EntityRef,
  FileKind,
  FileType,
  RegistryDirection,
  RegistryEntry,
  VersionId,
  VersionSource,
};
