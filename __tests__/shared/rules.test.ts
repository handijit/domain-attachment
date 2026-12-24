import { describe, expect, test } from "vitest";

import {
  ATTACHMENT_TAGS,
  daysRemaining,
  ATTACHMENT_TEXTS,
  pairByAngle,
  parsePatch,
  parseTag,
  requiredDocumentsStatus,
  SNIPPET_RADIUS,
  textSnippet,
} from "../../lib/index";
import type { DocumentId } from "../../lib/index";
import { documentOf } from "../support/documents";
import { uid } from "../support/ids";

describe("tags and angles", () => {
  test("should read tag codes, the program's own too, and nothing else", () => {
    expect(parseTag("intake", "t")).toBe("intake");
    expect(parseTag("paint_check2", "t")).toBe("paint_check2");
    expect(parseTag("", "t")).toBe("");
    expect(parseTag("a".repeat(32), "t")).toBe("a".repeat(32));
    for (const bad of ["Kabul", "2before", "a".repeat(33), "ön", null, 3])
      expect(() => parseTag(bad, "t")).toThrow(/t: expected a tag code/);
  });

  test("should name every standard tag in Turkish", () => {
    expect(ATTACHMENT_TAGS).toEqual([
      "intake",
      "delivery",
      "before",
      "after",
      "survey",
      "incident",
      "diagnosis",
    ]);
    expect(ATTACHMENT_TAGS.map((tag) => ATTACHMENT_TEXTS.tags[tag])).toEqual([
      "Kabul",
      "Teslim",
      "Öncesi",
      "Sonrası",
      "Keşif",
      "Olay",
      "Teşhis",
    ]);
    // The programs have no customer document folder, so its words are not in the texts.
    expect("folder" in ATTACHMENT_TEXTS).toBe(false);
  });

  test("should patch the tag, angle, number and issue day", () => {
    expect(
      parsePatch(
        {
          tag: "before",
          angle: " sol ön ",
          number: " SR-2026/14 ",
          issuedOn: "2026-02-29".replace("29", "28"),
        },
        "p"
      )
    ).toEqual({
      tag: "before",
      angle: "sol ön",
      number: "SR-2026/14",
      issuedOn: "2026-02-28",
    });
    expect(parsePatch({ issuedOn: null }, "p")).toEqual({ issuedOn: null });
    expect(parsePatch({ takenOn: "2025-03-04" }, "p")).toEqual({
      takenOn: "2025-03-04",
    });
    expect(() => parsePatch({ tag: "Ön" }, "p")).toThrow(/p.tag/);
    expect(() => parsePatch({ angle: "a".repeat(41) }, "p")).toThrow(
      /p.angle: expected at most 40/
    );
    expect(() => parsePatch({ number: "1".repeat(61) }, "p")).toThrow(
      /p.number: expected at most 60/
    );
    expect(() => parsePatch({ issuedOn: "2026-02-29" }, "p")).toThrow(
      /p.issuedOn/
    );
  });

  test("should pair the latest intake and delivery photo of each angle", () => {
    const photo = (
      n: number,
      tag: string,
      angle: string,
      createdAt = "2026-11-12T08:00:00.000Z",
      deletedAt: string | null = null
    ) =>
      documentOf({
        id: uid(n) as DocumentId,
        tag,
        angle,
        createdAt,
        deletedAt,
      });
    const frontIn = photo(1, "intake", "ön");
    const frontInLater = photo(2, "intake", "ön", "2026-11-12T09:00:00.000Z");
    const frontOut = photo(3, "delivery", "ön");
    const sameTime = photo(4, "delivery", "ön");
    const leftIn = photo(5, "intake", "sol");
    const backOut = photo(6, "delivery", "arka");
    const pairs = pairByAngle([
      frontInLater,
      frontIn,
      frontOut,
      sameTime,
      leftIn,
      backOut,
      photo(7, "intake", ""),
      photo(8, "survey", "ön"),
      photo(9, "delivery", "çamurluk", undefined, "2026-11-13T08:00:00.000Z"),
    ]);
    expect(
      pairs.map((pair) => [pair.angle, pair.before?.id, pair.after?.id])
    ).toEqual([
      ["arka", undefined, uid(6)],
      // Same time: the later id wins.
      ["ön", uid(2), uid(4)],
      ["sol", uid(5), undefined],
    ]);
    expect(pairs[0]?.before).toBeNull();
    expect(pairs[2]?.after).toBeNull();
    // Before and after the work, with Turkish order (ç after c).
    const work = pairByAngle(
      [
        photo(11, "before", "çatı"),
        photo(12, "after", "cephe"),
        photo(13, "after", "çatı"),
        photo(14, "intake", "çatı"),
      ],
      { before: "before", after: "after" }
    );
    expect(work.map((pair) => pair.angle)).toEqual(["cephe", "çatı"]);
    expect(work[1]?.before?.id).toBe(uid(11));
    expect(pairByAngle([])).toEqual([]);
  });
});

