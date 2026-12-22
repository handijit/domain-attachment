import { describe, expect, test } from "vitest";

import { storedFileName } from "../../lib/index";
import { createAttachmentStore } from "../../lib/sqlite";
import { entity } from "../support/ids";
import { openTestDatabase } from "../support/sqlite";

const hashOf = (seed: number): string => seed.toString(16).padStart(64, "0");

const setup = () => {
  const { db, context } = openTestDatabase();
  const store = createAttachmentStore(context);
  for (const seed of [1, 2, 3])
    store.putFile({
      hash: hashOf(seed),
      storedName: storedFileName(hashOf(seed), "pdf"),
      size: 10,
      mime: "application/pdf",
      extension: "pdf",
      kind: "pdf",
      width: null,
      height: null,
      thumbnail: null,
    });
  return { db, store };
};

describe("store edges", () => {
  test("should refuse an expected number beside the sender's own", () => {
    const { store } = setup();
    expect(() =>
      store.createDocument({
        entity: entity(1),
        file: { hash: hashOf(1), fileName: "a.pdf" },
        registry: {
          direction: "incoming",
          on: "2026-11-14",
          no: "A-1",
          expectedNo: "2026/0001",
        },
      })
    ).toThrow(/expectedNo: a number of the sender's/);
  });

  test("should refuse a malformed list of files to keep", () => {
    const { store } = setup();
    for (const keep of ["x", ["x"], new Array(10_001).fill(hashOf(1))])
      expect(() => store.pruneFiles({ keep: keep as never })).toThrow(
        /pruneFiles.keep/
      );
    expect(store.pruneFiles({ keep: [hashOf(1)] })).toEqual([
      storedFileName(hashOf(2), "pdf"),
      storedFileName(hashOf(3), "pdf"),
    ]);
  });

  test("should refuse a malformed request for the next registry number", () => {
    const { store } = setup();
    expect(() => store.nextRegistryNo(null as never)).toThrow(
      /expected \{ direction, on \}/
    );
    expect(() =>
      store.nextRegistryNo({ direction: "up" as never, on: "2026-11-14" })
    ).toThrow(/direction/);
    expect(() =>
      store.nextRegistryNo({ direction: "outgoing", on: "14.11.2026" })
    ).toThrow(/nextRegistryNo.on/);
    expect(() =>
      store.nextRegistryNo({ direction: "outgoing", on: null as never })
    ).toThrow(/expected a day/);
    expect(
      store.nextRegistryNo({ direction: "incoming", on: "2027-01-01" })
    ).toBe("2027/0001");
  });

  test("should take a destroyed document's file names out of the search at once", () => {
    // Regression: a disposal re-indexed only the files another version still used, so the
    // names the destroyed versions gave a file stayed searchable until the next cleanup.
    const { db, store } = setup();
    const document = store.createDocument({
      entity: entity(1),
      file: { hash: hashOf(1), fileName: "Ayşe Yılmaz kimlik.pdf" },
    });
    const indexed = (word: string): number =>
      db
        .prepare(
          "SELECT rowid FROM attachment_file_fts WHERE attachment_file_fts MATCH ?"
        )
        .all(`"${word}"*`).length;
    store.setExtractedText({ hash: hashOf(1), text: "metin" });
    expect(store.rebuildTextIndex()).toBe(1);
    store.disposeDocument({
      documentId: document.id,
      reason: "Saklama süresi doldu",
    });
    // The file is still recorded (the cleanup forgets it), its own text still indexed…
    expect(store.findFile(hashOf(1))).not.toBeNull();
    expect(indexed("metin")).toBe(1);
    // …but no destroyed name, at once.
    expect(indexed("yilmaz")).toBe(0);
    store.createDocument({
      entity: entity(2),
      file: { hash: hashOf(1), fileName: "tarama.pdf" },
    });
    expect(store.searchText({ text: "yılmaz" })).toEqual([]);
    expect(store.searchText({ text: "tarama" })).toHaveLength(1);
  });
});

describe("the search index's writes", () => {
  test("should index, forget and rebuild many files without a rowid Node cannot report", () => {
    // Regression: a row taken out of the index left the connection's last rowid past 2^53, and
    // Node 26 threw "Value is too large to be represented as a JavaScript number".
    const { db, context } = openTestDatabase();
    const store = createAttachmentStore(context);
    const FILES = 300;
    const indexed = (): number =>
      db.prepare("SELECT rowid FROM attachment_file_fts").all().length;
    const other = db.prepare("DELETE FROM attachment_version WHERE 0");
    for (let seed = 1; seed <= FILES; seed += 1)
      store.putFile({
        hash: hashOf(seed),
        storedName: storedFileName(hashOf(seed), "pdf"),
        size: 10,
        mime: "application/pdf",
        extension: "pdf",
        kind: "pdf",
        width: null,
        height: null,
        thumbnail: null,
      });
    for (const text of ["ruhsat", "sigorta poliçesi"])
      for (let seed = 1; seed <= FILES; seed += 1) {
        store.setExtractedText({ hash: hashOf(seed), text });
        other.run();
      }
    expect(indexed()).toBe(FILES);
    expect(store.rebuildTextIndex()).toBe(FILES);
    other.run();
    expect(store.pruneFiles()).toHaveLength(FILES);
    other.run();
    expect(indexed()).toBe(0);
  });
});
