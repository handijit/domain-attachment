import { isThenable } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  createRecordsOverData,
  attachmentOps,
  RECORD_METHODS,
  RECORDS_CHANNEL,
  storedFileName,
} from "../../lib/index";
import type { RequiredDocument, StoredFile } from "../../lib/index";
import { createAttachmentStore } from "../../lib/sqlite";
import { dataPortOf } from "../support/data-port";
import { entity, uid } from "../support/ids";
import { NOW, openTestDatabase } from "../support/sqlite";

const hashOf = (seed: number): string => seed.toString(16).padStart(64, "0");

const fileOf = (seed: number, extension = "pdf"): StoredFile => ({
  hash: hashOf(seed),
  storedName: storedFileName(hashOf(seed), extension),
  size: 100 + seed,
  mime: "",
  extension,
  kind: "pdf",
  width: null,
  height: null,
  thumbnail: null,
});

const setup = () => {
  let clock = NOW;
  const { db, context } = openTestDatabase({ now: () => (clock += 1000) });
  const store = createAttachmentStore(context);
  for (const seed of [1, 2, 3, 4]) store.putFile(fileOf(seed));
  return {
    db,
    context,
    store,
    advance: (ms: number) => {
      clock += ms;
    },
    at: () => new Date(clock).toISOString(),
  };
};

const failure = (work: () => unknown): { code?: string; message: string } => {
  try {
    work();
  } catch (error) {
    return error as { code?: string; message: string };
  }
  throw new Error("expected a failure");
};

const car = entity(1, "workorder.work_order");
const member = entity(2, "membership.member");
const letterOwner = entity(3, "membership.member");

describe("tags and angles", () => {
  test("should keep a document's tag, angle, number and issue day, and filter by tag", () => {
    const { store } = setup();
    const front = store.createDocument({
      entity: car,
      tag: "intake",
      angle: " ön ",
      file: { hash: hashOf(1), fileName: "on.jpg", source: "camera" },
    });
    expect(front).toMatchObject({
      tag: "intake",
      angle: "ön",
      number: "",
      issuedOn: null,
      takenOn: null,
      registry: null,
    });
    store.createDocument({
      entity: car,
      tag: "delivery",
      angle: "ön",
      file: { hash: hashOf(2), fileName: "on-teslim.jpg" },
    });
    store.createDocument({
      entity: car,
      file: { hash: hashOf(3), fileName: "fatura.pdf" },
    });
    expect(
      store.listDocuments({ entity: car, tag: "intake" }).map((d) => d.id)
    ).toEqual([front.id]);
    expect(store.listDocuments({ entity: car, tag: "" }).length).toBe(1);
    expect(store.listDocuments({ entity: car }).length).toBe(3);
    expect(() => store.listDocuments({ entity: car, tag: "Kabul" })).toThrow(
      /listDocuments.tag/
    );
    const changed = store.updateDocument({
      documentId: front.id,
      version: front.version,
      patch: {
        tag: "before",
        angle: "sol ön",
        number: "R-14",
        issuedOn: "2026-11-01",
        takenOn: "2025-03-04",
      },
    });
    expect(changed).toMatchObject({
      tag: "before",
      angle: "sol ön",
      number: "R-14",
      issuedOn: "2026-11-01",
      takenOn: "2025-03-04",
    });
    // The document number is searchable.
    expect(store.search({ text: "r 14" }).map((d) => d.id)).toEqual([front.id]);
    const health = store.createDocument({
      entity: member,
      category: "saglik",
      number: "SR-77",
      issuedOn: "2026-01-10",
      expiresOn: "2027-01-10",
      file: { hash: hashOf(4), fileName: "rapor.pdf" },
    });
    expect(health).toMatchObject({
      number: "SR-77",
      issuedOn: "2026-01-10",
      expiresOn: "2027-01-10",
    });
    // A copy carries the labels and numbers, never a registry entry.
    const [copy] = store
      .copyDocuments({ from: car, to: entity(9) })
      .filter((document) => document.tag === "before");
    expect(copy).toMatchObject({
      tag: "before",
      angle: "sol ön",
      number: "R-14",
      issuedOn: "2026-11-01",
      takenOn: "2025-03-04",
      registry: null,
    });
  });

  test("should refuse malformed labels", () => {
    const { store } = setup();
    const file = { hash: hashOf(1), fileName: "a.pdf" };
    expect(() =>
      store.createDocument({ entity: car, tag: "Ön", file })
    ).toThrow(/createDocument.tag/);
    expect(() =>
      store.createDocument({ entity: car, angle: "a".repeat(41), file })
    ).toThrow(/createDocument.angle/);
    expect(() =>
      store.createDocument({ entity: car, number: "1".repeat(61), file })
    ).toThrow(/createDocument.number/);
    expect(() =>
      store.createDocument({ entity: car, issuedOn: "2026-13-01", file })
    ).toThrow(/createDocument.issuedOn/);
  });
});

