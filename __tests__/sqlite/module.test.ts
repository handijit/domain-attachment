import { DatabaseSync } from "node:sqlite";

import {
  migrateDataTables,
  migrateModule,
  moduleSchemaVersion,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  ATTACHMENT_MODULE,
  ATTACHMENT_SCHEMA_VERSION,
  ATTACHMENT_TABLES,
} from "../../lib/sqlite";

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
});
