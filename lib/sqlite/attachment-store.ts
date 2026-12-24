import {
  DataError,
  deleteFromSearchIndex,
  ftsQuery,
  searchText as foldSearch,
  searchWords,
} from "@handijitcom/data";
import {
  createSequences,
  createStore,
  purgeRecord,
} from "@handijitcom/data/sqlite";
import type {
  DataContext,
  SqlStatement,
  SqlValue,
} from "@handijitcom/data/sqlite";
import { mergeTexts } from "@handijitcom/app-kit";
import {
  ATTACHMENT_TEXTS,
  attachmentError,
  fileTypeOfExtension,
  isContentHash,
  MAX_ANGLE,
  MAX_CATEGORY,
  MAX_NOTE,
  MAX_NUMBER,
  MAX_TITLE,
  parseDay,
  parseEntity,
  parseEntityType,
  parseId,
  parseInstant,
  parseNo,
  parsePatch,
  parseRef,
  parseTag,
  parseText,
  requiredDocumentsStatus,
  safeFileName,
  storedFileName,
  textSnippet,
  thumbnailFileName,
  titleFromFileName,
} from "@handijitcom/domain-attachment";
import type {
  DocumentId,
  DocumentPatch,
  AttachmentDocument,
  AttachmentRecords,
  AttachmentTextsOverrides,
  AttachmentVersion,
  EntityRef,
  FileKind,
  NewRegistryEntry,
  NewVersion,
  RegistryDirection,
  RequiredDocument,
  StoredFile,
  TextSnippet,
  VersionId,
  VersionSource,
} from "@handijitcom/domain-attachment";

import { attachmentFileNames } from "./attachment-file-names";
import { ATTACHMENT_TABLES } from "./tables";
import { createSubjectMover } from "./subject-move";
import type { SubjectMover } from "./subject-move";

type AttachmentStoreOptions = {
  /** The program's words for the refusals a user may read (app-kit's `TextOverrides`). */
  texts?: AttachmentTextsOverrides;
};

/** The store: `AttachmentRecords`, answered synchronously. */
type AttachmentStore = AttachmentRecords;

type FileRow = {
  hash: string;
  stored_name: string;
  size: number;
  mime: string;
  extension: string;
  kind: string;
  width: number | null;
  height: number | null;
  thumbnail: string | null;
};

type VersionRow = FileRow & {
  v_id: string;
  document_id: string;
  no: number;
  v_file_name: string;
  v_note: string;
  source: string;
  captured_at: string | null;
  v_created_at: string;
  v_created_by: string | null;
};

type DocumentRow = Omit<VersionRow, "v_id"> & {
  /** Null while the document has no file; the other columns of `v` and `f` are then null too. */
  v_id: string | null;
  id: string;
  version: number;
  entity_type: string;
  entity_id: string;
  title: string;
  category: string;
  note: string;
  locked: number;
  expires_on: string | null;
  tag: string;
  angle: string;
  number: string;
  issued_on: string | null;
  taken_on: string | null;
  direction: RegistryDirection | null;
  registry_no: string | null;
  registry_on: string | null;
  cancelled_at: string | null;
  cancel_note: string;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  deleted_at: string | null;
  version_count: number;
};

const SOURCES: ReadonlySet<string> = new Set<VersionSource>([
  "file",
  "scan",
  "camera",
  "paste",
  "import",
  "generated",
]);

const VERSION_COLUMNS = `
  v.id AS v_id, v.document_id, v.no, v.file_name AS v_file_name, v.note AS v_note, v.source,
  v.captured_at, v.created_at AS v_created_at, v.created_by AS v_created_by,
  f.hash, f.stored_name, f.size, f.mime, f.extension, f.kind, f.width, f.height, f.thumbnail`;

/** A version row `alias` the document `d` still holds (not in its `removed_versions`). */
const KEPT = (alias: string): string =>
  `${alias}.id NOT IN (SELECT value FROM json_each(d.removed_versions))`;

/** `v` and `f` are null while the document has no file: it carries no file name either. */
const DOCUMENT_SELECT = `
SELECT d.id, d.version, d.entity_type, d.entity_id, d.title, d.category, d.note, d.locked,
  d.expires_on, d.tag, d.angle, d.number, d.issued_on, d.taken_on, d.direction, d.registry_no,
  d.registry_on, d.cancelled_at, d.cancel_note, d.created_at, d.updated_at, d.created_by,
  d.deleted_at,
  (SELECT COUNT(*) FROM attachment_version c WHERE c.document_id = d.id AND d.file_name <> '' AND ${KEPT("c")})
    AS version_count,
  ${VERSION_COLUMNS}
FROM attachment_document d
LEFT JOIN attachment_version v
  ON v.document_id = d.id AND v.no = d.current_no AND d.file_name <> ''
LEFT JOIN attachment_file f ON f.hash = v.file_hash`;

const MAX_SEARCH = 500;
const MAX_COUNT_IDS = 1000;
const MAX_SEARCH_WORDS = 8;
const MAX_REASON = 200;
const MAX_ENTITY_TYPES = 50;
const MAX_EXTRACTED = 1_000_000;
const MIN_CANCEL_NOTE = 3;
const MAX_KEEP = 10_000;
/** The registry's number series of a direction and year, and how its numbers read. */
const REGISTRY_FORMAT = (year: string) => ({ prefix: `${year}/`, width: 4 });
const registryKey = (direction: RegistryDirection, year: string): string =>
  `attachment.registry.${direction}.${year}`;

/** The fields of a new document besides its record and first version. */
type DocumentFields = {
  title: string;
  category: string;
  note: string;
  expiresOn: string | null;
  tag: string;
  angle: string;
  number: string;
  issuedOn: string | null;
  takenOn: string | null;
};

const toVersion = (row: VersionRow): AttachmentVersion => ({
  id: row.v_id as VersionId,
  documentId: row.document_id as DocumentId,
  no: row.no,
  hash: row.hash,
  storedName: row.stored_name,
  fileName: row.v_file_name,
  size: row.size,
  mime: row.mime,
  extension: row.extension,
  kind: row.kind as FileKind,
  width: row.width,
  height: row.height,
  thumbnail: row.thumbnail,
  note: row.v_note,
  source: row.source as VersionSource,
  capturedAt: row.captured_at,
  createdAt: row.v_created_at,
  createdBy: row.v_created_by,
});

