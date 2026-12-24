import { DatabaseSync } from "node:sqlite";

import { createTableRegistry, DATA_TABLES } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { storedFileName, thumbnailFileName } from "../../lib/index";
import type { StoredFile } from "../../lib/index";
import {
  createAttachmentStore,
  ATTACHMENT_SCHEMA_VERSION,
  ATTACHMENT_TABLES,
  attachmentFileNames,
  attachmentSchemaVersion,
  migrateAttachmentSchema,
} from "../../lib/sqlite";
import { currentOf } from "../support/documents";
import { entity, uid } from "../support/ids";
import { NOW, openTestDatabase } from "../support/sqlite";

const hashOf = (seed: number): string => seed.toString(16).padStart(64, "0");

const fileOf = (seed: number, extension = "pdf"): StoredFile => ({
  hash: hashOf(seed),
  storedName: storedFileName(hashOf(seed), extension),
  size: 100 + seed,
  mime: "ignored",
  extension,
  kind: "other" as never,
  width: null,
  height: null,
  thumbnail: null,
});

const setup = (
  options: { now?: () => number; actor?: () => string | null } = {}
) => {
  let clock = NOW;
  const { db, context } = openTestDatabase({
    now: options.now ?? (() => (clock += 1000)),
    ...(options.actor === undefined ? {} : { actor: options.actor }),
  });
  const store = createAttachmentStore(context);
  for (const seed of [1, 2, 3]) store.putFile(fileOf(seed));
  return { db, context, store };
};

const product = entity(7, "product.product");

const failure = (work: () => unknown): { code: string; message: string } => {
  try {
    work();
  } catch (error) {
    return error as { code: string; message: string };
  }
  throw new Error("expected a failure");
};

describe("schema", () => {
  test("should migrate once with data's module migration and declare every table", () => {
    const db = new DatabaseSync(":memory:");
    expect(attachmentSchemaVersion(db)).toBe(0);
    expect(migrateAttachmentSchema(db)).toEqual({
      from: 0,
      to: ATTACHMENT_SCHEMA_VERSION,
    });
    expect(
      migrateAttachmentSchema(db, { transaction: (work) => work() })
    ).toEqual({ from: 2, to: 2 });
    expect(attachmentSchemaVersion(db)).toBe(2);
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name"
      )
      .all()
      .map((row) => (row as { name: string }).name);
    // The declared tables, and the full-text index with SQLite's shadow tables of it.
    expect(tables).toEqual(
      [
        ...Object.values(ATTACHMENT_TABLES).map((table) => table.name),
        ...["", "_config", "_data", "_docsize", "_idx"].map(
          (suffix) => `attachment_file_fts${suffix}`
        ),
      ].sort()
    );
    // A program registers them after data's: files before the versions that point at them.
    expect(
      createTableRegistry(
        ...Object.values(DATA_TABLES),
        ...Object.values(ATTACHMENT_TABLES)
      )
        .syncOrder()
        .map((table) => table.name)
        .filter((name) => name.startsWith("attachment_"))
    ).toEqual(["attachment_file", "attachment_document", "attachment_version"]);
    expect(ATTACHMENT_TABLES.file).toMatchObject({
      class: "content",
      key: ["hash"],
      localColumns: [
        "width",
        "height",
        "thumbnail",
        "extracted_text",
        "intake_at",
      ],
    });
  });
});