describe("required documents", () => {
  test("should count the days left, 0 on the expiry day, across months and leap days", () => {
    expect(daysRemaining("2026-11-14", "2026-11-14")).toBe(0);
    expect(daysRemaining("2026-11-15", "2026-11-14")).toBe(1);
    expect(daysRemaining("2026-11-13", "2026-11-14")).toBe(-1);
    expect(daysRemaining("2028-03-01", "2028-02-28")).toBe(2);
    expect(daysRemaining("2027-03-01", "2027-02-28")).toBe(1);
    expect(daysRemaining("2027-01-01", "2026-12-31")).toBe(1);
    // The clock change of a European autumn makes no half day.
    expect(daysRemaining("2026-10-26", "2026-10-24")).toBe(2);
    expect(daysRemaining("2027-11-14", "2026-11-14")).toBe(365);
  });

  test("should find the missing and the expired, valid through the expiry day", () => {
    const doc = (
      n: number,
      category: string,
      expiresOn: string | null,
      deletedAt: string | null = null
    ) =>
      documentOf({
        id: uid(n) as DocumentId,
        category,
        expiresOn,
        deletedAt,
      });
    const today = "2026-11-14";
    const status = requiredDocumentsStatus({
      required: [
        "saglik",
        "lisans",
        "kimlik",
        "veli_izin",
        "sigorta",
        "saglik",
      ],
      documents: [
        doc(1, "saglik", "2026-11-14"),
        doc(2, "lisans", "2026-11-13"),
        doc(3, "lisans", "2026-10-01"),
        doc(4, "kimlik", null),
        doc(5, "veli_izin", "2027-01-01", "2026-11-01T00:00:00.000Z"),
        doc(6, "sigorta", "2025-12-31"),
        doc(7, "sigorta", "2026-11-15"),
      ],
      today,
    });
    expect(status.missing).toEqual(["veli_izin"]);
    // lisans: the latest of the ones that ran out.
    expect(status.expired.map((document) => document.id)).toEqual([uid(2)]);
    expect(status.complete).toBe(false);
    expect(
      requiredDocumentsStatus({
        required: ["saglik"],
        documents: [doc(1, "saglik", "2026-11-14")],
        today: "2026-11-15",
      }).expired.map((document) => document.id)
    ).toEqual([uid(1)]);
    expect(
      requiredDocumentsStatus({ required: [], documents: [], today })
    ).toEqual({ missing: [], expired: [], complete: true });
  });

  test("should ask for the file unless the type is marked withoutFile", () => {
    const bare = (category: string, expiresOn: string | null = null) =>
      documentOf({ category, expiresOn, current: null });
    const check = (
      required: Parameters<typeof requiredDocumentsStatus>[0]["required"]
    ) =>
      requiredDocumentsStatus({
        required,
        documents: [bare("riza"), bare("lisans", "2027-01-01")],
        today: "2026-11-14",
      });
    expect(check(["riza", { category: "lisans", withoutFile: true }])).toEqual({
      missing: ["riza"],
      expired: [],
      complete: false,
    });
    // Safe by default, marked or not.
    expect(check([{ category: "lisans" }]).missing).toEqual(["lisans"]);
    // Its days still count.
    expect(
      requiredDocumentsStatus({
        required: [{ category: "lisans", withoutFile: true }],
        documents: [bare("lisans", "2026-11-13")],
        today: "2026-11-14",
      }).expired
    ).toHaveLength(1);
    // Named twice, the stricter one counts, in either order.
    const marked = { category: "lisans", withoutFile: true };
    expect(check([marked, "lisans"]).missing).toEqual(["lisans"]);
    expect(check(["lisans", marked]).missing).toEqual(["lisans"]);
  });
});

describe("textSnippet", () => {
  test("should find words at the start of words, Turkish letters folded", () => {
    expect(textSnippet("ŞİŞE ve Kapak", "sise kap")).toEqual({
      text: "ŞİŞE ve Kapak",
      highlights: [
        [0, 4],
        [8, 11],
      ],
    });
    // Not inside a word.
    expect(textSnippet("İstanbul", "tanbul")).toBeNull();
    expect(textSnippet("fatura", "")).toBeNull();
    expect(textSnippet("", "fatura")).toBeNull();
    expect(SNIPPET_RADIUS).toBe(60);
  });

  test("should cut a long text around the first match on one line", () => {
    const before = "a ".repeat(50);
    const after = " b".repeat(100);
    const text = `${before}Fatura\nNo 123${after}`;
    const snippet = textSnippet(text, "fatura 123", 10);
    expect(snippet?.text).toBe("…a a a a a Fatura No 123 b b b …");
    expect(snippet?.text.startsWith("…")).toBe(true);
    expect(snippet?.text.endsWith("…")).toBe(true);
    expect(snippet?.text.includes("\n")).toBe(false);
    for (const [start, end] of snippet?.highlights ?? [])
      expect(
        snippet?.text
          .slice(start, end)
          .toLocaleLowerCase("tr")
          .replace("ı", "i")
      ).toMatch(/^(fatura|123)$/);
    expect(snippet?.highlights.length).toBe(2);
    // A later match beyond the window is not highlighted.
    const far = textSnippet(`fatura${" x".repeat(200)} fatura`, "fatura", 5);
    expect(far?.highlights).toEqual([[0, 6]]);
    expect(far?.text).toBe("fatura x x…");
  });
});