const toDocument = (row: DocumentRow): AttachmentDocument => ({
  id: row.id as DocumentId,
  version: row.version,
  entityType: row.entity_type,
  entityId: row.entity_id,
  title: row.title,
  category: row.category,
  note: row.note,
  locked: row.locked === 1,
  expiresOn: row.expires_on,
  tag: row.tag,
  angle: row.angle,
  number: row.number,
  issuedOn: row.issued_on,
  takenOn: row.taken_on,
  registry:
    row.direction === null
      ? null
      : {
          direction: row.direction,
          no: row.registry_no as string,
          on: row.registry_on as string,
          cancelledAt: row.cancelled_at,
          cancelNote: row.cancel_note,
        },
  versionCount: row.version_count,
  current: row.v_id === null ? null : toVersion(row as VersionRow),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  createdBy: row.created_by,
  deletedAt: row.deleted_at,
});

const toFile = (row: FileRow): StoredFile => ({
  hash: row.hash,
  storedName: row.stored_name,
  size: row.size,
  mime: row.mime,
  extension: row.extension,
  kind: row.kind as FileKind,
  width: row.width,
  height: row.height,
  thumbnail: row.thumbnail,
});

const pixels = (value: unknown, where: string): number | null => {
  if (value === null || value === undefined) return null;
  return parseNo(value, where);
};

/**
 * The module's records over a `@handijitcom/data` context (the data process, after
 * `migrateDataTables` and `migrateAttachmentSchema`). Documents and versions are written through
 * data's record store (common columns, the optimistic lock, the folded `search`, the journal,
 * the write hook); a stored file's row is added once with a journal entry so the sync carries
 * it. Every input is checked, since it may come from another process: a malformed one throws
 * `TypeError`; a request the state refuses throws `AttachmentError` (`locked`, `deleted`,
 * `currentVersion`, `tooMany`) or data's `DataError` (`NOT_FOUND`, `VERSION_CONFLICT`). Each
 * write is one transaction.
 */