describe("files", () => {
  test("should record a file once, journal it for the sync and fill in this computer's columns", () => {
    const { db, store } = setup();
    expect(store.findFile(hashOf(1))).toEqual({
      ...fileOf(1),
      mime: "application/pdf",
      kind: "pdf",
    });
    const filled = store.putFile({
      ...fileOf(1),
      width: 10,
      height: 20,
      thumbnail: thumbnailFileName(hashOf(1)),
    });
    expect(filled).toMatchObject({
      width: 10,
      height: 20,
      thumbnail: `${hashOf(1)}-thumb.jpg`,
    });
    // An existing value is kept.
    expect(store.putFile({ ...fileOf(1), width: 99, height: 99 }).width).toBe(
      10
    );
    store.setThumbnail({ hash: hashOf(1), thumbnail: null });
    expect(store.findFile(hashOf(1))?.thumbnail).toBeNull();
    expect(store.findFile(hashOf(9))).toBeNull();
    // One journal entry per content, without the local columns.
    const entries = db
      .prepare(
        "SELECT row_id, op, changes FROM data_journal WHERE table_name = 'attachment_file' ORDER BY seq"
      )
      .all() as { row_id: string; op: string; changes: string }[];
    expect(entries.map((entry) => entry.row_id)).toEqual([
      hashOf(1),
      hashOf(2),
      hashOf(3),
    ]);
    expect(entries[0]?.op).toBe("insert");
    expect(Object.keys(JSON.parse(entries[0]?.changes ?? "{}")).sort()).toEqual(
      ["created_at", "extension", "kind", "mime", "size", "stored_name"]
    );
    const row = db
      .prepare("SELECT created_at FROM attachment_file WHERE hash = ?")
      .get(hashOf(1)) as { created_at: string };
    expect(row.created_at).toMatch(/^2026-11-12T07:00:0\d\.000Z$/);
  });

  test("should let the program's write hook refuse a new content", () => {
    const db = new DatabaseSync(":memory:");
    const { context } = (() => {
      const opened = openTestDatabase();
      return opened;
    })();
    void db;
    const refusing = createAttachmentStore({
      ...context,
      beforeWrite: (event) => {
        if (event.table.name === "attachment_file") throw new Error("kapalı");
      },
    });
    expect(() => refusing.putFile(fileOf(4))).toThrow("kapalı");
    expect(refusing.findFile(hashOf(4))).toBeNull();
  });

  test.each([
    [null, /SHA-256/],
    [{ ...fileOf(4), hash: "x" }, /SHA-256/],
    [{ ...fileOf(4), extension: "jpeg" }, /canonical extension/],
    [{ ...fileOf(4), extension: 5 }, /canonical extension/],
    [{ ...fileOf(4), storedName: `${hashOf(5)}.pdf` }, /storedName/],
    [{ ...fileOf(4), size: -1 }, /size/],
    [{ ...fileOf(4), thumbnail: "x.jpg" }, /thumbnail/],
    [{ ...fileOf(4), width: 0 }, /width/],
  ])("should refuse the file %#", (file, message) => {
    const { store } = setup();
    expect(() => store.putFile(file as StoredFile)).toThrow(message);
  });

  test("should refuse malformed thumbnails and lookups", () => {
    const { store } = setup();
    expect(() => store.findFile("x")).toThrow(TypeError);
    expect(() => store.setThumbnail({ hash: "x", thumbnail: null })).toThrow(
      TypeError
    );
    expect(() => store.setThumbnail(null as never)).toThrow(TypeError);
    expect(() =>
      store.setThumbnail({ hash: hashOf(1), thumbnail: "y.jpg" })
    ).toThrow(TypeError);
  });
});