describe("the correspondence registry", () => {
  const file = (seed: number) => ({ hash: hashOf(seed), fileName: "yazi.pdf" });

  test("should number outgoing and incoming entries by year, never giving a number twice", () => {
    const { store } = setup();
    const first = store.createDocument({
      entity: letterOwner,
      title: "Teşekkür yazısı",
      registry: { direction: "outgoing", on: "2026-11-14" },
      file: file(1),
    });
    expect(first.registry).toEqual({
      direction: "outgoing",
      no: "2026/0001",
      on: "2026-11-14",
      cancelledAt: null,
      cancelNote: "",
    });
    const second = store.createDocument({
      entity: letterOwner,
      title: "Üyelik belgesi",
      registry: { direction: "outgoing", on: "2026-12-31" },
      file: file(2),
    });
    expect(second.registry?.no).toBe("2026/0002");
    const nextYear = store.createDocument({
      entity: letterOwner,
      title: "Davet",
      registry: { direction: "outgoing", on: "2027-01-01" },
      file: file(3),
    });
    expect(nextYear.registry?.no).toBe("2027/0001");
    const incoming = store.createDocument({
      entity: member,
      title: "Valilik yazısı",
      registry: { direction: "incoming", on: "2026-11-13", no: " E-123 " },
      file: file(4),
    });
    expect(incoming.registry).toMatchObject({
      direction: "incoming",
      no: "E-123",
    });
    const unnumbered = store.createDocument({
      entity: member,
      title: "Dilekçe",
      registry: { direction: "incoming", on: "2026-11-14" },
      file: file(1),
    });
    expect(unnumbered.registry?.no).toBe("2026/0001");
    // A cancelled number stays taken; a document in the bin keeps its own.
    const cancelled = store.cancelRegistry({
      documentId: second.id,
      version: second.version,
      note: "Yanlış adres",
    });
    expect(cancelled.registry).toMatchObject({
      no: "2026/0002",
      cancelNote: "Yanlış adres",
    });
    expect(cancelled.registry?.cancelledAt).toMatch(/Z$/);
    const third = store.createDocument({
      entity: letterOwner,
      title: "Yeni yazı",
      registry: { direction: "outgoing", on: "2026-12-31" },
      file: file(2),
    });
    expect(third.registry?.no).toBe("2026/0003");
    // The number is searchable.
    expect(store.search({ text: "2026 0003" }).map((d) => d.id)).toEqual([
      third.id,
    ]);
  });

  test("should list the registry by day, with filters and pages", () => {
    const { store } = setup();
    const make = (
      seed: number,
      direction: "incoming" | "outgoing",
      on: string,
      owner = letterOwner
    ) =>
      store.createDocument({
        entity: owner,
        title: `Evrak ${String(seed)}`,
        registry: { direction, on },
        file: file(seed),
      });
    const c = make(3, "outgoing", "2026-11-20");
    const a = make(1, "incoming", "2026-11-01", member);
    const b = make(2, "outgoing", "2026-11-10");
    store.createDocument({ entity: letterOwner, file: file(4) });
    const gone = make(4, "incoming", "2026-11-11");
    store.removeDocument({ documentId: gone.id, version: gone.version });
    const ids = (list: { id: string }[]) => list.map((d) => d.id);
    expect(ids(store.listRegistry({}))).toEqual([a.id, b.id, c.id]);
    expect(ids(store.listRegistry({ direction: "outgoing" }))).toEqual([
      b.id,
      c.id,
    ]);
    expect(
      ids(store.listRegistry({ from: "2026-11-10", until: "2026-11-10" }))
    ).toEqual([b.id]);
    expect(ids(store.listRegistry({ entity: member }))).toEqual([a.id]);
    expect(ids(store.listRegistry({ limit: 1, offset: 1 }))).toEqual([b.id]);
    expect(() => store.listRegistry(null as never)).toThrow(/a query/);
    expect(() =>
      store.listRegistry({ direction: "sideways" as never })
    ).toThrow(/listRegistry.direction/);
    expect(() => store.listRegistry({ from: null as never })).toThrow(
      /listRegistry.from: expected a day/
    );
    expect(() => store.listRegistry({ until: "2026-02-30" })).toThrow(
      /listRegistry.until/
    );
    expect(() => store.listRegistry({ limit: 0 })).toThrow(/limit/);
    expect(() => store.listRegistry({ offset: -1 })).toThrow(/offset/);
    expect(() =>
      store.listRegistry({ entity: { type: "x", id: "y" } })
    ).toThrow(/listRegistry.entity/);
  });

  test("should refuse a malformed entry and a cancellation it cannot make", () => {
    const { store, db } = setup();
    const make = (registry: unknown) =>
      store.createDocument({
        entity: member,
        registry: registry as never,
        file: file(1),
      });
    expect(() => make(null)).toThrow(/expected \{ direction, on, no\? \}/);
    expect(() => make({ direction: "in", on: "2026-11-14" })).toThrow(
      /registry.direction/
    );
    expect(() => make({ direction: "incoming", on: null })).toThrow(
      /registry.on: expected a day/
    );
    expect(() =>
      make({ direction: "outgoing", on: "2026-11-14", no: "5" })
    ).toThrow(/an outgoing number is given by the registry/);
    expect(() =>
      make({ direction: "incoming", on: "2026-11-14", no: " " })
    ).toThrow(/registry.no/);
    const entry = make({ direction: "outgoing", on: "2026-11-14" });
    expect(() =>
      store.cancelRegistry({
        documentId: entry.id,
        version: entry.version,
        note: "ab",
      })
    ).toThrow(/at least 3 characters/);
    expect(() =>
      store.cancelRegistry({
        documentId: entry.id,
        version: entry.version,
        note: "   ",
      })
    ).toThrow(/cancelRegistry.note/);
    // A locked entry can be cancelled; cancelling again answers it as it is.
    const locked = store.setLocked({
      documentId: entry.id,
      version: entry.version,
      locked: true,
    });
    const cancelled = store.cancelRegistry({
      documentId: locked.id,
      version: locked.version,
      note: "Gönderilmedi",
    });
    expect(
      store.cancelRegistry({
        documentId: cancelled.id,
        version: cancelled.version,
        note: "Başka not",
      })
    ).toEqual(cancelled);
    // A cancelled entry is answered as it is, whatever version the caller read.
    expect(
      store.cancelRegistry({
        documentId: locked.id,
        version: locked.version,
        note: "Eski sürüm",
      })
    ).toEqual(cancelled);
    const plain = store.createDocument({ entity: member, file: file(2) });
    expect(() =>
      store.cancelRegistry({
        documentId: plain.id,
        version: plain.version,
        note: "Yok böyle",
      })
    ).toThrow(/not a correspondence registry entry/);
    const other = make({ direction: "incoming", on: "2026-11-14" });
    const removed = store.removeDocument({
      documentId: other.id,
      version: other.version,
    });
    expect(
      failure(() =>
        store.cancelRegistry({
          documentId: removed.id,
          version: removed.version,
          note: "Silindi",
        })
      ).code
    ).toBe("WRONG_STATUS");
    const stale = make({ direction: "incoming", on: "2026-11-14" });
    store.updateDocument({
      documentId: stale.id,
      version: stale.version,
      patch: { note: "x" },
    });
    expect(
      failure(() =>
        store.cancelRegistry({
          documentId: stale.id,
          version: stale.version,
          note: "Eski sürüm",
        })
      ).code
    ).toBe("VERSION_CONFLICT");
    // The CHECK holds the direction in the file too.
    expect(() =>
      db
        .prepare("UPDATE attachment_document SET direction = 'x' WHERE id = ?")
        .run(stale.id)
    ).toThrow(/CHECK/);
  });
});

