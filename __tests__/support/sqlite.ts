import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { DataContext, DataContextOptions } from "@handijitcom/data/sqlite";

import { migrateAttachmentSchema } from "../../lib/sqlite";

/** 12 November 2026, 10:00 in Istanbul. */
const NOW = Date.UTC(2026, 10, 12, 7, 0, 0);

/**
 * A fresh in-memory file with data's tables and the module's: the clock at `NOW` and one
 * millisecond later at each read unless `now` is given.
 */
const openTestDatabase = (
  options: Omit<DataContextOptions, "now"> & { now?: () => number } = {}
): { db: DatabaseSync; context: DataContext } => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migrateAttachmentSchema(db);
  let time = NOW;
  const context = createDataContext(db, {
    ...options,
    now: options.now ?? (() => (time += 1)),
  });
  return { db, context };
};

export { NOW, openTestDatabase };