describe("documents", () => {
  test("should create a document with its first version, the common columns and the actor", () => {
    const { db, store } = setup({ actor: () => "kullanici-5" });
    const document = store.createDocument({
      entity: product,
      category: "fatura",
      note: " ilk ",
      expiresOn: "2027-01-31",
      file: {
        hash: hashOf(1),
        fileName: "C:\\x\\Şubat Faturası.pdf",
        source: "scan",
        capturedAt: "2026-02-01T09:30:00.000Z",
        note: "taranan",
      },
    });
    expect(document).toMatchObject({
      version: 1,
      entityType: "product.product",
      entityId: product.id,
      title: "Şubat Faturası",
      category: "fatura",
      note: "ilk",
      locked: false,
      expiresOn: "2027-01-31",
      versionCount: 1,
      createdBy: "kullanici-5",
      deletedAt: null,
      current: {
        no: 1,
        documentId: document.id,
        hash: hashOf(1),
        fileName: "Şubat Faturası.pdf",
        kind: "pdf",
        source: "scan",
        capturedAt: "2026-02-01T09:30:00.000Z",
        note: "taranan",
        createdBy: "kullanici-5",
      },
    });
    expect(document.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(document.createdAt).toBe(document.updatedAt);
    expect(store.getDocument(document.id)).toEqual(document);
    expect(store.getDocument(uid(999))).toBeNull();
    expect(() => store.getDocument("7" as never)).toThrow(TypeError);
    const row = db
      .prepare("SELECT search, file_name FROM attachment_document WHERE id = ?")
      .get(document.id) as { search: string; file_name: string };
    expect(row).toEqual({
      search: "subat faturasi fatura ilk subat faturasi pdf",
      file_name: "Şubat Faturası.pdf",
    });
  });

  test("should take a title and keep a long file name's title within bounds", () => {
    const { store } = setup();
    expect(
      store.createDocument({
        entity: product,
        title: "Kira",
        file: { hash: hashOf(1), fileName: "a.pdf" },
      }).title
    ).toBe("Kira");
    const long = store.createDocument({
      entity: product,
      file: { hash: hashOf(2), fileName: `${"a".repeat(300)}.pdf` },
    });
    expect([...long.title].length).toBeLessThanOrEqual(200);
  });

  test.each([
    [null, /createDocument: expected/],
    [{ entity: product, file: null }, /file/],
    [{ entity: product, file: { hash: "x", fileName: "a" } }, /hash/],
    [
      { entity: product, file: { hash: hashOf(9), fileName: "a" } },
      /putFile first/,
    ],
    [
      {
        entity: product,
        file: { hash: hashOf(1), fileName: "a", source: "web" },
      },
      /source/,
    ],
    [
      {
        entity: product,
        file: { hash: hashOf(1), fileName: "a", capturedAt: 123 },
      },
      /capturedAt/,
    ],
    [{ entity: product, file: { hash: hashOf(1), fileName: "" } }, /fileName/],
    [
      {
        entity: product,
        title: "",
        file: { hash: hashOf(1), fileName: "a" },
      },
      /title/,
    ],
    [
      {
        entity: product,
        maxDocuments: -1,
        file: { hash: hashOf(1), fileName: "a" },
      },
      /maxDocuments/,
    ],
    [
      {
        entity: { type: "product", id: uid(1) },
        file: { hash: hashOf(1), fileName: "a" },
      },
      /entity\.type/,
    ],
    [
      {
        entity: { type: "product.product", id: 7 },
        file: { hash: hashOf(1), fileName: "a" },
      },
      /entity\.id/,
    ],
  ])("should refuse the new document %#", (input, message) => {
    const { store } = setup();
    expect(() => store.createDocument(input as never)).toThrow(message);
  });

  test("should keep a record's limit", () => {
    const { store } = setup();
    const file = { hash: hashOf(1), fileName: "a.pdf" };
    store.createDocument({ entity: product, file, maxDocuments: 2 });
    const second = store.createDocument({
      entity: product,
      file,
      maxDocuments: 2,
    });
    const error = failure(() =>
      store.createDocument({ entity: product, file, maxDocuments: 2 })
    );
    expect(error).toMatchObject({
      code: "LIMIT_REACHED",
      details: { reason: "tooMany" },
    });
    expect(error.message).toContain("2 belge");
    // A document in the bin does not count.
    store.removeDocument({ documentId: second.id, version: second.version });
    expect(
      store.createDocument({ entity: product, file, maxDocuments: 2 }).id
    ).toMatch(/-/);
  });

  test("should find a record's document by content", () => {
    const { store } = setup();
    const document = store.createDocument({
      entity: product,
      file: { hash: hashOf(1), fileName: "a.pdf" },
    });
    expect(store.findByContent({ entity: product, hash: hashOf(1) })?.id).toBe(
      document.id
    );
    expect(
      store.findByContent({
        entity: entity(8, "product.product"),
        hash: hashOf(1),
      })
    ).toBeNull();
    expect(() => store.findByContent({ entity: product, hash: "x" })).toThrow(
      TypeError
    );
  });
});

describe("versions", () => {
  test("should add, choose and destroy versions under the optimistic lock", () => {
    const { db, store } = setup();
    const document = store.createDocument({
      entity: product,
      file: { hash: hashOf(1), fileName: "v1.pdf" },
    });
    const second = store.addVersion({
      documentId: document.id,
      version: document.version,
      file: { hash: hashOf(2), fileName: "v2.pdf", note: "düzeltme" },
    });
    expect(second).toMatchObject({
      version: 2,
      versionCount: 2,
      current: { no: 2, fileName: "v2.pdf", note: "düzeltme" },
    });
    expect(
      store.listVersions(document.id).map((version) => version.no)
    ).toEqual([2, 1]);
    // The version read before the change is stale now.
    expect(
      failure(() =>
        store.setCurrentVersion({
          documentId: document.id,
          version: document.version,
          no: 1,
        })
      )
    ).toMatchObject({ code: "VERSION_CONFLICT" });
    const back = store.setCurrentVersion({
      documentId: document.id,
      version: second.version,
      no: 1,
    });
    expect(back).toMatchObject({ version: 3, current: { no: 1 } });
    expect(back.updatedAt > document.updatedAt).toBe(true);
    expect(
      failure(() =>
        store.deleteVersion({ documentId: document.id, version: 3, no: 1 })
      ).code
    ).toBe("BLOCKED");
    expect(
      failure(() =>
        store.deleteVersion({ documentId: document.id, version: 2, no: 2 })
      ).code
    ).toBe("VERSION_CONFLICT");
    const pruned = store.deleteVersion({
      documentId: document.id,
      version: 3,
      no: 2,
    });
    // Taking a version out is the document's change: its version goes up, the ledger row stays.
    expect(pruned).toMatchObject({ version: 4, versionCount: 1 });
    expect(
      db
        .prepare("SELECT COUNT(*) AS n FROM attachment_version WHERE id = ?")
        .get(currentOf(second).id)
    ).toEqual({ n: 1 });
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM data_tombstone").get()
    ).toEqual({ n: 0 });
    expect(store.listVersions(document.id).map((v) => v.no)).toEqual([1]);
    expect(
      failure(() =>
        store.setCurrentVersion({ documentId: document.id, version: 4, no: 2 })
      ).code
    ).toBe("NOT_FOUND");
    // A number is never given twice: the next version after the removed 2 is 3.
    expect(
      store.addVersion({
        documentId: document.id,
        version: 4,
        file: { hash: hashOf(3), fileName: "v3.pdf" },
      }).current?.no
    ).toBe(3);
  });

  test("should refuse versions of a locked, deleted or missing document", () => {
    const { store } = setup();
    const created = store.createDocument({
      entity: product,
      file: { hash: hashOf(1), fileName: "a.pdf" },
    });
    const file = { hash: hashOf(2), fileName: "b.pdf" };
    const locked = store.setLocked({
      documentId: created.id,
      version: 1,
      locked: true,
    });
    expect(locked).toMatchObject({ locked: true, version: 2 });
    expect(
      failure(() =>
        store.addVersion({ documentId: created.id, version: 2, file })
      ).code
    ).toBe("WRONG_STATUS");
    expect(
      failure(() =>
        store.removeDocument({ documentId: created.id, version: 2 })
      ).code
    ).toBe("WRONG_STATUS");
    store.setLocked({ documentId: created.id, version: 2, locked: false });
    const removed = store.removeDocument({
      documentId: created.id,
      version: 3,
    });
    expect(
      failure(() =>
        store.addVersion({
          documentId: created.id,
          version: removed.version,
          file,
        })
      ).code
    ).toBe("WRONG_STATUS");
    expect(
      failure(() =>
        store.setLocked({
          documentId: created.id,
          version: removed.version,
          locked: true,
        })
      ).code
    ).toBe("WRONG_STATUS");
    expect(
      failure(() => store.addVersion({ documentId: uid(99), version: 1, file }))
        .code
    ).toBe("NOT_FOUND");
    expect(failure(() => store.listVersions(uid(99))).code).toBe("NOT_FOUND");
    expect(() =>
      store.addVersion({ documentId: "0" as never, version: 1, file })
    ).toThrow(TypeError);
    expect(() =>
      store.addVersion({ documentId: created.id, version: 0, file })
    ).toThrow(TypeError);
    expect(() => store.addVersion(null as never)).toThrow(TypeError);
    expect(() =>
      store.setLocked({
        documentId: created.id,
        version: 4,
        locked: "yes" as never,
      })
    ).toThrow(TypeError);
    expect(() =>
      store.setCurrentVersion({ documentId: created.id, version: 4, no: 0 })
    ).toThrow(TypeError);
    expect(() =>
      store.deleteVersion({ documentId: created.id, version: 4, no: 0 })
    ).toThrow(TypeError);
  });
});

