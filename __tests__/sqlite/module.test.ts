import { DatabaseSync } from "node:sqlite";

import {
  migrateDataTables,
  migrateModule,
  moduleSchemaVersion,
} from "@handijitcom/data/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import { describe, expect, test } from "vitest";

import {
  ATTACHMENT_MODULE,
  ATTACHMENT_SCHEMA_VERSION,
  ATTACHMENT_TABLES,
  attachmentFileNames,
  createAttachmentStore,
} from "../../lib/sqlite";
import { thumbnailFileName } from "../../lib/index";
import { entity } from "../support/ids";
import { openTestDatabase } from "../support/sqlite";

describe("ATTACHMENT_MODULE", () => {
  test("should declare the module an engine's migration chain takes, frozen", () => {
    expect(ATTACHMENT_MODULE.name).toBe("attachment");
    expect(ATTACHMENT_MODULE.layer).toBe("domain");
    expect(ATTACHMENT_MODULE.after).toEqual([]);
    expect(ATTACHMENT_MODULE.tables).toEqual(Object.values(ATTACHMENT_TABLES));
    expect(ATTACHMENT_MODULE.steps).toHaveLength(ATTACHMENT_SCHEMA_VERSION);
    expect(
      ATTACHMENT_MODULE.tables.every((table) => table.prefix === "attachment_")
    ).toBe(true);
    for (const part of [
      ATTACHMENT_MODULE,
      ATTACHMENT_MODULE.tables,
      ATTACHMENT_MODULE.after,
    ])
      expect(Object.isFrozen(part)).toBe(true);
  });

  test("should bring a new file to the package's version with its steps", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(
      migrateModule(db, {
        name: ATTACHMENT_MODULE.name,
        steps: ATTACHMENT_MODULE.steps,
      })
    ).toEqual({ from: 0, to: ATTACHMENT_SCHEMA_VERSION });
    expect(moduleSchemaVersion(db, "attachment")).toBe(
      ATTACHMENT_SCHEMA_VERSION
    );
    db.close();
  });

  // Guard: an engine that named no files lost every attachment from its backups without a word.
  test("should give every backup the files, by the name the user added them with", () => {
    const { files } = defineEngineModule(ATTACHMENT_MODULE);
    const { db, context } = openTestDatabase();
    const store = createAttachmentStore(context);
    const hash = (digit: string): string => digit.repeat(64);
    for (const [digit, extension, kind, mime] of [
      ["a", "docx", "document", "application/msword"],
      ["b", "jpg", "image", "image/jpeg"],
      ["c", "txt", "text", "text/plain"],
    ] as const)
      store.putFile({
        hash: hash(digit),
        storedName: `${hash(digit)}.${extension}`,
        size: 1,
        mime,
        extension,
        kind,
        width: null,
        height: null,
        thumbnail: digit === "b" ? thumbnailFileName(hash("b")) : null,
      });
    for (const [record, digit, fileName] of [
      [1, "a", "Sözleşme.docx"],
      [2, "a", "Aynısı.docx"],
      [1, "b", "Ön.jpg"],
    ] as const)
      store.createDocument({
        entity: entity(record),
        file: { hash: hash(digit), fileName },
      });
    const given = [
      { name: `${hash("a")}.docx`, label: "Sözleşme.docx" },
      { name: `${hash("b")}.jpg`, label: "Ön.jpg" },
      { name: thumbnailFileName(hash("b")), isDerived: true },
      // Recorded, attached to nothing yet.
      { name: `${hash("c")}.txt` },
    ];
    expect(files?.(db)).toEqual(given);
    expect(attachmentFileNames(db)).toEqual(given.map(({ name }) => name));
    expect(files?.(new DatabaseSync(":memory:"))).toEqual([]);
  });
});