describe("extracted text and the full-text search", () => {
  test("should keep the OCR text locally and find files by it and by their names", () => {
    const { store, db } = setup();
    const invoice = store.createDocument({
      entity: entity(5, "belge.document"),
      category: "fatura",
      file: { hash: hashOf(1), fileName: "Tarama 001.pdf", source: "scan" },
    });
    const receipt = store.createDocument({
      entity: entity(6, "hazine.movement"),
      file: { hash: hashOf(2), fileName: "Şişe Kapak Fişi.pdf" },
    });
    store.setExtractedText({
      hash: hashOf(1),
      text: "  ACME LTD. ŞTİ.\nFATURA NO: A-2026-14\nTOPLAM 1.250,00 TL  ",
    });
    expect(store.extractedText(hashOf(1))).toBe(
      "ACME LTD. ŞTİ.\nFATURA NO: A-2026-14\nTOPLAM 1.250,00 TL"
    );
    // Local: no journal entry, no version change.
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM data_journal WHERE changes LIKE '%ACME%'"
        )
        .get()
    ).toEqual({ n: 0 });
    const [found] = store.searchText({ text: "sti fatura" });
    expect(found?.hash).toBe(hashOf(1));
    expect(found?.documents.map((d) => d.id)).toEqual([invoice.id]);
    expect(found?.snippet.text).toBe(
      "ACME LTD. ŞTİ. FATURA NO: A-2026-14 TOPLAM 1.250,00 TL"
    );
    expect(found?.snippet.highlights).toEqual([
      [10, 13],
      [15, 21],
    ]);
    // By a name, with Turkish letters folded; the snippet comes from the name.
    const [byName] = store.searchText({ text: "sise fis" });
    expect(byName?.documents.map((d) => d.id)).toEqual([receipt.id]);
    expect(byName?.snippet.text).toBe("Şişe Kapak Fişi.pdf");
    // A name found though the file has extracted text that does not hold the words.
    expect(
      store.searchText({ text: "tarama" }).map((match) => match.snippet.text)
    ).toEqual(["Tarama 001.pdf"]);
    expect(store.searchText({ text: "" })).toEqual([]);
    expect(store.searchText({ text: "yok" })).toEqual([]);
    // Only the record types asked for.
    expect(
      store.searchText({ text: "pdf", entityTypes: ["hazine.movement"] })
    ).toHaveLength(1);
    expect(store.searchText({ text: "pdf", limit: 1 })).toHaveLength(1);
    // A file whose only document is in the bin is not found.
    store.removeDocument({ documentId: invoice.id, version: invoice.version });
    expect(store.searchText({ text: "acme" })).toEqual([]);
    // A new version's name is indexed; forgetting the text keeps the names.
    store.setExtractedText({ hash: hashOf(1), text: null });
    expect(store.extractedText(hashOf(1))).toBeNull();
    store.setExtractedText({ hash: hashOf(2), text: "" });
    expect(store.extractedText(hashOf(2))).toBeNull();
    expect(store.searchText({ text: "kapak" })).toHaveLength(1);
  });

  test("should index a file without versions only by its text, and rebuild the index", () => {
    const { store, db } = setup();
    store.setExtractedText({ hash: hashOf(3), text: "Banka dekontu" });
    // Not attached: not answered, but indexed.
    expect(store.searchText({ text: "dekont" })).toEqual([]);
    const row = (): unknown =>
      db.prepare("SELECT COUNT(*) AS n FROM attachment_file_search_row").get();
    expect(row()).toEqual({ n: 1 });
    store.setExtractedText({ hash: hashOf(3), text: null });
    expect(row()).toEqual({ n: 0 });
    store.setExtractedText({ hash: hashOf(3), text: "Banka dekontu" });
    const document = store.createDocument({
      entity: entity(5, "belge.document"),
      file: { hash: hashOf(3), fileName: "d.pdf" },
    });
    store.addVersion({
      documentId: document.id,
      version: document.version,
      file: { hash: hashOf(4), fileName: "Kasım dekont.pdf" },
    });
    expect(
      store
        .searchText({ text: "dekont" })
        .map((match) => match.hash)
        .sort()
    ).toEqual([hashOf(3), hashOf(4)]);
    db.exec("DELETE FROM attachment_file_fts");
    expect(store.searchText({ text: "dekont" })).toEqual([]);
    // Files 1 and 2 have no names and no text: left out of the index.
    expect(store.rebuildTextIndex()).toBe(2);
    expect(store.searchText({ text: "dekont" })).toHaveLength(2);
  });

  test("should take a destroyed version's name out and forget a pruned file's row", () => {
    const { store, db } = setup();
    const kept = store.createDocument({
      entity: entity(5, "belge.document"),
      file: { hash: hashOf(1), fileName: "ortak.pdf" },
    });
    const gone = store.createDocument({
      entity: entity(6, "belge.document"),
      file: { hash: hashOf(1), fileName: "gizli adı.pdf" },
    });
    store.createDocument({
      entity: entity(7, "belge.document"),
      file: { hash: hashOf(2), fileName: "tek.pdf" },
    });
    const only = store.listDocuments({
      entity: entity(7, "belge.document"),
    })[0];
    expect(store.searchText({ text: "gizli" })).toHaveLength(1);
    store.disposeDocument({ documentId: gone.id, reason: "kvkk" });
    expect(store.searchText({ text: "gizli" })).toEqual([]);
    expect(
      store.searchText({ text: "ortak" })[0]?.documents.map((d) => d.id)
    ).toEqual([kept.id]);
    store.disposeDocument({ documentId: only?.id as string, reason: "kvkk" });
    expect(store.pruneFiles()).toContain(storedFileName(hashOf(2), "pdf"));
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM attachment_file_search_row WHERE hash = ?"
        )
        .get(hashOf(2))
    ).toEqual({ n: 0 });
  });

  test("should refuse malformed searches and texts", () => {
    const { store } = setup();
    expect(() => store.setExtractedText({ hash: "x", text: "a" })).toThrow(
      /setExtractedText.hash: expected a SHA-256/
    );
    expect(() => store.setExtractedText(null as never)).toThrow(
      /setExtractedText.hash/
    );
    expect(() =>
      store.setExtractedText({ hash: hashOf(9), text: "a" })
    ).toThrow(/no stored file has this hash/);
    expect(() =>
      store.setExtractedText({ hash: hashOf(1), text: 3 as never })
    ).toThrow(/setExtractedText.text/);
    expect(() => store.extractedText(hashOf(9))).toThrow(/extractedText/);
    expect(() => store.searchText({ text: "a", limit: 501 })).toThrow(
      /searchText.limit/
    );
    expect(() =>
      store.searchText({ text: "a", entityTypes: "belge" as never })
    ).toThrow(/searchText.entityTypes: expected at most 50/);
    expect(() =>
      store.searchText({
        text: "a",
        entityTypes: Array.from({ length: 51 }, () => "belge.document"),
      })
    ).toThrow(/at most 50/);
    expect(() =>
      store.searchText({ text: "a", entityTypes: ["Belge"] })
    ).toThrow(/searchText.entityTypes\[0\]/);
    expect(() => store.searchText(null as never)).toThrow(/searchText.text/);
  });
});