describe("editing and the bin", () => {
  test("should edit only the fields given, one version at a time", () => {
    const { store } = setup();
    const document = store.createDocument({
      entity: product,
      category: "a",
      expiresOn: "2027-01-01",
      file: { hash: hashOf(1), fileName: "a.pdf" },
    });
    const edited = store.updateDocument({
      documentId: document.id,
      version: 1,
      patch: { title: "Ruhsat" },
    });
    expect(edited).toMatchObject({
      version: 2,
      title: "Ruhsat",
      category: "a",
      expiresOn: "2027-01-01",
    });
    const cleared = store.updateDocument({
      documentId: document.id,
      version: 2,
      patch: { category: "b", note: "n", expiresOn: null },
    });
    expect(cleared).toMatchObject({
      version: 3,
      title: "Ruhsat",
      category: "b",
      note: "n",
      expiresOn: null,
    });
    expect(
      failure(() =>
        store.updateDocument({
          documentId: document.id,
          version: 2,
          patch: { note: "eski" },
        })
      ).code
    ).toBe("VERSION_CONFLICT");
    expect(() =>
      store.updateDocument({
        documentId: document.id,
        version: 3,
        patch: { title: "" },
      })
    ).toThrow(TypeError);
  });

  test("should move to the bin and back; the bin is never emptied", () => {
    let time = NOW;
    const { store } = setup({ now: () => time });
    const document = store.createDocument({
      entity: product,
      file: { hash: hashOf(1), fileName: "a.pdf" },
    });
    store.addVersion({
      documentId: document.id,
      version: 1,
      file: { hash: hashOf(2), fileName: "b.pdf" },
    });
    time = NOW + 60_000;
    const removed = store.removeDocument({
      documentId: document.id,
      version: 2,
    });
    expect(removed).toMatchObject({
      version: 3,
      deletedAt: "2026-11-12T07:01:00.000Z",
    });
    // Removing again changes nothing.
    expect(
      store.removeDocument({ documentId: document.id, version: 3 })
    ).toEqual(removed);
    expect(store.listDocuments({ entity: product })).toEqual([]);
    expect(
      store.listDocuments({ entity: product, includeDeleted: true })
    ).toHaveLength(1);
    const restored = store.restoreDocument({
      documentId: document.id,
      version: 3,
    });
    expect(restored).toMatchObject({ version: 4, deletedAt: null });
    expect(
      store.restoreDocument({ documentId: document.id, version: 4 })
    ).toEqual(restored);
    expect(
      failure(() => store.restoreDocument({ documentId: uid(99), version: 1 }))
        .code
    ).toBe("NOT_FOUND");
    // Only a disposal destroys: the records have no call that empties the bin.
    expect("purgeDeleted" in store).toBe(false);
  });

  test("should forget files no version uses and name what it keeps", () => {
    const { db, store } = setup();
    store.setThumbnail({
      hash: hashOf(2),
      thumbnail: thumbnailFileName(hashOf(2)),
    });
    store.createDocument({
      entity: product,
      file: { hash: hashOf(1), fileName: "a.pdf" },
    });
    expect(store.pruneFiles()).toEqual([
      `${hashOf(2)}.pdf`,
      `${hashOf(2)}-thumb.jpg`,
      `${hashOf(3)}.pdf`,
    ]);
    expect(store.fileNames()).toEqual([`${hashOf(1)}.pdf`]);
    expect(attachmentFileNames(db)).toEqual([`${hashOf(1)}.pdf`]);
    expect(attachmentFileNames(new DatabaseSync(":memory:"))).toEqual([]);
    // The same content attached again is recorded again under its key.
    expect(store.putFile(fileOf(2)).hash).toBe(hashOf(2));
  });
});

