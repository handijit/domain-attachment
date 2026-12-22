import {
  COMMON_COLUMNS_SQL,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type {
  ModuleStep,
  SqlConnection,
  Transaction,
} from "@handijitcom/data/sqlite";

import { attachmentFiles } from "./attachment-file-names";
import { ATTACHMENT_TABLES } from "./tables";

/**
 * The module's tables (data contract §2–§6; declared in `ATTACHMENT_TABLES`).
 *
 * - `attachment_file` is content-addressed: keyed by the SHA-256 of the stored bytes, never
 *   changed, the same on every computer and carried with its file by the sync. `width`,
 *   `height`, `thumbnail`, `extracted_text` (the text the local OCR read out of the file) and
 *   `intake_at` (the last time this computer recorded the file; the cleanup's grace time counts
 *   from it, or from `created_at` for a row the sync brought) are this computer's (local
 *   columns).
 * - `attachment_file_fts`: a contentless FTS5 index (derived, rebuilt, never synced) of each
 *   file's extracted text and the names its versions gave it, folded as data's `searchText`
 *   folds; `attachment_file_search_row` keeps each file's integer key in it.
 * - `attachment_document` (main) carries the common columns: a UUIDv7 `id`, `version` (the
 *   optimistic lock; adding, choosing or taking out a version moves it too), ISO 8601
 *   `created_at` and `updated_at`, and `deleted_at` for the bin. It points at its owner with a
 *   polymorphic reference (`entity_type` `<short name>.<entity>`: `workorder.work_order`,
 *   `party.account`, `asset.asset`; `entity_id` a UUIDv7). It keeps a photo's `tag` and `angle`,
 *   the day a picture was taken (`taken_on`), a time-limited document's `number` and `issued_on`, the correspondence registry entry
 *   (`direction`, `registry_no`, `registry_on`, `cancelled_at`, `cancel_note`), the current
 *   version's number and file name (the folded `search` covers them) and `removed_versions`,
 *   the ids of the versions taken out of it (a JSON array).
 * - `attachment_version` (ledger) is only ever added to, never changed or deleted; a version
 *   number is unique within its document and never given twice.
 */
const ATTACHMENT_SCHEMA_SQL = `
CREATE TABLE attachment_file (
  hash TEXT PRIMARY KEY CHECK (length(hash) = 64),
  stored_name TEXT NOT NULL UNIQUE,
  size INTEGER NOT NULL CHECK (size >= 0),
  mime TEXT NOT NULL,
  extension TEXT NOT NULL,
  kind TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  thumbnail TEXT,
  created_at TEXT NOT NULL,
  extracted_text TEXT,
  intake_at TEXT
);

CREATE TABLE attachment_file_search_row (
  rowid INTEGER PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE CHECK (length(hash) = 64)
);
CREATE VIRTUAL TABLE attachment_file_fts USING fts5 (
  text,
  content = '',
  contentless_delete = 1,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '1 2 3'
);

CREATE TABLE attachment_document (
  ${COMMON_COLUMNS_SQL},
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL CHECK (length(entity_id) = 36),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
  expires_on TEXT,
  tag TEXT NOT NULL DEFAULT '',
  angle TEXT NOT NULL DEFAULT '',
  number TEXT NOT NULL DEFAULT '',
  issued_on TEXT,
  direction TEXT CHECK (direction IS NULL OR direction IN ('incoming', 'outgoing')),
  registry_no TEXT,
  registry_on TEXT,
  cancelled_at TEXT,
  cancel_note TEXT NOT NULL DEFAULT '',
  current_no INTEGER NOT NULL DEFAULT 1 CHECK (current_no >= 1),
  file_name TEXT NOT NULL,
  removed_versions TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(removed_versions) AND json_type(removed_versions) = 'array'),
  created_by TEXT,
  ${SEARCH_COLUMN_SQL}
);
CREATE INDEX attachment_document_entity_idx ON attachment_document (entity_type, entity_id)
  WHERE deleted_at IS NULL;
CREATE INDEX attachment_document_tag_idx ON attachment_document (entity_type, entity_id, tag)
  WHERE deleted_at IS NULL;
CREATE INDEX attachment_document_expiry_idx ON attachment_document (expires_on)
  WHERE expires_on IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX attachment_document_registry_idx ON attachment_document (registry_on, direction)
  WHERE direction IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE attachment_version (
  ${COMMON_COLUMNS_SQL},
  document_id TEXT NOT NULL REFERENCES attachment_document (id),
  no INTEGER NOT NULL CHECK (no >= 1),
  file_hash TEXT NOT NULL REFERENCES attachment_file (hash),
  file_name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'file'
    CHECK (source IN ('file', 'scan', 'camera', 'paste', 'import', 'generated')),
  captured_at TEXT,
  created_by TEXT
);
CREATE UNIQUE INDEX attachment_version_no_idx ON attachment_version (document_id, no);
CREATE INDEX attachment_version_file_idx ON attachment_version (file_hash);
`;

/**
 * Every step, in order: step `n` takes the tables from version `n - 1` to `n`. The tables are
 * one step: no file was made before 1.0.0.
 */
const ATTACHMENT_SCHEMA_STEPS: readonly ModuleStep[] = [
  ATTACHMENT_SCHEMA_SQL,
  // 1.12: the day a picture was taken, as somebody wrote it.
  "ALTER TABLE attachment_document ADD COLUMN taken_on TEXT;",
];

/** The version this package's store expects. */
const ATTACHMENT_SCHEMA_VERSION = ATTACHMENT_SCHEMA_STEPS.length;

/** Options of `migrateAttachmentSchema`. */
type MigrateAttachmentOptions = {
  /** The host's transaction helper; default savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the module's tables to `ATTACHMENT_SCHEMA_VERSION` with `@handijitcom/data`'s module
 * migration (`migrateModule`, version in `attachment_schema`), inside one transaction. Idempotent.
 * Call it from a step of the host's migration chain after `migrateDataTables` (the store writes
 * data's journal), never on its own at start-up. A database newer than this package throws
 * data's `SchemaTooNewError` instead of being changed.
 */
const migrateAttachmentSchema = (
  db: SqlConnection,
  { transaction }: MigrateAttachmentOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "attachment",
    steps: ATTACHMENT_SCHEMA_STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/** The version of the module's tables in `db` (0: none). Reads only. */
const attachmentSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "attachment");

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`, ORTAK §8): every engine declares it from here, so its name, layer, tables
 * and steps never drift between engines. It references no other module's tables (`after` is
 * empty). `files` gives the attachments to every backup (engine-kit 2.5).
 */
const ATTACHMENT_MODULE = Object.freeze({
  name: "attachment",
  layer: "domain",
  tables: Object.freeze(Object.values(ATTACHMENT_TABLES)),
  steps: ATTACHMENT_SCHEMA_STEPS,
  after: Object.freeze([]),
  files: attachmentFiles,
} as const);

export type { MigrateAttachmentOptions };
export {
  ATTACHMENT_MODULE,
  ATTACHMENT_SCHEMA_SQL,
  ATTACHMENT_SCHEMA_STEPS,
  ATTACHMENT_SCHEMA_VERSION,
  attachmentSchemaVersion,
  migrateAttachmentSchema,
};