const createAttachmentStore = (
  context: DataContext,
  { texts: overrides }: AttachmentStoreOptions = {}
): AttachmentStore & SubjectMover => {
  const texts = mergeTexts(ATTACHMENT_TEXTS, overrides).errors;
  const { db, transaction } = context;
  const documents = createStore(context, ATTACHMENT_TABLES.document);
  const sequences = createSequences(context);
  const versions = createStore(context, ATTACHMENT_TABLES.version);
  const statements = new Map<string, SqlStatement>();
  const statement = (sql: string): SqlStatement => {
    let prepared = statements.get(sql);
    if (prepared === undefined) {
      prepared = db.prepare(sql);
      statements.set(sql, prepared);
    }
    return prepared;
  };
  const get = <T>(sql: string, ...params: SqlValue[]): T | undefined =>
    statement(sql).get(...params) as T | undefined;
  const all = <T>(sql: string, ...params: SqlValue[]): T[] =>
    statement(sql).all(...params) as T[];
  const run = (sql: string, ...params: SqlValue[]): void => {
    statement(sql).run(...params);
  };

  const findDocument = (id: string): AttachmentDocument | null => {
    const row = get<DocumentRow>(`${DOCUMENT_SELECT} WHERE d.id = ?`, id);
    return row === undefined ? null : toDocument(row);
  };

  const requireDocument = (id: string): AttachmentDocument => {
    const document = findDocument(id);
    if (document === null)
      throw new DataError(context.texts.notFound, "NOT_FOUND");
    return document;
  };

  /** A document that may be changed: it exists, is not in the bin and is not locked. */
  const requireWritable = (id: string): AttachmentDocument => {
    const document = requireDocument(id);
    if (document.deletedAt !== null)
      throw attachmentError(texts.deleted, "deleted");
    if (document.locked) throw attachmentError(texts.locked, "locked");
    return document;
  };

  /** The version the caller read must be the document's (data contract §2.4). */
  const checkVersion = (
    document: AttachmentDocument,
    version: number
  ): void => {
    if (document.version !== version)
      throw new DataError(context.texts.versionConflict, "VERSION_CONFLICT", {
        details: { currentVersion: document.version },
      });
  };

  const readVersion = (
    input: NewVersion,
    where: string
  ): Required<NewVersion> => {
    if (typeof input !== "object" || input === null)
      throw new TypeError(`${where}: expected a version { hash, fileName }`);
    if (!isContentHash(input.hash))
      throw new TypeError(`${where}.hash: expected a SHA-256 hex digest`);
    if (
      get(
        "SELECT 1 AS found FROM attachment_file WHERE hash = ?",
        input.hash
      ) === undefined
    )
      throw new TypeError(
        `${where}.hash: no stored file has this hash; record it with putFile first`
      );
    const source = input.source ?? "file";
    if (!SOURCES.has(source))
      throw new TypeError(
        `${where}.source: expected one of ${[...SOURCES].join(", ")}`
      );
    const capturedAt =
      input.capturedAt === undefined || input.capturedAt === null
        ? null
        : parseInstant(input.capturedAt, `${where}.capturedAt`);
    return {
      hash: input.hash,
      fileName: safeFileName(
        parseText(input.fileName, `${where}.fileName`, {
          max: 1000,
          required: true,
        })
      ),
      note: parseText(input.note ?? "", `${where}.note`, { max: MAX_NOTE }),
      source,
      capturedAt,
    };
  };

  const insertVersion = (
    documentId: string,
    no: number,
    version: Required<NewVersion>
  ): void => {
    versions.insert({
      document_id: documentId,
      no,
      file_hash: version.hash,
      file_name: version.fileName,
      note: version.note,
      source: version.source,
      captured_at: version.capturedAt,
      created_by: context.actor(),
    });
    indexFile(version.hash);
  };

  /**
   * Puts a stored file into the full-text index again: its extracted text and every name its
   * versions gave it, folded; a file with neither leaves the index.
   */
  const indexFile = (hash: string): void => {
    const row = get<{ rowid: number }>(
      "SELECT rowid FROM attachment_file_search_row WHERE hash = ?",
      hash
    );
    if (row !== undefined) {
      deleteFromSearchIndex(
        all,
        "DELETE FROM attachment_file_fts WHERE rowid = ?",
        row.rowid
      );
      run("DELETE FROM attachment_file_search_row WHERE rowid = ?", row.rowid);
    }
    const text = foldSearch(
      get<{ text: string | null }>(
        "SELECT extracted_text AS text FROM attachment_file WHERE hash = ?",
        hash
      )?.text,
      ...namesOf(hash)
    );
    if (text === "") return;
    const { rowid } = get<{ rowid: number }>(
      "INSERT INTO attachment_file_search_row (hash) VALUES (?) RETURNING rowid",
      hash
    ) as { rowid: number };
    run(
      "INSERT INTO attachment_file_fts (rowid, text) VALUES (?, ?)",
      rowid,
      text
    );
  };

  /** The names the versions of a stored file gave it. */
  const namesOf = (hash: string): string[] =>
    all<{ file_name: string }>(
      "SELECT DISTINCT file_name FROM attachment_version WHERE file_hash = ? ORDER BY file_name",
      hash
    ).map((row) => row.file_name);

  /** A stored file's hash, checked to be recorded. */
  const recordedHash = (value: unknown, where: string): string => {
    if (!isContentHash(value))
      throw new TypeError(`${where}: expected a SHA-256 hex digest`);
    if (
      get("SELECT 1 AS found FROM attachment_file WHERE hash = ?", value) ===
      undefined
    )
      throw new TypeError(`${where}: no stored file has this hash`);
    return value;
  };

  /** Record types for a filter: at most `MAX_ENTITY_TYPES`. */
  const entityTypes = (value: unknown, where: string): string[] => {
    if (!Array.isArray(value) || value.length > MAX_ENTITY_TYPES)
      throw new TypeError(
        `${where}: expected at most ${String(MAX_ENTITY_TYPES)} record types`
      );
    return value.map((type, index) =>
      parseEntityType(type, `${where}[${String(index)}]`)
    );
  };

  /** The documents in use holding a content in a version they keep, of `types` when given. */
  const holding = (
    hash: string,
    types: string[] | null
  ): AttachmentDocument[] =>
    all<DocumentRow>(
      `${DOCUMENT_SELECT}
       WHERE d.deleted_at IS NULL ${types === null ? "" : "AND d.entity_type IN (SELECT value FROM json_each(?))"}
         AND EXISTS (SELECT 1 FROM attachment_version k
                     WHERE k.document_id = d.id AND k.file_hash = ? AND ${KEPT("k")})
       ORDER BY d.id`,
      ...(types === null ? [] : [JSON.stringify(types)]),
      hash
    ).map(toDocument);

  /** The registry entry asked for with a new document, checked. */
  const readRegistry = (
    input: NewRegistryEntry | undefined,
    where: string
  ): NewRegistryEntry | null => {
    if (input === undefined) return null;
    if (typeof input !== "object" || input === null)
      throw new TypeError(`${where}: expected { direction, on, no? }`);
    if (input.direction !== "incoming" && input.direction !== "outgoing")
      throw new TypeError(`${where}.direction: expected incoming or outgoing`);
    const on = parseDay(input.on, `${where}.on`);
    if (on === null)
      throw new TypeError(`${where}.on: expected a day YYYY-MM-DD`);
    if (input.expectedNo !== undefined) {
      if (input.no !== undefined)
        throw new TypeError(
          `${where}.expectedNo: a number of the sender's (no) leaves nothing to expect`
        );
      return {
        direction: input.direction,
        on,
        expectedNo: parseText(input.expectedNo, `${where}.expectedNo`, {
          max: MAX_NUMBER,
          required: true,
        }),
      };
    }
    if (input.no === undefined) return { direction: input.direction, on };
    if (input.direction === "outgoing")
      throw new TypeError(
        `${where}.no: an outgoing number is given by the registry`
      );
    return {
      direction: input.direction,
      on,
      no: parseText(input.no, `${where}.no`, {
        max: MAX_NUMBER,
        required: true,
      }),
    };
  };

  const insertDocument = (
    entity: EntityRef,
    fields: DocumentFields,
    version: Required<NewVersion> | null,
    registry: NewRegistryEntry | null = null
  ): AttachmentDocument => {
    let entry: Record<string, string | null> = {};
    if (registry !== null) {
      const year = registry.on.slice(0, 4);
      // An outgoing number, and an incoming one the sender gave none of, is the year's next.
      const no =
        registry.no ??
        sequences.next(
          registryKey(registry.direction, year),
          REGISTRY_FORMAT(year)
        ).text;
      // The number `nextRegistryNo` announced (printed on the file) must be the one given now;
      // if another entry took it meanwhile, the refusal rolls the series back (no gap).
      if (registry.expectedNo !== undefined && registry.expectedNo !== no)
        throw attachmentError(
          texts.registryNoTaken(registry.expectedNo),
          "registryNoTaken",
          { expectedNo: registry.expectedNo, nextNo: no }
        );
      entry = {
        direction: registry.direction,
        registry_on: registry.on,
        registry_no: no,
      };
    }
    const { id } = documents.insert({
      entity_type: entity.type,
      entity_id: entity.id,
      title: fields.title,
      category: fields.category,
      note: fields.note,
      locked: false,
      expires_on: fields.expiresOn,
      tag: fields.tag,
      angle: fields.angle,
      number: fields.number,
      issued_on: fields.issuedOn,
      taken_on: fields.takenOn,
      ...entry,
      cancel_note: "",
      current_no: 1,
      file_name: version?.fileName ?? "",
      removed_versions: [],
      created_by: context.actor(),
    });
    if (version !== null) insertVersion(id as string, 1, version);
    return requireDocument(id as string);
  };

  /** The version numbered `no` the document still holds, or `NOT_FOUND`. */
  const requireVersion = (
    documentId: string,
    no: number
  ): { id: string; file_name: string } => {
    const row = get<{ id: string; file_name: string }>(
      `SELECT v.id, v.file_name FROM attachment_version v JOIN attachment_document d ON d.id = v.document_id
       WHERE v.document_id = ? AND v.no = ? AND ${KEPT("v")}`,
      documentId,
      no
    );
    if (row === undefined)
      throw new DataError(context.texts.notFound, "NOT_FOUND");
    return row;
  };

  const putFile: AttachmentStore["putFile"] = (file) => {
    if (typeof file !== "object" || file === null || !isContentHash(file.hash))
      throw new TypeError(
        "putFile: expected a stored file with a SHA-256 hex digest"
      );
    const type = fileTypeOfExtension(String(file.extension));
    if (type === null || type.extension !== file.extension)
      throw new TypeError(
        `putFile: ${JSON.stringify(file.extension)} is not a canonical extension the module knows`
      );
    if (file.storedName !== storedFileName(file.hash, type.extension))
      throw new TypeError("putFile: storedName must be <hash>.<extension>");
    if (!(Number.isSafeInteger(file.size) && file.size >= 0))
      throw new TypeError("putFile: size must be a whole number of bytes");
    if (
      file.thumbnail !== null &&
      file.thumbnail !== thumbnailFileName(file.hash)
    )
      throw new TypeError(
        "putFile: thumbnail must be <hash>-thumb.jpg or null"
      );
    const width = pixels(file.width, "putFile.width");
    const height = pixels(file.height, "putFile.height");
    return transaction(() => {
      // When this computer recorded the file last (a local column, never journaled): the
      // cleanup's grace time counts from it, also for a content recorded long ago.
      const intakeAt = context.now();
      if (findFile(file.hash) === null) {
        // A content row is added once and never changed (data contract §1): its journal entry
        // is what the sync carries; the local columns stay out of it.
        const row = {
          hash: file.hash,
          stored_name: file.storedName,
          size: file.size,
          mime: type.mime,
          extension: type.extension,
          kind: type.kind,
          created_at: intakeAt,
        };
        context.beforeWrite({
          table: ATTACHMENT_TABLES.file,
          op: "insert",
          row,
          previous: null,
        });
        run(
          `INSERT INTO attachment_file
             (hash, stored_name, size, mime, extension, kind, width, height, thumbnail, created_at,
              intake_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          row.hash,
          row.stored_name,
          row.size,
          row.mime,
          row.extension,
          row.kind,
          width,
          height,
          file.thumbnail,
          row.created_at,
          intakeAt
        );
        context.journal.append({
          table: ATTACHMENT_TABLES.file.name,
          rowId: row.hash,
          op: "insert",
          version: null,
          changes: Object.fromEntries(
            Object.entries(row)
              .filter(([column]) => column !== "hash")
              .map(([column, value]) => [column, [null, value]])
          ),
          at: row.created_at,
        });
      } else
        run(
          `UPDATE attachment_file SET
             width = coalesce(width, ?), height = coalesce(height, ?),
             thumbnail = coalesce(thumbnail, ?), intake_at = ?
           WHERE hash = ?`,
          width,
          height,
          file.thumbnail,
          intakeAt,
          file.hash
        );
      return findFile(file.hash) as StoredFile;
    });
  };

  const findFile: AttachmentStore["findFile"] = (hash) => {
    if (!isContentHash(hash))
      throw new TypeError("findFile: expected a SHA-256 hex digest");
    const row = get<FileRow>(
      "SELECT * FROM attachment_file WHERE hash = ?",
      hash
    );
    return row === undefined ? null : toFile(row);
  };

  const setThumbnail: AttachmentStore["setThumbnail"] = (input) => {
    const hash = (input as { hash?: unknown } | null)?.hash;
    if (!isContentHash(hash))
      throw new TypeError("setThumbnail.hash: expected a SHA-256 hex digest");
    const thumbnail = input.thumbnail;
    if (thumbnail !== null && thumbnail !== thumbnailFileName(hash))
      throw new TypeError(
        "setThumbnail.thumbnail: expected <hash>-thumb.jpg or null"
      );
    // A local column (data contract §2.6): this computer's thumbnail, never journaled.
    run(
      "UPDATE attachment_file SET thumbnail = ? WHERE hash = ?",
      thumbnail,
      hash
    );
  };

  const createDocument: AttachmentStore["createDocument"] = (input) => {
    if (typeof input !== "object" || input === null)
      throw new TypeError("createDocument: expected { entity, file? }");
    const entity = parseEntity(input.entity, "createDocument.entity");
    const version =
      input.file === undefined
        ? null
        : readVersion(input.file, "createDocument.file");
    const fields = {
      title:
        input.title === undefined && version !== null
          ? [...titleFromFileName(version.fileName)]
              .slice(0, MAX_TITLE)
              .join("")
          : parseText(input.title, "createDocument.title", {
              max: MAX_TITLE,
              required: true,
            }),
      category: parseText(input.category ?? "", "createDocument.category", {
        max: MAX_CATEGORY,
      }),
      note: parseText(input.note ?? "", "createDocument.note", {
        max: MAX_NOTE,
      }),
      expiresOn: parseDay(input.expiresOn ?? null, "createDocument.expiresOn"),
      tag: parseTag(input.tag ?? "", "createDocument.tag"),
      angle: parseText(input.angle ?? "", "createDocument.angle", {
        max: MAX_ANGLE,
      }),
      number: parseText(input.number ?? "", "createDocument.number", {
        max: MAX_NUMBER,
      }),
      issuedOn: parseDay(input.issuedOn ?? null, "createDocument.issuedOn"),
      takenOn: parseDay(input.takenOn ?? null, "createDocument.takenOn"),
    };
    const registry = readRegistry(input.registry, "createDocument.registry");
    const limit = input.maxDocuments ?? 0;
    if (!(Number.isSafeInteger(limit) && limit >= 0))
      throw new TypeError(
        "createDocument.maxDocuments: expected a whole number, 0 for no limit"
      );
    return transaction(() => {
      if (limit > 0) {
        const { count } = get<{ count: number }>(
          `SELECT COUNT(*) AS count FROM attachment_document
           WHERE entity_type = ? AND entity_id = ? AND deleted_at IS NULL`,
          entity.type,
          entity.id
        ) as { count: number };
        if (count >= limit)
          throw attachmentError(texts.tooMany(limit), "tooMany");
      }
      return insertDocument(entity, fields, version, registry);
    });
  };

  const findByContent: AttachmentStore["findByContent"] = (input) => {
    const entity = parseEntity(input?.entity, "findByContent.entity");
    if (!isContentHash(input.hash))
      throw new TypeError("findByContent.hash: expected a SHA-256 hex digest");
    const row = get<DocumentRow>(
      `${DOCUMENT_SELECT}
       WHERE d.entity_type = ? AND d.entity_id = ? AND d.deleted_at IS NULL AND v.file_hash = ?
       ORDER BY d.id LIMIT 1`,
      entity.type,
      entity.id,
      input.hash
    );
    return row === undefined ? null : toDocument(row);
  };

  const addVersion: AttachmentStore["addVersion"] = (input) => {
    const ref = parseRef(input, "addVersion");
    const version = readVersion(input.file, "addVersion.file");
    return transaction(() => {
      const document = requireWritable(ref.documentId);
      checkVersion(document, ref.version);
      // Every row counts, the removed ones too: a number is never given twice (§9.1).
      const { next } = get<{ next: number }>(
        "SELECT coalesce(MAX(no), 0) + 1 AS next FROM attachment_version WHERE document_id = ?",
        ref.documentId
      ) as { next: number };
      insertVersion(ref.documentId, next, version);
      documents.update(ref.documentId, ref.version, {
        current_no: next,
        file_name: version.fileName,
      });
      return requireDocument(ref.documentId);
    });
  };

  const setCurrentVersion: AttachmentStore["setCurrentVersion"] = (input) => {
    const ref = parseRef(input, "setCurrentVersion");
    const no = parseNo(input.no, "setCurrentVersion.no");
    return transaction(() => {
      checkVersion(requireWritable(ref.documentId), ref.version);
      const row = requireVersion(ref.documentId, no);
      documents.update(ref.documentId, ref.version, {
        current_no: no,
        file_name: row.file_name,
      });
      return requireDocument(ref.documentId);
    });
  };

  const deleteVersion: AttachmentStore["deleteVersion"] = (input) => {
    const ref = parseRef(input, "deleteVersion");
    const no = parseNo(input.no, "deleteVersion.no");
    return transaction(() => {
      const document = requireWritable(ref.documentId);
      checkVersion(document, ref.version);
      const row = requireVersion(ref.documentId, no);
      if (document.current?.no === no)
        throw attachmentError(texts.currentVersion, "currentVersion");
      // The version is a ledger row (data contract §9.1): it stays as it was. Taking it out is
      // the document's change, under its lock and in its journal, so undo can bring it back.
      const { removed } = get<{ removed: string }>(
        "SELECT removed_versions AS removed FROM attachment_document WHERE id = ?",
        ref.documentId
      ) as { removed: string };
      documents.update(ref.documentId, ref.version, {
        removed_versions: [...(JSON.parse(removed) as string[]), row.id].sort(),
      });
      return requireDocument(ref.documentId);
    });
  };

  const updateDocument: AttachmentStore["updateDocument"] = (input) => {
    const ref = parseRef(input, "updateDocument");
    const patch: DocumentPatch = parsePatch(
      input.patch,
      "updateDocument.patch"
    );
    return transaction(() => {
      requireWritable(ref.documentId);
      documents.update(ref.documentId, ref.version, {
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.category === undefined ? {} : { category: patch.category }),
        ...(patch.note === undefined ? {} : { note: patch.note }),
        ...(patch.expiresOn === undefined
          ? {}
          : { expires_on: patch.expiresOn }),
        ...(patch.tag === undefined ? {} : { tag: patch.tag }),
        ...(patch.angle === undefined ? {} : { angle: patch.angle }),
        ...(patch.number === undefined ? {} : { number: patch.number }),
        ...(patch.issuedOn === undefined ? {} : { issued_on: patch.issuedOn }),
        ...(patch.takenOn === undefined ? {} : { taken_on: patch.takenOn }),
      });
      return requireDocument(ref.documentId);
    });
  };

  const setLocked: AttachmentStore["setLocked"] = (input) => {
    const ref = parseRef(input, "setLocked");
    if (typeof input.locked !== "boolean")
      throw new TypeError("setLocked.locked: expected true or false");
    return transaction(() => {
      if (requireDocument(ref.documentId).deletedAt !== null)
        throw attachmentError(texts.deleted, "deleted");
      documents.update(ref.documentId, ref.version, { locked: input.locked });
      return requireDocument(ref.documentId);
    });
  };

  const removeDocument: AttachmentStore["removeDocument"] = (input) => {
    const ref = parseRef(input, "removeDocument");
    return transaction(() => {
      const document = requireDocument(ref.documentId);
      if (document.locked) throw attachmentError(texts.locked, "locked");
      if (document.deletedAt !== null) return document;
      documents.remove(ref.documentId, ref.version);
      return requireDocument(ref.documentId);
    });
  };

  const restoreDocument: AttachmentStore["restoreDocument"] = (input) => {
    const ref = parseRef(input, "restoreDocument");
    return transaction(() => {
      const document = requireDocument(ref.documentId);
      if (document.deletedAt === null) return document;
      documents.restore(ref.documentId, ref.version);
      return requireDocument(ref.documentId);
    });
  };

  const getDocument: AttachmentStore["getDocument"] = (id) =>
    findDocument(parseId(id, "getDocument"));

  const listDocuments: AttachmentStore["listDocuments"] = (input) => {
    const entity = parseEntity(input?.entity, "listDocuments.entity");
    const withDeleted = input.includeDeleted === true;
    const tag =
      input.tag === undefined ? null : parseTag(input.tag, "listDocuments.tag");
    return all<DocumentRow>(
      `${DOCUMENT_SELECT}
       WHERE d.entity_type = ? AND d.entity_id = ? ${withDeleted ? "" : "AND d.deleted_at IS NULL"}
         ${tag === null ? "" : "AND d.tag = ?"}
       ORDER BY d.id DESC`,
      entity.type,
      entity.id,
      ...(tag === null ? [] : [tag])
    ).map(toDocument);
  };

  const listVersions: AttachmentStore["listVersions"] = (id) => {
    const documentId = parseId(id, "listVersions");
    requireDocument(documentId);
    return all<VersionRow>(
      `SELECT ${VERSION_COLUMNS}
       FROM attachment_version v JOIN attachment_file f ON f.hash = v.file_hash
       JOIN attachment_document d ON d.id = v.document_id
       WHERE v.document_id = ? AND ${KEPT("v")} ORDER BY v.no DESC`,
      documentId
    ).map(toVersion);
  };

  const countDocuments: AttachmentStore["countDocuments"] = (input) => {
    const type = parseEntityType(
      input?.entityType,
      "countDocuments.entityType"
    );
    if (!Array.isArray(input.ids) || input.ids.length > MAX_COUNT_IDS)
      throw new TypeError(
        `countDocuments.ids: expected at most ${String(MAX_COUNT_IDS)} ids`
      );
    const ids = input.ids.map((id, index) =>
      parseId(id, `countDocuments.ids[${String(index)}]`)
    );
    const counts: Record<string, number> = Object.fromEntries(
      ids.map((id) => [id, 0])
    );
    for (const row of all<{ entity_id: string; count: number }>(
      `SELECT entity_id, COUNT(*) AS count FROM attachment_document
       WHERE entity_type = ? AND deleted_at IS NULL
         AND entity_id IN (SELECT value FROM json_each(?))
       GROUP BY entity_id`,
      type,
      JSON.stringify(ids)
    ))
      counts[row.entity_id] = row.count;
    return counts;
  };

  const search: AttachmentStore["search"] = (input) => {
    const text = parseText(input?.text, "search.text", { max: 200 });
    const limit = input.limit ?? 50;
    if (!(Number.isSafeInteger(limit) && limit >= 1 && limit <= MAX_SEARCH))
      throw new TypeError(`search.limit: expected 1 to ${String(MAX_SEARCH)}`);
    const conditions = ["d.deleted_at IS NULL"];
    const params: SqlValue[] = [];
    // Each word matches the start of a word of the folded `search` (data contract §8.1).
    for (const word of searchWords(text, MAX_SEARCH_WORDS)) {
      conditions.push("(' ' || d.search) LIKE ?");
      params.push(`% ${word}%`);
    }
    if (input.entityType !== undefined) {
      conditions.push("d.entity_type = ?");
      params.push(parseEntityType(input.entityType, "search.entityType"));
    }
    if (input.category !== undefined) {
      conditions.push("d.category = ?");
      params.push(
        parseText(input.category, "search.category", { max: MAX_CATEGORY })
      );
    }
    return all<DocumentRow>(
      `${DOCUMENT_SELECT} WHERE ${conditions.join(" AND ")} ORDER BY d.updated_at DESC, d.id DESC LIMIT ?`,
      ...params,
      limit
    ).map(toDocument);
  };

  const copyDocuments: AttachmentStore["copyDocuments"] = (input) => {
    const from = parseEntity(input?.from, "copyDocuments.from");
    const to = parseEntity(input.to, "copyDocuments.to");
    return transaction(() =>
      listDocuments({ entity: from })
        .reverse()
        .map((source) =>
          insertDocument(
            to,
            {
              title: source.title,
              category: source.category,
              note: source.note,
              expiresOn: source.expiresOn,
              tag: source.tag,
              angle: source.angle,
              number: source.number,
              issuedOn: source.issuedOn,
              takenOn: source.takenOn,
            },
            source.current === null
              ? null
              : {
                  hash: source.current.hash,
                  fileName: source.current.fileName,
                  note: source.current.note,
                  source: source.current.source,
                  capturedAt: source.current.capturedAt,
                }
          )
        )
    );
  };

  const pageDocuments: AttachmentStore["pageDocuments"] = (input) => {
    const afterId =
      input?.afterId === null
        ? ""
        : parseId(input?.afterId, "pageDocuments.afterId");
    const limit = input.limit ?? MAX_SEARCH;
    if (!(Number.isSafeInteger(limit) && limit >= 1 && limit <= MAX_SEARCH))
      throw new TypeError(
        `pageDocuments.limit: expected 1 to ${String(MAX_SEARCH)}`
      );
    return all<DocumentRow>(
      `${DOCUMENT_SELECT} WHERE d.id > ? AND d.deleted_at IS NULL ORDER BY d.id LIMIT ?`,
      afterId,
      limit
    ).map(toDocument);
  };

  const listExpiring: AttachmentStore["listExpiring"] = (input) => {
    const until = parseDay(input?.until, "listExpiring.until");
    if (until === null)
      throw new TypeError("listExpiring.until: expected a day YYYY-MM-DD");
    const params: SqlValue[] = [until];
    let filter = "";
    if (input.entityType !== undefined) {
      filter = "AND d.entity_type = ?";
      params.push(parseEntityType(input.entityType, "listExpiring.entityType"));
    }
    return all<DocumentRow>(
      `${DOCUMENT_SELECT}
       WHERE d.expires_on IS NOT NULL AND d.expires_on <= ? AND d.deleted_at IS NULL ${filter}
       ORDER BY d.expires_on, d.id`,
      ...params
    ).map(toDocument);
  };

  const disposeDocument: AttachmentStore["disposeDocument"] = (input) => {
    const documentId = parseId(input?.documentId, "disposeDocument.documentId");
    const reason = parseText(input.reason, "disposeDocument.reason", {
      max: MAX_REASON,
      required: true,
    });
    return transaction(() => {
      // In the bin or not, locked or not: a destruction the program's disposal list approved.
      requireDocument(documentId);
      const rows = all<{ id: string; hash: string }>(
        "SELECT id, file_hash AS hash FROM attachment_version WHERE document_id = ? ORDER BY no",
        documentId
      );
      // The versions first: they point at the document.
      for (const version of rows)
        purgeRecord(context, {
          table: ATTACHMENT_TABLES.version,
          id: version.id,
          reason,
        });
      purgeRecord(context, {
        table: ATTACHMENT_TABLES.document,
        id: documentId,
        reason,
      });
      // The names the destroyed versions gave their files leave the full-text index at once,
      // also for a file no version uses any more (it keeps only its own extracted text).
      for (const hash of new Set(rows.map((row) => row.hash))) indexFile(hash);
      return rows.length;
    });
  };

  const pruneFiles: AttachmentStore["pruneFiles"] = (input) => {
    const olderThan =
      input?.olderThan === undefined
        ? null
        : parseInstant(input.olderThan, "pruneFiles.olderThan");
    const keep = input?.keep ?? [];
    if (
      !Array.isArray(keep) ||
      keep.length > MAX_KEEP ||
      !keep.every((hash) => isContentHash(hash))
    )
      throw new TypeError(
        `pruneFiles.keep: expected at most ${String(MAX_KEEP)} SHA-256 hex digests`
      );
    return transaction(() => {
      const rows = all<{
        hash: string;
        stored_name: string;
        thumbnail: string | null;
      }>(
        `SELECT hash, stored_name, thumbnail FROM attachment_file
         WHERE NOT EXISTS (SELECT 1 FROM attachment_version v WHERE v.file_hash = attachment_file.hash)
           AND hash NOT IN (SELECT value FROM json_each(?))
           ${olderThan === null ? "" : "AND coalesce(intake_at, created_at) <= ?"}
         ORDER BY hash`,
        JSON.stringify(keep),
        ...(olderThan === null ? [] : [olderThan])
      );
      // A content row nothing refers to goes in the cleanup (data contract §1); the same content
      // attached again is recorded again under the same key.
      for (const row of rows) {
        deleteFromSearchIndex(
          all,
          `DELETE FROM attachment_file_fts WHERE rowid =
             (SELECT rowid FROM attachment_file_search_row WHERE hash = ?)`,
          row.hash
        );
        run("DELETE FROM attachment_file_search_row WHERE hash = ?", row.hash);
        run("DELETE FROM attachment_file WHERE hash = ?", row.hash);
      }
      return rows.flatMap((row) =>
        row.thumbnail === null
          ? [row.stored_name]
          : [row.stored_name, row.thumbnail]
      );
    });
  };

  const fileNames: AttachmentStore["fileNames"] = () => attachmentFileNames(db);

  const setExtractedText: AttachmentStore["setExtractedText"] = (input) => {
    const hash = recordedHash(
      (input as { hash?: unknown } | null)?.hash,
      "setExtractedText.hash"
    );
    const text =
      input.text === null
        ? null
        : parseText(input.text, "setExtractedText.text", {
            max: MAX_EXTRACTED,
          });
    transaction(() => {
      // A local column (data contract §2.6): this computer's reading, never journaled.
      run(
        "UPDATE attachment_file SET extracted_text = ? WHERE hash = ?",
        text === "" ? null : text,
        hash
      );
      indexFile(hash);
    });
  };

  const extractedText: AttachmentStore["extractedText"] = (hash) =>
    (
      get<{ text: string | null }>(
        "SELECT extracted_text AS text FROM attachment_file WHERE hash = ?",
        recordedHash(hash, "extractedText")
      ) as { text: string | null }
    ).text;

  const searchText: AttachmentStore["searchText"] = (input) => {
    const text = parseText(input?.text, "searchText.text", { max: 200 });
    const limit = input.limit ?? 50;
    if (!(Number.isSafeInteger(limit) && limit >= 1 && limit <= MAX_SEARCH))
      throw new TypeError(
        `searchText.limit: expected 1 to ${String(MAX_SEARCH)}`
      );
    const types =
      input.entityTypes === undefined
        ? null
        : entityTypes(input.entityTypes, "searchText.entityTypes");
    const query = ftsQuery(text, MAX_SEARCH_WORDS);
    if (query === null) return [];
    return all<{ hash: string; extracted: string | null }>(
      `SELECT r.hash, f.extracted_text AS extracted
       FROM attachment_file_fts x
       JOIN attachment_file_search_row r ON r.rowid = x.rowid
       JOIN attachment_file f ON f.hash = r.hash
       WHERE attachment_file_fts MATCH ?
         AND EXISTS (SELECT 1 FROM attachment_document d JOIN attachment_version k ON k.document_id = d.id
                     WHERE k.file_hash = r.hash AND d.deleted_at IS NULL AND ${KEPT("k")}
                       ${types === null ? "" : "AND d.entity_type IN (SELECT value FROM json_each(?))"})
       ORDER BY x.rank, r.hash LIMIT ?`,
      query,
      ...(types === null ? [] : [JSON.stringify(types)]),
      limit
    ).map(({ hash, extracted }) => ({
      hash,
      // The words are in the text or, failing that, in a name: the index holds nothing else.
      snippet: (textSnippet(extracted ?? "", text) ??
        textSnippet(namesOf(hash).join(" "), text)) as TextSnippet,
      documents: holding(hash, types),
    }));
  };

  const rebuildTextIndex: AttachmentStore["rebuildTextIndex"] = () =>
    transaction(() => {
      deleteFromSearchIndex(all, "DELETE FROM attachment_file_fts");
      run("DELETE FROM attachment_file_search_row");
      for (const { hash } of all<{ hash: string }>(
        "SELECT hash FROM attachment_file ORDER BY hash"
      ))
        indexFile(hash);
      return (
        get<{ count: number }>(
          "SELECT COUNT(*) AS count FROM attachment_file_search_row"
        ) as { count: number }
      ).count;
    });

  const documentsWithFile: AttachmentStore["documentsWithFile"] = (input) => {
    const hash = (input as { hash?: unknown } | null)?.hash;
    if (!isContentHash(hash))
      throw new TypeError(
        "documentsWithFile.hash: expected a SHA-256 hex digest"
      );
    return holding(hash, null);
  };

  const requiredDocuments: AttachmentStore["requiredDocuments"] = (input) => {
    if (typeof input !== "object" || input === null)
      throw new TypeError(
        "requiredDocuments: expected { entities, requirements?, today }"
      );
    const today = parseDay(input.today, "requiredDocuments.today");
    if (today === null)
      throw new TypeError("requiredDocuments.today: expected a day YYYY-MM-DD");
    if (!Array.isArray(input.entities) || input.entities.length > MAX_COUNT_IDS)
      throw new TypeError(
        `requiredDocuments.entities: expected at most ${String(MAX_COUNT_IDS)} records`
      );
    const requirements = input.requirements ?? {};
    if (
      input.requirements === null ||
      typeof requirements !== "object" ||
      Array.isArray(requirements)
    )
      throw new TypeError(
        "requiredDocuments.requirements: expected { <record type>: [types] }"
      );
    const categories = (value: unknown, where: string): RequiredDocument[] => {
      if (!Array.isArray(value))
        throw new TypeError(`${where}: expected a list of document types`);
      return value.map((given: unknown, index) => {
        const at = `${where}[${String(index)}]`;
        const isMarked = typeof given === "object" && given !== null;
        const { category, withoutFile } = (
          isMarked ? given : { category: given }
        ) as { category: unknown; withoutFile?: unknown };
        if (withoutFile !== undefined && typeof withoutFile !== "boolean")
          throw new TypeError(`${at}.withoutFile: expected true or false`);
        return {
          category: parseText(category, at, {
            max: MAX_CATEGORY,
            required: true,
          }),
          withoutFile: withoutFile ?? false,
        };
      });
    };
    return input.entities.map((given, index) => {
      const where = `requiredDocuments.entities[${String(index)}]`;
      const entity = parseEntity(given, where);
      const required =
        given.required === undefined
          ? categories(
              requirements[entity.type] ?? [],
              `requiredDocuments.requirements.${entity.type}`
            )
          : categories(given.required, `${where}.required`);
      return {
        entity,
        ...requiredDocumentsStatus({
          required,
          documents: listDocuments({ entity }),
          today,
        }),
      };
    });
  };

  const listRegistry: AttachmentStore["listRegistry"] = (input) => {
    if (typeof input !== "object" || input === null)
      throw new TypeError("listRegistry: expected a query");
    const conditions = ["d.direction IS NOT NULL", "d.deleted_at IS NULL"];
    const params: SqlValue[] = [];
    if (input.direction !== undefined) {
      if (input.direction !== "incoming" && input.direction !== "outgoing")
        throw new TypeError(
          "listRegistry.direction: expected incoming or outgoing"
        );
      conditions.push("d.direction = ?");
      params.push(input.direction);
    }
    for (const [key, sign] of [
      ["from", ">="],
      ["until", "<="],
    ] as const) {
      if (input[key] === undefined) continue;
      const day = parseDay(input[key], `listRegistry.${key}`);
      if (day === null)
        throw new TypeError(`listRegistry.${key}: expected a day YYYY-MM-DD`);
      conditions.push(`d.registry_on ${sign} ?`);
      params.push(day);
    }
    if (input.entity !== undefined) {
      const entity = parseEntity(input.entity, "listRegistry.entity");
      conditions.push("d.entity_type = ? AND d.entity_id = ?");
      params.push(entity.type, entity.id);
    }
    const limit = input.limit ?? MAX_SEARCH;
    const offset = input.offset ?? 0;
    if (!(Number.isSafeInteger(limit) && limit >= 1 && limit <= MAX_SEARCH))
      throw new TypeError(
        `listRegistry.limit: expected 1 to ${String(MAX_SEARCH)}`
      );
    if (!(Number.isSafeInteger(offset) && offset >= 0))
      throw new TypeError("listRegistry.offset: expected a whole number");
    return all<DocumentRow>(
      `${DOCUMENT_SELECT} WHERE ${conditions.join(" AND ")}
       ORDER BY d.registry_on, d.id LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset
    ).map(toDocument);
  };

  const nextRegistryNo: AttachmentStore["nextRegistryNo"] = (input) => {
    if (typeof input !== "object" || input === null)
      throw new TypeError("nextRegistryNo: expected { direction, on }");
    if (input.direction !== "incoming" && input.direction !== "outgoing")
      throw new TypeError(
        "nextRegistryNo.direction: expected incoming or outgoing"
      );
    const on = parseDay(input.on, "nextRegistryNo.on");
    if (on === null)
      throw new TypeError("nextRegistryNo.on: expected a day YYYY-MM-DD");
    const year = on.slice(0, 4);
    // Read only: nothing is taken, so a number announced and never used leaves no gap.
    return sequences.format(
      sequences.peek(registryKey(input.direction, year)) + 1,
      REGISTRY_FORMAT(year)
    );
  };

  const cancelRegistry: AttachmentStore["cancelRegistry"] = (input) => {
    const ref = parseRef(input, "cancelRegistry");
    const note = parseText(input.note, "cancelRegistry.note", {
      max: MAX_NOTE,
      required: true,
    });
    if ([...note].length < MIN_CANCEL_NOTE)
      throw new TypeError(
        `cancelRegistry.note: expected at least ${String(MIN_CANCEL_NOTE)} characters`
      );
    return transaction(() => {
      const document = requireDocument(ref.documentId);
      if (document.deletedAt !== null)
        throw attachmentError(texts.deleted, "deleted");
      if (document.registry === null)
        throw new TypeError(
          "cancelRegistry: the document is not a correspondence registry entry"
        );
      if (document.registry.cancelledAt !== null) return document;
      documents.update(ref.documentId, ref.version, {
        cancelled_at: context.now(),
        cancel_note: note,
      });
      return requireDocument(ref.documentId);
    });
  };

  return {
    ...createSubjectMover(context),
    putFile,
    findFile,
    setThumbnail,
    createDocument,
    findByContent,
    addVersion,
    setCurrentVersion,
    deleteVersion,
    updateDocument,
    setLocked,
    removeDocument,
    restoreDocument,
    getDocument,
    listDocuments,
    listVersions,
    countDocuments,
    search,
    copyDocuments,
    pageDocuments,
    listExpiring,
    disposeDocument,
    pruneFiles,
    fileNames,
    setExtractedText,
    extractedText,
    searchText,
    rebuildTextIndex,
    documentsWithFile,
    requiredDocuments,
    listRegistry,
    nextRegistryNo,
    cancelRegistry,
  };
};

export type { AttachmentStore, AttachmentStoreOptions };
export { createAttachmentStore };