describe("lists", () => {
  test("should list newest first, count, search by word starts and page", () => {
    const { store } = setup();
    const a = store.createDocument({
      entity: product,
      title: "Şubat faturası",
      category: "fatura",
      file: { hash: hashOf(1), fileName: "subat.pdf" },
    });
    const b = store.createDocument({
      entity: product,
      title: "Garanti belgesi",
      note: "100% orijinal_kutu",
      file: { hash: hashOf(2), fileName: "GARANTI.pdf" },
    });
    const c = store.createDocument({
      entity: entity(1, "belge.document"),
      title: "İrsaliye",
      file: { hash: hashOf(3), fileName: "irsaliye.pdf" },
    });
    expect(
      store.listDocuments({ entity: product }).map((document) => document.id)
    ).toEqual([b.id, a.id]);
    expect(
      store.countDocuments({
        entityType: "product.product",
        ids: [product.id, uid(8), product.id],
      })
    ).toEqual({ [product.id]: 2, [uid(8)]: 0 });
    expect(
      store.search({ text: "SUBAT" }).map((document) => document.id)
    ).toEqual([a.id]);
    expect(
      store.search({ text: "fatura subat" }).map((document) => document.id)
    ).toEqual([a.id]);
    // A word matches the start of a word, not its middle.
    expect(store.search({ text: "ubat" })).toEqual([]);
    expect(
      store
        .search({ text: "irsaliye", entityType: "belge.document" })
        .map((d) => d.id)
    ).toEqual([c.id]);
    expect(
      store.search({ text: "", category: "fatura" }).map((d) => d.id)
    ).toEqual([a.id]);
    expect(store.search({ text: "100%" }).map((d) => d.id)).toEqual([b.id]);
    expect(store.search({ text: "orijinal_k" }).map((d) => d.id)).toEqual([
      b.id,
    ]);
    expect(store.search({ text: "garanti.pdf" }).map((d) => d.id)).toEqual([
      b.id,
    ]);
    expect(store.search({ text: "x%" })).toEqual([]);
    expect(store.search({ text: "", limit: 1 })).toHaveLength(1);
    expect(
      store.pageDocuments({ afterId: null, limit: 2 }).map((d) => d.id)
    ).toEqual([a.id, b.id]);
    expect(store.pageDocuments({ afterId: b.id }).map((d) => d.id)).toEqual([
      c.id,
    ]);
    expect(() => store.search({ text: "a", limit: 0 })).toThrow(TypeError);
    expect(() => store.search(null as never)).toThrow(TypeError);
    expect(() =>
      store.countDocuments({ entityType: "product.product", ids: "7" as never })
    ).toThrow(TypeError);
    expect(() =>
      store.countDocuments({ entityType: "product.product", ids: ["7"] })
    ).toThrow(TypeError);
    expect(() => store.countDocuments({ entityType: "Bad", ids: [] })).toThrow(
      TypeError
    );
    expect(() => store.pageDocuments({ afterId: "x" })).toThrow(TypeError);
    expect(() => store.pageDocuments({ afterId: null, limit: 501 })).toThrow(
      TypeError
    );
    expect(() => store.pageDocuments(null as never)).toThrow(TypeError);
    expect(() => store.listDocuments(null as never)).toThrow(TypeError);
  });

  test("should copy a record's documents and list what runs out", () => {
    const { store } = setup();
    const offer = entity(1, "belge.offer");
    store.createDocument({
      entity: offer,
      title: "Çizim",
      expiresOn: "2026-12-01",
      file: { hash: hashOf(1), fileName: "c.pdf" },
    });
    const second = store.createDocument({
      entity: offer,
      title: "Şartname",
      file: { hash: hashOf(2), fileName: "s.pdf" },
    });
    store.addVersion({
      documentId: second.id,
      version: 1,
      file: { hash: hashOf(3), fileName: "s2.pdf" },
    });
    store.setLocked({ documentId: second.id, version: 2, locked: true });
    const copies = store.copyDocuments({
      from: offer,
      to: entity(5, "belge.document"),
    });
    expect(
      copies.map((copy) => [
        copy.title,
        copy.current?.no,
        copy.current?.hash,
        copy.locked,
      ])
    ).toEqual([
      ["Çizim", 1, hashOf(1), false],
      ["Şartname", 1, hashOf(3), false],
    ]);
    expect(
      store.listExpiring({ until: "2026-12-31" }).map((d) => d.title)
    ).toEqual(["Çizim", "Çizim"]);
    expect(
      store.listExpiring({ until: "2026-12-31", entityType: "belge.offer" })
    ).toHaveLength(1);
    expect(store.listExpiring({ until: "2026-11-30" })).toEqual([]);
    expect(() => store.listExpiring({ until: null as never })).toThrow(
      TypeError
    );
    expect(() => store.copyDocuments(null as never)).toThrow(TypeError);
  });
});

