import type {
  AttachmentDocument,
  AttachmentVersion,
  DocumentPatch,
  DocumentRef,
  EntityRef,
  FileKind,
  RegistryDirection,
  VersionSource,
} from "./document";

/** A stored file as the records know it: one row per content hash (`attachment_file`). */
type StoredFile = {
  hash: string;
  storedName: string;
  size: number;
  mime: string;
  extension: string;
  kind: FileKind;
  /** This computer's reading of the image's size (a local column); null when unknown. */
  width: number | null;
  height: number | null;
  /** This computer's thumbnail (a local column), or null. */
  thumbnail: string | null;
};

/** A version about to be recorded; its file must already be recorded (`putFile`). */
type NewVersion = {
  hash: string;
  /** The name the user knows the file by; made safe before it is stored. */
  fileName: string;
  note?: string;
  /** Default `file`. */
  source?: VersionSource;
  /** When the photo or scan was taken, an ISO 8601 UTC instant; null when unknown. */
  capturedAt?: string | null;
};

/** The correspondence registry entry a new document is made with. */
type NewRegistryEntry = {
  direction: RegistryDirection;
  /** The registry day, `YYYY-MM-DD`; its year names the number series. */
  on: string;
  /**
   * An incoming entry's number as the sender wrote it; without it the registry gives the next
   * of the year. An outgoing number is always the registry's (giving one is a `TypeError`).
   */
  no?: string;
  /**
   * The number `nextRegistryNo` announced and the file carries (a letter printed with its
   * `sayı`): the registry gives the year's next as always, and if that is not this one (another
   * entry took it meanwhile) the document is refused (`registryNoTaken`, `CONFLICT`) and nothing is
   * written, the number included. Not with `no`.
   */
  expectedNo?: string;
};

/** A new document on a record, with its first version or, before its file is there, without one. */
type NewDocument = {
  entity: EntityRef;
  /** Default: the file name without its extension; required without a file. */
  title?: string;
  category?: string;
  note?: string;
  expiresOn?: string | null;
  /** A tag code (`ATTACHMENT_TAGS` or the program's own), default "". */
  tag?: string;
  angle?: string;
  number?: string;
  issuedOn?: string | null;
  takenOn?: string | null;
  /** Makes the document an entry of the correspondence registry, numbered in the same write. */
  registry?: NewRegistryEntry;
  /** Absent: the file comes later, with `addVersion`. */
  file?: NewVersion;
  /** The most documents in use the record may have (the service's limit); 0 or absent = none. */
  maxDocuments?: number;
};

/** A search over every record's documents (titles, file names, categories and notes). */
type DocumentSearch = {
  /** Words matched at the start of words, Turkish letters folded (`İ`, `ı`, `ş`, `ğ`); all must match. */
  text: string;
  entityType?: string;
  category?: string;
  /** Default 50, at most 500. */
  limit?: number;
};

/** A full-text search over the files' extracted text and names (`searchText`). */
type TextSearch = {
  /** Words matched at the start of words, Turkish letters folded; all must match. */
  text: string;
  /** Only files attached to records of these types (and only those documents). */
  entityTypes?: readonly string[];
  /** Default 50, at most 500. */
  limit?: number;
};

/** Text around a match, with the matched words' places in it (`[start, end)` in UTF-16 units). */
type TextSnippet = {
  text: string;
  highlights: [number, number][];
};

/** A stored file the full-text search found, with the documents in use that hold it. */
type TextMatch = {
  hash: string;
  /** Around the first match: in the extracted text when the words are there, else in a name. */
  snippet: TextSnippet;
  documents: AttachmentDocument[];
};

/**
 * A document type a record must have: its `category`, or with it whether a document whose file is not
 * there meets it. `withoutFile` is for papers followed by their number and days (a licence, a health
 * report, a policy); without it the file is asked for, as a signed consent needs.
 */
type RequiredDocument =
  string | { readonly category: string; readonly withoutFile?: boolean };

/** A record whose required documents are checked; `required` overrides its type's list. */
type RequiredEntity = EntityRef & {
  required?: readonly RequiredDocument[];
};

/** What `requiredDocuments` checks. */
type RequiredDocumentsQuery = {
  /** At most 1000 records. */
  entities: readonly RequiredEntity[];
  /** The document types (`category`) each record type must have, the sector's list. */
  requirements?: Readonly<Record<string, readonly RequiredDocument[]>>;
  /** The day the check is made for, `YYYY-MM-DD`: a document is valid through its expiry day. */
  today: string;
};