describe("files, duplicates and required documents", () => {
  test("should answer the documents of any record that hold a content", () => {
    const { store } = setup();
    const a = store.createDocument({
      entity: entity(5),
      file: { hash: hashOf(1), fileName: "a.pdf" },
    });
    const b = store.createDocument({
      entity: entity(6),
      file: { hash: hashOf(2), fileName: "b.pdf" },
    });
    // An older version holds it too.
    store.addVersion({
      documentId: b.id,
      version: b.version,
      file: { hash: hashOf(1), fileName: "a2.pdf" },
    });
    expect(
      store.documentsWithFile({ hash: hashOf(1) }).map((d) => d.id)
    ).toEqual([a.id, b.id]);
    expect(store.documentsWithFile({ hash: hashOf(3) })).toEqual([]);
    expect(() => store.documentsWithFile({ hash: "x" })).toThrow(
      /documentsWithFile.hash/
    );
    expect(() => store.documentsWithFile(null as never)).toThrow(
      /documentsWithFile.hash/
    );
  });

  test("should keep a file recorded after `olderThan` in the cleanup", () => {
    const { store, advance, at } = setup();
    const cut = at();
    advance(60_000);
    store.putFile(fileOf(5));
    expect(store.pruneFiles({ olderThan: cut })).toEqual(
      [1, 2, 3, 4].map((seed) => storedFileName(hashOf(seed), "pdf"))
    );
    expect(store.findFile(hashOf(5))).not.toBeNull();
    expect(store.pruneFiles({})).toEqual([storedFileName(hashOf(5), "pdf")]);
    expect(() => store.pruneFiles({ olderThan: "dün" })).toThrow(
      /pruneFiles.olderThan/
    );
  });

  test("should flag each record's missing and expired required documents", () => {
    const { store } = setup();
    const athlete = entity(20, "membership.member");
    const coach = entity(21, "personel.staff");
    const other = entity(22, "membership.member");
    store.createDocument({
      entity: athlete,
      category: "saglik",
      expiresOn: "2026-11-13",
      file: { hash: hashOf(1), fileName: "saglik.pdf" },
    });
    store.createDocument({
      entity: athlete,
      category: "lisans",
      expiresOn: "2026-11-14",
      file: { hash: hashOf(2), fileName: "lisans.pdf" },
    });
    const statuses = store.requiredDocuments({
      entities: [athlete, coach, { ...other, required: ["veli_izin"] }],
      requirements: {
        "membership.member": ["saglik", "lisans", "kimlik"],
      },
      today: "2026-11-14",
    });
    expect(
      statuses.map((status) => ({
        id: status.entity.id,
        missing: status.missing,
        expired: status.expired.map((document) => document.category),
        complete: status.complete,
      }))
    ).toEqual([
      {
        id: athlete.id,
        missing: ["kimlik"],
        expired: ["saglik"],
        complete: false,
      },
      { id: coach.id, missing: [], expired: [], complete: true },
      { id: other.id, missing: ["veli_izin"], expired: [], complete: false },
    ]);
    // A type marked `withoutFile` is met by the paper's number and day alone.
    store.createDocument({ entity: coach, title: "Belge", category: "lisans" });
    const lacks = (required: RequiredDocument) =>
      store.requiredDocuments({
        entities: [{ ...coach, required: [required] }],
        today: "2026-11-14",
      })[0]?.missing;
    expect(lacks("lisans")).toEqual(["lisans"]);
    expect(lacks({ category: "lisans", withoutFile: true })).toEqual([]);
    expect(() =>
      lacks({ category: "lisans", withoutFile: 1 as never })
    ).toThrow(/withoutFile: expected true or false/);
    // Without requirements, nothing is required.
    expect(
      store.requiredDocuments({ entities: [athlete], today: "2026-11-14" })[0]
        ?.complete
    ).toBe(true);
  });

  test("should refuse a malformed required documents query", () => {
    const { store } = setup();
    const ask = (input: unknown) => () =>
      store.requiredDocuments(input as never);
    expect(ask(null)).toThrow(/expected \{ entities, requirements\?, today \}/);
    expect(ask({ entities: [], today: null })).toThrow(/today: expected a day/);
    expect(ask({ entities: [], today: "2026-02-30" })).toThrow(/today/);
    expect(ask({ entities: {}, today: "2026-11-14" })).toThrow(
      /entities: expected at most 1000/
    );
    expect(
      ask({
        entities: Array.from({ length: 1001 }, () => member),
        today: "2026-11-14",
      })
    ).toThrow(/at most 1000/);
    expect(
      ask({ entities: [member], requirements: null, today: "2026-11-14" })
    ).toThrow(/requirements: expected/);
    expect(
      ask({
        entities: [member],
        requirements: { "membership.member": "saglik" },
        today: "2026-11-14",
      })
    ).toThrow(/requirements.membership.member: expected a list/);
    expect(
      ask({
        entities: [{ ...member, required: [""] }],
        today: "2026-11-14",
      })
    ).toThrow(/entities\[0\].required\[0\]/);
    expect(
      ask({ entities: [{ type: "uye", id: uid(1) }], today: "2026-11-14" })
    ).toThrow(/entities\[0\]/);
  });

  test("should answer the new calls through the data process", async () => {
    const { store } = setup();
    const ops = attachmentOps(store);
    const records = createRecordsOverData({ request: dataPortOf(ops) });
    store.createDocument({
      entity: member,
      category: "saglik",
      file: { hash: hashOf(1), fileName: "rapor.pdf" },
    });
    await records.setExtractedText({ hash: hashOf(1), text: "Sağlık raporu" });
    expect(await records.extractedText(hashOf(1))).toBe("Sağlık raporu");
    expect(
      (await records.searchText({ text: "saglik" })).map((m) => m.hash)
    ).toEqual([hashOf(1)]);
    expect(await records.rebuildTextIndex()).toBe(1);
    expect(await records.documentsWithFile({ hash: hashOf(1) })).toHaveLength(
      1
    );
    expect(
      (
        await records.requiredDocuments({
          entities: [member],
          requirements: { "membership.member": ["saglik"] },
          today: "2026-11-14",
        })
      )[0]?.complete
    ).toBe(true);
    const entry = store.createDocument({
      entity: member,
      registry: { direction: "outgoing", on: "2026-11-14" },
      file: { hash: hashOf(2), fileName: "yazi.pdf" },
    });
    expect(await records.listRegistry({})).toHaveLength(1);
    expect(
      (
        await records.cancelRegistry({
          documentId: entry.id,
          version: entry.version,
          note: "İptal edildi",
        })
      ).registry?.cancelNote
    ).toBe("İptal edildi");
  });

  test("every answer of every call is a reply the data process can send: no promise, clonable", () => {
    const { store } = setup();
    store.createDocument({
      entity: member,
      category: "saglik",
      file: { hash: hashOf(1), fileName: "rapor.pdf" },
    });
    const op = attachmentOps(store)[RECORDS_CHANNEL] as (
      input: unknown
    ) => unknown;
    const inputs = [
      [],
      [{}],
      [{ entity: member }],
      [hashOf(1)],
      [{ hash: hashOf(1) }],
      [{ entities: [member], requirements: {}, today: "2026-11-14" }],
    ];
    let answered = 0;
    for (const method of [...RECORD_METHODS, "nope", "constructor"])
      for (const args of [...inputs, "not a list"]) {
        let answer: unknown;
        try {
          answer = op({ method, args });
        } catch {
          // A bug the data host answers itself (a TypeError for bad input); nothing to send.
          continue;
        }
        expect(isThenable(answer), `${method} answered a promise`).toBe(false);
        expect(structuredClone(answer)).toEqual(answer);
        answered += 1;
      }
    // Most calls answer (a value or a refusal), so the check is not vacuous.
    expect(answered).toBeGreaterThan(RECORD_METHODS.length * 2);
  });
});
