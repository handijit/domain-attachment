import { mkdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { columnsOf, compareLedgerRows, mergeRows } from "@handijitcom/data";
import type { Row, TableDefinition } from "@handijitcom/data";
import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { storedFileName, thumbnailFileName } from "../../lib/index";
import {
  createAttachmentStore,
  ATTACHMENT_TABLES,
  migrateAttachmentSchema,
} from "../../lib/sqlite";
import { entity } from "../support/ids";
import { NOW } from "../support/sqlite";

// What `program-tools verify contract` reads after the tests (data contract §14): a migrated
// sample database with rows written through the package's own API, the migration evidence and
// the evidence that the synced tables travel between two files.

const SAMPLE = fileURLToPath(
  new URL("../../test-results/contract.sqlite", import.meta.url)
);

const hashOf = (seed: number): string => seed.toString(16).padStart(64, "0");

const open = (path = ":memory:", start = NOW) => {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migrateAttachmentSchema(db);
  let time = start;
  const context = createDataContext(db, {
    now: () => (time += 1_000),
    actor: () => "0193a3c4-7e21-7a3b-9c4d-0000000000aa",
  });
  const store = createAttachmentStore(context);
  for (const seed of [1, 2, 3])
    store.putFile({
      hash: hashOf(seed),
      storedName: storedFileName(hashOf(seed), seed === 3 ? "jpg" : "pdf"),
      size: 1000 + seed,
      mime: "",
      extension: seed === 3 ? "jpg" : "pdf",
      kind: "pdf",
      width: seed === 3 ? 800 : null,
      height: seed === 3 ? 600 : null,
      thumbnail: seed === 3 ? thumbnailFileName(hashOf(seed)) : null,
    });
  return { db, store };
};

const synced = Object.values(ATTACHMENT_TABLES).filter(
  (table) => table.syncable
);
const columnsFor = (table: TableDefinition): string[] =>
  Object.keys(columnsOf(table)).filter(
    (name) => table.columns[name]?.local !== true
  );
const keyOf = (table: TableDefinition): string => table.key[0] as string;

const rowsOf = (db: DatabaseSync, table: TableDefinition): Row[] =>
  db
    .prepare(
      `SELECT ${columnsFor(table).join(", ")} FROM ${table.name} ORDER BY ${keyOf(table)}`
    )
    .all() as Row[];

/** Writes rows into a file as a sync package's apply step would: by key, every synced column. */
const apply = (
  db: DatabaseSync,
  table: TableDefinition,
  rows: readonly Row[]
): void => {
  const columns = columnsFor(table);
  const key = keyOf(table);
  const upsert = db.prepare(
    `INSERT INTO ${table.name} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})
     ON CONFLICT (${key}) DO UPDATE SET ${columns
       .filter((name) => name !== key)
       .map((name) => `${name} = excluded.${name}`)
       .join(", ")}`
  );
  for (const row of rows)
    upsert.run(...columns.map((name) => row[name] as string | number | null));
};

/** A whole package from one file applied to another, in the registry's sync order. */
const applyAll = (from: DatabaseSync, to: DatabaseSync): void => {
  to.exec("PRAGMA defer_foreign_keys = ON");
  to.exec("BEGIN");
  for (const table of synced) apply(to, table, rowsOf(from, table));
  to.exec("COMMIT");
};

describe("the data contract's evidence", () => {
  test("writes the sample database the contract gate reads", () => {
    rmSync(SAMPLE, { force: true });
    mkdirSync(fileURLToPath(new URL("../../test-results/", import.meta.url)), {
      recursive: true,
    });
    const { db, store } = open(SAMPLE);
    const invoice = store.createDocument({
      entity: entity(1, "belge.document"),
      category: "fatura",
      note: "Şubat",
      expiresOn: "2027-02-28",
      file: {
        hash: hashOf(1),
        fileName: "Fatura.pdf",
        source: "scan",
        capturedAt: "2026-02-01T09:30:00.000Z",
      },
    });
    const updated = store.addVersion({
      documentId: invoice.id,
      version: invoice.version,
      file: { hash: hashOf(2), fileName: "Fatura düzeltilmiş.pdf" },
    });
    store.setLocked({
      documentId: invoice.id,
      version: updated.version,
      locked: true,
    });
    const photo = store.createDocument({
      entity: entity(2, "product.product"),
      file: { hash: hashOf(3), fileName: "Ürün.jpg", source: "camera" },
    });
    store.removeDocument({ documentId: photo.id, version: photo.version });
    db.close();
  });

  test("migrates an empty database to the module's tables, once", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(migrateAttachmentSchema(db)).toEqual({ from: 0, to: 2 });
    expect(migrateAttachmentSchema(db)).toEqual({ from: 2, to: 2 });
  });

  test("round trip of files, documents and versions between two files through a sync package's apply and merge", () => {
    const a = open(":memory:", NOW);
    const b = open(":memory:", NOW + 500);
    const document = a.store.createDocument({
      entity: entity(1, "belge.document"),
      title: "Sözleşme",
      file: { hash: hashOf(1), fileName: "sozlesme.pdf" },
    });
    // The package from A applied to B: the same rows, B's own thumbnails and sizes kept.
    applyAll(a.db, b.db);
    for (const table of synced)
      expect(rowsOf(b.db, table)).toEqual(rowsOf(a.db, table));
    expect(b.store.getDocument(document.id)).toEqual(
      a.store.getDocument(document.id)
    );
    expect(b.store.findFile(hashOf(3))?.thumbnail).toBe(
      thumbnailFileName(hashOf(3))
    );

    // Both change the document: the note on A, the expiry day on B; a three-way merge keeps both.
    const base = rowsOf(a.db, ATTACHMENT_TABLES.document)[0] as Row;
    a.store.updateDocument({
      documentId: document.id,
      version: 1,
      patch: { note: "imzalı" },
    });
    b.store.updateDocument({
      documentId: document.id,
      version: 1,
      patch: { expiresOn: "2027-12-31" },
    });
    const merged = mergeRows({
      table: ATTACHMENT_TABLES.document,
      base,
      local: {
        row: rowsOf(b.db, ATTACHMENT_TABLES.document)[0] as Row,
        node: "b",
      },
      incoming: {
        row: rowsOf(a.db, ATTACHMENT_TABLES.document)[0] as Row,
        node: "a",
      },
      mergedAt: new Date(NOW + 60_000).toISOString(),
    });
    expect(merged.outcome).toBe("merged");
    apply(a.db, ATTACHMENT_TABLES.document, [merged.row]);
    apply(b.db, ATTACHMENT_TABLES.document, [merged.row]);
    for (const { store } of [a, b])
      expect(store.getDocument(document.id)).toMatchObject({
        note: "imzalı",
        expiresOn: "2027-12-31",
      });

    // A version added on B travels back; its ledger row agrees on both sides.
    const current = b.store.getDocument(document.id)?.version as number;
    const versioned = b.store.addVersion({
      documentId: document.id,
      version: current,
      file: { hash: hashOf(2), fileName: "sozlesme-2.pdf" },
    });
    applyAll(b.db, a.db);
    const row = (db: DatabaseSync): Row =>
      rowsOf(db, ATTACHMENT_TABLES.version).find(
        (candidate) => candidate.id === versioned.current?.id
      ) as Row;
    expect(
      compareLedgerRows(
        ATTACHMENT_TABLES.version,
        { row: row(a.db), node: "a" },
        { row: row(b.db), node: "b" }
      ).outcome
    ).toBe("same");
    for (const table of synced)
      expect(rowsOf(a.db, table)).toEqual(rowsOf(b.db, table));
    expect(a.store.getDocument(document.id)?.current).toMatchObject({
      no: 2,
      fileName: "sozlesme-2.pdf",
    });
  });
});
