import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "attachment_";

// The module's tables as `@handijitcom/data`'s table registry knows them (data contract §1, §14):
// the class of each, its columns with their types, the local columns and the fields folded into
// `search`. The store, the sync and the export archive read these
// declarations; `ATTACHMENT_SCHEMA_SQL` makes the same tables.

const file = defineTable({
  name: "attachment_file",
  prefix: PREFIX,
  class: "content",
  columns: {
    hash: { type: "hash", specName: "ozet" },
    stored_name: { type: "text", specName: "dosya_adi" },
    size: { type: "integer", specName: "boyut" },
    mime: { type: "text", specName: "mime" },
    extension: { type: "text", specName: "uzanti" },
    kind: { type: "text", specName: "tur" },
    width: { type: "integer", nullable: true, local: true },
    height: { type: "integer", nullable: true, local: true },
    thumbnail: { type: "text", nullable: true, local: true },
    created_at: { type: "instant", specName: "olusturma_zamani" },
    extracted_text: {
      type: "text",
      nullable: true,
      local: true,
      specName: "cikarilan_metin",
    },
    intake_at: { type: "instant", nullable: true, local: true },
  },
  description:
    "A content stored once in the files folder, keyed by its SHA-256; documents of any record share it. This computer's size in pixels, thumbnail, extracted text (the local OCR output) and the last time it recorded the file (the cleanup's grace time counts from it) are local.",
});

const searchRow = defineTable({
  name: "attachment_file_search_row",
  prefix: PREFIX,
  class: "derived",
  columns: {
    rowid: { type: "integer" },
    hash: { type: "hash" },
  },
  key: ["rowid"],
  description:
    "This installation's integer key of a stored file in the full-text index `attachment_file_fts` (extracted text and file names; rebuilt, never synced).",
});

const document = defineTable({
  name: "attachment_document",
  prefix: PREFIX,
  class: "main",
  columns: {
    entity_type: { type: "text", specName: "kayit_turu" },
    entity_id: { type: "id", specName: "kayit_id" },
    title: { type: "text", specName: "baslik" },
    category: { type: "text", specName: "belge_turu" },
    note: { type: "text", specName: "aciklama" },
    locked: { type: "boolean", specName: "kilitli" },
    expires_on: { type: "date", nullable: true, specName: "gecerlilik_bitis" },
    tag: { type: "text", specName: "etiket" },
    angle: { type: "text", specName: "aci" },
    number: { type: "text", specName: "belge_no" },
    issued_on: { type: "date", nullable: true, specName: "verilis_tarihi" },
    direction: { type: "text", nullable: true, specName: "yon" },
    registry_no: { type: "text", nullable: true, specName: "sayi" },
    registry_on: { type: "date", nullable: true, specName: "evrak_tarihi" },
    cancelled_at: { type: "instant", nullable: true, specName: "iptal_zamani" },
    cancel_note: { type: "text", specName: "iptal_notu" },
    current_no: { type: "integer", specName: "gecerli_surum_no" },
    file_name: { type: "text", specName: "dosya_adi" },
    removed_versions: { type: "json", specName: "kaldirilan_surumler" },
    created_by: { type: "text", nullable: true, specName: "olusturan" },
    taken_on: { type: "date", nullable: true, specName: "cekim_tarihi" },
  },
  search: ["title", "category", "note", "file_name", "number", "registry_no"],
  description:
    "A document attached to a record (`entity_type`, `entity_id`): title, type, note, lock, expiry day, tag and angle, its own number and issue day, the day a picture was taken, its correspondence registry entry (direction, number, day, cancellation), the current version's number and file name, and the ids of the versions the user took out of it (a JSON array; the version rows stay).",
});

const version = defineTable({
  name: "attachment_version",
  prefix: PREFIX,
  class: "ledger",
  columns: {
    document_id: { type: "id", references: "attachment_document" },
    no: { type: "integer", specName: "surum_no" },
    file_hash: {
      type: "hash",
      references: "attachment_file",
      specName: "dosya_ozeti",
    },
    file_name: { type: "text", specName: "dosya_adi" },
    note: { type: "text", specName: "aciklama" },
    source: { type: "text", specName: "kaynak" },
    captured_at: { type: "instant", nullable: true, specName: "cekim_zamani" },
    created_by: { type: "text", nullable: true, specName: "ekleyen" },
  },
  description:
    "A version of a document: a stored file under the name it had, its source and when it was taken. Never changed or deleted; taking it out of the document is the document's change.",
});

/**
 * The module's tables in sync order (files, documents, versions), the full-text index's keys
 * (derived) and the version table
 * `migrateAttachmentSchema` writes (`attachment_schema`, auxiliary): `@handijitcom/data`'s table
 * definitions, read by the store, a program's registry (`createTableRegistry` after
 * `DATA_TABLES`), and the sync.
 */
const ATTACHMENT_TABLES = Object.freeze({
  file,
  document,
  version,
  searchRow,
  schema: schemaTable(PREFIX),
});

export { ATTACHMENT_TABLES };