describe("store defaults", () => {
  test("should stamp writes with the context's clock and no actor", () => {
    const { context } = openTestDatabase({ now: () => Date.now() });
    const store = createAttachmentStore(context, {
      texts: { errors: { locked: "Kilitli belge." } },
    });
    store.putFile(fileOf(1));
    const before = new Date().toISOString();
    const document = store.createDocument({
      entity: product,
      file: { hash: hashOf(1), fileName: "a.pdf" },
    });
    expect(document.createdAt >= before).toBe(true);
    expect(document.createdBy).toBeNull();
    const locked = store.setLocked({
      documentId: document.id,
      version: 1,
      locked: true,
    });
    expect(
      failure(() =>
        store.updateDocument({
          documentId: document.id,
          version: locked.version,
          patch: { note: "x" },
        })
      ).message
    ).toBe("Kilitli belge.");
  });

  test("should copy, find and prune a document that has no file yet", () => {
    const { store } = setup();
    const bare = store.createDocument({
      entity: product,
      title: "Muayene raporu",
      expiresOn: "2026-12-01",
    });
    expect(store.getDocument(bare.id)).toMatchObject({
      current: null,
      versionCount: 0,
    });
    expect(store.listVersions(bare.id)).toEqual([]);
    expect(
      store.copyDocuments({ from: product, to: entity(8, "product.product") })
    ).toMatchObject([{ title: "Muayene raporu", current: null }]);
    const filled = store.addVersion({
      documentId: bare.id,
      version: bare.version,
      file: { hash: hashOf(1), fileName: "rapor.pdf" },
    });
    expect(filled.current).toMatchObject({ no: 1, fileName: "rapor.pdf" });
    expect(filled.title).toBe("Muayene raporu");
  });
});