/** One record's required documents: the types it lacks and those whose every document ran out. */
type RequiredDocumentsStatus = {
  entity: EntityRef;
  /** Required types with no document in use that meets them, in the list's order. */
  missing: string[];
  /** For each required type whose documents all ran out, the one that ran out last. */
  expired: AttachmentDocument[];
  /** Nothing missing and nothing expired. */
  complete: boolean;
};

/** A page of the correspondence registry (gelen giden evrak defteri). */
type RegistryQuery = {
  direction?: RegistryDirection;
  /** The first and last registry days, `YYYY-MM-DD`, inclusive. */
  from?: string;
  until?: string;
  /** Only the entries of this record. */
  entity?: EntityRef;
  /** Default 500, at most 500. */
  limit?: number;
  /** Entries to skip, default 0. */
  offset?: number;
};

/**
 * The records of the module: the rows behind the files. `createAttachmentStore` answers them
 * synchronously over the program's data context; `createRecordsOverData` answers the same calls
 * through the data process. Every change of a document names the version it read (data
 * contract §2.4); a stale one is refused with data's `VERSION_CONFLICT`.
 */
type AttachmentRecords = {
  /** Records a stored file; this computer's size in pixels and thumbnail fill in what it lacked. */
  putFile: (file: StoredFile) => StoredFile;
  findFile: (hash: string) => StoredFile | null;
  setThumbnail: (input: { hash: string; thumbnail: string | null }) => void;
  createDocument: (input: NewDocument) => AttachmentDocument;
  /** The record's document in use whose current version has this content, if any. */
  findByContent: (input: {
    entity: EntityRef;
    hash: string;
  }) => AttachmentDocument | null;
  /** Adds a version and makes it the current one. */
  addVersion: (
    input: DocumentRef & {
      file: NewVersion;
    }
  ) => AttachmentDocument;
  /** Makes an earlier version current again; the later ones are kept. */
  setCurrentVersion: (
    input: DocumentRef & {
      no: number;
    }
  ) => AttachmentDocument;
  /**
   * Takes a version that is not the current one out of the document: a change of the document
   * (its `version` goes up, it is journaled and undone like any other). The version's row is a
   * ledger row and stays as it was (data contract §9.1); its number is never given again.
   */
  deleteVersion: (
    input: DocumentRef & {
      no: number;
    }
  ) => AttachmentDocument;
  updateDocument: (
    input: DocumentRef & {
      patch: DocumentPatch;
    }
  ) => AttachmentDocument;
  setLocked: (
    input: DocumentRef & {
      locked: boolean;
    }
  ) => AttachmentDocument;
  /** Moves a document to the bin (a soft delete); `restoreDocument` brings it back. */
  removeDocument: (input: DocumentRef) => AttachmentDocument;
  restoreDocument: (input: DocumentRef) => AttachmentDocument;
  getDocument: (documentId: string) => AttachmentDocument | null;
  listDocuments: (input: {
    entity: EntityRef;
    includeDeleted?: boolean;
    /** Only the documents with this tag. */
    tag?: string;
  }) => AttachmentDocument[];
  listVersions: (documentId: string) => AttachmentVersion[];
  /** How many documents in use each record has, for a list's paper-clip column. */
  countDocuments: (input: {
    entityType: string;
    ids: readonly string[];
  }) => Record<string, number>;
  search: (input: DocumentSearch) => AttachmentDocument[];
  /**
   * Copies a record's documents in use to another record (an offer turned into an invoice):
   * each copy starts at version 1 with the source's current file (without one, if the source has
   * none); nothing is stored twice.
   */
  copyDocuments: (input: {
    from: EntityRef;
    to: EntityRef;
  }) => AttachmentDocument[];
  /** Every record's documents in use, a page at a time by id (`afterId` null starts; at most 500). */
  pageDocuments: (input: {
    afterId: string | null;
    limit?: number;
  }) => AttachmentDocument[];
  /** Documents in use that run out on or before `until` (`YYYY-MM-DD`), soonest first. */
  listExpiring: (input: {
    until: string;
    entityType?: string;
  }) => AttachmentDocument[];
  /**
   * Destroys a document with all its versions, in the bin or not, locked or not: only for a
   * destruction the data contract allows (§9.5: personal data whose keeping time ran out, on
   * the disposal list `domain-gizlilik` keeps and an authorised user approved). The rows go,
   * the journal keeps no values of them, tombstones tell the other computers; `reason` (no
   * personal data in it) is journaled. `pruneFiles` then forgets the contents nothing uses.
   * Answers how many versions went. The bin is never emptied otherwise (§9.1).
   */
  disposeDocument: (input: { documentId: string; reason: string }) => number;
  /**
   * Forgets the files no version refers to; answers their stored names and thumbnails. With
   * `olderThan` (an ISO 8601 UTC instant), a file this computer recorded after it is kept: one
   * taken in by the service's `intake` and not attached yet. The time is the file's last
   * `putFile`, so a content recorded long ago and taken in again counts from then.
   */
  pruneFiles: (input?: {
    olderThan?: string;
    /**
     * Files kept whatever their age (at most 10 000 hashes): the ones the program still holds
     * for a record not saved yet (a capture waiting on its review screen).
     */
    keep?: readonly string[];
  }) => string[];
  /** Every stored name the records refer to (files and thumbnails), for backups and cleanup. */
  fileNames: () => string[];
  /**
   * Keeps the text read out of a stored file (the local `ocr` output; null forgets it) and
   * indexes it for `searchText`. A local column: never synced, read again on another computer.
   */
  setExtractedText: (input: { hash: string; text: string | null }) => void;
  /** The text read out of a stored file, or null. */
  extractedText: (hash: string) => string | null;
  /**
   * Full-text search over the stored files' extracted text and names: the files best matching
   * first, each with a snippet and the documents in use that hold it. Files no document in use
   * holds are left out.
   */
  searchText: (input: TextSearch) => TextMatch[];
  /**
   * Builds the full-text index again from the files and versions (derived, never synced): call
   * it after a sync package or a restore brought versions in. Answers the files indexed.
   */
  rebuildTextIndex: () => number;
  /** The documents in use, of any record, one of whose versions is this content. */
  documentsWithFile: (input: { hash: string }) => AttachmentDocument[];
  /** Each record's missing and expired required documents (eksik belge işareti), in input order. */
  requiredDocuments: (
    input: RequiredDocumentsQuery
  ) => RequiredDocumentsStatus[];
  /** The correspondence registry's entries in use, by registry day and then as they were made. */
  listRegistry: (input: RegistryQuery) => AttachmentDocument[];
  /**
   * The number the registry will give the next entry of this direction and year
   * (`<year>/0001`, after the node's number prefix), for a letter to print it before it is
   * recorded with `registry.expectedNo`. Reads only: a number announced and never used is not
   * taken, so the series keeps no gap.
   */
  nextRegistryNo: (input: {
    direction: RegistryDirection;
    on: string;
  }) => string;
  /**
   * Cancels a registry entry with a note (at least 3 characters): it stays in the registry and
   * its number is never given again. Allowed on a locked document; a cancelled one is answered
   * as it is.
   */
  cancelRegistry: (
    input: DocumentRef & {
      note: string;
    }
  ) => AttachmentDocument;
};

/** A value or a promise of it: the service accepts records answered either way. */
type Awaitable<T> = T | Promise<T>;

/** `AttachmentRecords` answered synchronously or asynchronously (over the data process). */
type AttachmentRecordsLike = {
  [Key in keyof AttachmentRecords]: (
    ...args: Parameters<AttachmentRecords[Key]>
  ) => Awaitable<ReturnType<AttachmentRecords[Key]>>;
};

/** `AttachmentRecords` over the data process: every answer is a promise. */
type AsyncAttachmentRecords = {
  [Key in keyof AttachmentRecords]: (
    ...args: Parameters<AttachmentRecords[Key]>
  ) => Promise<ReturnType<AttachmentRecords[Key]>>;
};

export type {
  AsyncAttachmentRecords,
  AttachmentRecords,
  AttachmentRecordsLike,
  Awaitable,
  DocumentSearch,
  NewDocument,
  NewRegistryEntry,
  NewVersion,
  RegistryQuery,
  RequiredDocument,
  RequiredDocumentsQuery,
  RequiredDocumentsStatus,
  RequiredEntity,
  StoredFile,
  TextMatch,
  TextSearch,
  TextSnippet,
};
