import { describe, expect, test } from "vitest";

import {
  ATTACHMENT_TEXTS,
  attachmentError,
  attachmentOps,
  attachmentRows,
  createRecordsOverData,
  DEFAULT_LIMITS,
  detectFileType,
  E_DOCUMENT_CATEGORY,
  extensionOf,
  extensionsOfKinds,
  fileNameKey,
  hashOfStoredName,
  isAttachmentError,
  isAttachmentFileName,
  isContentHash,
  looksLikePdf,
  looksLikeXml,
  parseEttn,
  parseInstant,
  parsePatch,
  readExifDate,
  REFUSAL_CODES,
  refusalOf,
  requiredDocumentsStatus,
  resolveFileType,
  resolveLimits,
  reviveAttachmentError,
  safeFileName,
  storedFileName,
  thumbnailFileName,
  uniqueFileNames,
  withExtension,
} from "../../lib/index";
import type { AttachmentRecords } from "../../lib/index";
import { DataError } from "@handijitcom/data";
import { dataPortOf } from "../support/data-port";
import { documentOf, versionOf } from "../support/documents";
import { exifJpeg } from "../support/exif";
import { pdf, text } from "../support/files";

const HASH = "ab".repeat(32);

describe("refusals", () => {
  test("should carry the contract's code and the reason, across a process too", () => {
    for (const [reason, code] of Object.entries(REFUSAL_CODES)) {
      const error = attachmentError("Cümle.", reason as never, { extra: 1 });
      expect(error).toMatchObject({
        name: "AttachmentError",
        code,
        message: "Cümle.",
        details: { reason, extra: 1 },
      });
      expect(isAttachmentError(error)).toBe(true);
      expect(refusalOf(error)).toBe(reason);
      const revived = reviveAttachmentError({
        name: error.name,
        code: error.code,
        message: error.message,
        fields: [],
        details: error.details,
      });
      expect(revived).toMatchObject({ code, details: { reason } });
    }
    expect(new Set(Object.values(REFUSAL_CODES))).toEqual(
      new Set([
        "INVALID",
        "NOT_FOUND",
        "WRONG_STATUS",
        "BLOCKED",
        "LIMIT_REACHED",
        "CONFLICT",
      ])
    );
    // Data's own refusal has no reason: its code stands for it.
    expect(refusalOf(new DataError("x", "VERSION_CONFLICT"))).toBe(
      "VERSION_CONFLICT"
    );
    expect(isAttachmentError(new DataError("x", "NOT_FOUND"))).toBe(false);
  });

  test("should word every refusal in Turkish", () => {
    const { errors } = ATTACHMENT_TEXTS;
    expect(errors.tooLarge("a.pdf", "50 MB")).toContain("50 MB");
    expect(errors.emptyFile("a.pdf")).toContain("boş");
    expect(errors.typeNotAllowed("a.x")).toContain("“a.x”");
    expect(errors.blockedType("a.exe")).toContain("çalıştırılabilir");
    expect(errors.tooMany(3)).toContain("3 belge");
    expect(errors.unreadable("a.pdf")).toContain("okunamadı");
    expect(errors.registryNoTaken("2026/0004")).toContain("2026/0004");
  });
});

describe("e-documents", () => {
  test("should read an ETTN and tell XML and PDF bytes", () => {
    expect(E_DOCUMENT_CATEGORY).toBe("e-belge");
    expect(parseEttn("f47ac10b-58cc-4372-a567-0e02b2c3d479")).toBe(
      "F47AC10B-58CC-4372-A567-0E02B2C3D479"
    );
    for (const bad of ["f47ac10b58cc4372a5670e02b2c3d479", "", 7, null])
      expect(parseEttn(bad)).toBeNull();
    expect(looksLikeXml(text("<?xml?>"))).toBe(true);
    expect(
      looksLikeXml(
        Uint8Array.from([0xef, 0xbb, 0xbf, 0x20, 0x09, 0x0a, 0x0d, 0x3c])
      )
    ).toBe(true);
    expect(looksLikeXml(text("  x<"))).toBe(false);
    expect(looksLikeXml(new Uint8Array())).toBe(false);
    expect(looksLikePdf(pdf(1))).toBe(true);
    expect(looksLikePdf(text("<a/>"))).toBe(false);
  });
});

describe("readExifDate", () => {
  test("should read the time in the company's zone, or at the camera's offset", () => {
    expect(readExifDate(exifJpeg({ date: "2026:11:14 10:30:15" }))).toBe(
      "2026-11-14T07:30:15.000Z"
    );
    expect(
      readExifDate(exifJpeg({ date: "2026:11:14 10:30:15", little: true }), {
        timeZone: "Europe/Berlin",
      })
    ).toBe("2026-11-14T09:30:15.000Z");
    expect(
      readExifDate(exifJpeg({ date: "2026:11:14 10:30:15", offset: "-05:30" }))
    ).toBe("2026-11-14T16:00:15.000Z");
    expect(
      readExifDate(exifJpeg({ date: "2026:11:14 10:30:15", offset: "+01:00" }))
    ).toBe("2026-11-14T09:30:15.000Z");
    // An offset no zone has is ignored: the company's zone reads the time.
    expect(
      readExifDate(exifJpeg({ date: "2026:11:14 10:30:15", offset: "+15:00" }))
    ).toBe("2026-11-14T07:30:15.000Z");
    // Other segments before the EXIF one are skipped.
    expect(
      readExifDate(
        exifJpeg({
          date: "2026:01:02 03:04:05",
          segments: [[0xff, 0xe0, 0, 4, 1, 2]],
        })
      )
    ).toBe("2026-01-02T00:04:05.000Z");
  });

  test("should answer null for anything that is no date, never throwing", () => {
    for (const date of [
      "2026:13:45 25:61:61",
      "2026:02:30 10:00:00",
      "2026:11:14 10:30:60",
      "dün",
    ])
      expect(readExifDate(exifJpeg({ date }))).toBeNull();
    expect(readExifDate(exifJpeg({}))).toBeNull();
    expect(
      readExifDate(exifJpeg({ exif: false, date: "2026:11:14 10:30:15" }))
    ).toBeNull();
    expect(
      readExifDate(exifJpeg({ date: "2026:11:14 10:30:15", dateType: 3 }))
    ).toBeNull();
    expect(readExifDate(pdf(1))).toBeNull();
    expect(readExifDate(Uint8Array.from([0xff, 0xd8]))).toBeNull();
    // A segment that is not one, and a scan with no metadata before it.
    expect(
      readExifDate(Uint8Array.from([0xff, 0xd8, 0x00, 0x00, 0, 0]))
    ).toBeNull();
    expect(
      readExifDate(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2]))
    ).toBeNull();
    expect(
      readExifDate(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 2]))
    ).toBeNull();
    // An offset past the end of a damaged file.
    const damaged = exifJpeg({ date: "2026:11:14 10:30:15" }).slice(0, 40);
    expect(readExifDate(damaged)).toBeNull();
    expect(() =>
      readExifDate(exifJpeg({ date: "2026:11:14 10:30:15" }), {
        timeZone: "Mars/Olympus",
      })
    ).toThrow(RangeError);
  });
});

describe("names", () => {
  test("should name stored files and thumbnails and refuse other names", () => {
    expect(storedFileName(HASH, "pdf")).toBe(`${HASH}.pdf`);
    expect(() => storedFileName("x", "pdf")).toThrow(/storedFileName/);
    expect(thumbnailFileName(HASH)).toBe(`${HASH}-thumb.jpg`);
    expect(() => thumbnailFileName("x")).toThrow(/thumbnailFileName/);
    expect(isContentHash(HASH)).toBe(true);
    expect(isContentHash(HASH.toUpperCase())).toBe(false);
    expect(isAttachmentFileName(`${HASH}-thumb.jpg`)).toBe(true);
    expect(isAttachmentFileName(7)).toBe(false);
    expect(hashOfStoredName(`${HASH}.pdf`)).toBe(HASH);
    expect(hashOfStoredName("a.pdf")).toBeNull();
  });

  test("should keep names apart as Windows and macOS compare them", () => {
    expect(
      uniqueFileNames([
        "Fatura.pdf",
        "fatura.PDF",
        "notlar",
        "NOTLAR",
        "ışık.pdf",
        "IŞIK.pdf",
      ])
    ).toEqual([
      "Fatura.pdf",
      "fatura (2).PDF",
      "notlar",
      "NOTLAR (2)",
      "ışık.pdf",
      "IŞIK (2).pdf",
    ]);
    expect(fileNameKey("İi")).toBe(fileNameKey("Iı"));
    expect(safeFileName("../con.txt")).toBe("belge.txt");
  });

  test("should tell every signature, and a BMP only by its whole header", () => {
    const signed: [number[], string][] = [
      [[0xff, 0xd8, 0xff, 0xe0], "jpg"],
      [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "png"],
      [[...text("GIF87a")], "gif"],
      [[...text("GIF89a")], "gif"],
      [[...text("RIFF"), 0, 0, 0, 0, ...text("WEBP")], "webp"],
      [[0x49, 0x49, 0x2a, 0x00], "tif"],
      [[0x4d, 0x4d, 0x00, 0x2a], "tif"],
      [[...text("%PDF-1.4")], "pdf"],
    ];
    for (const [bytes, extension] of signed)
      expect(detectFileType(Uint8Array.from(bytes))?.extension).toBe(extension);
    const bmp = (size: number, start: number, reserved = 0): Uint8Array => {
      const head = new Uint8Array(32);
      head.set(text("BM"));
      head[6] = reserved;
      new DataView(head.buffer).setUint32(10, start, true);
      new DataView(head.buffer).setUint32(14, size, true);
      return head;
    };
    expect(detectFileType(bmp(40, 54))?.extension).toBe("bmp");
    expect(detectFileType(bmp(40, 54, 1))).toBeNull();
    expect(detectFileType(bmp(41, 54))).toBeNull();
    expect(detectFileType(bmp(40, 20))).toBeNull();
    expect(detectFileType(text("BMW 320i"))).toBeNull();
    expect(detectFileType(text("RIFFxxxxWAVE"))).toBeNull();
    expect(resolveFileType("a.txt", text("BM;Ad"))).toMatchObject({
      ok: true,
      type: { extension: "txt" },
    });
    expect(resolveFileType("fatura.pdf.exe", pdf(1))).toEqual({
      ok: false,
      reason: "blocked",
    });
    expect(resolveFileType("a.qqq", text("x"))).toEqual({
      ok: false,
      reason: "unknown",
    });
    expect(extensionsOfKinds(["image"])).toEqual(
      expect.arrayContaining(["jpg", "jpeg", "png"])
    );
    expect(extensionOf("notlar")).toBe("");
    expect(extensionOf(" Rapor.PDF ")).toBe("pdf");
    expect(withExtension("a.JPG", "jpg")).toBe("a.JPG");
    expect(withExtension("a.jpeg", "jpg")).toBe("a.jpg");
    expect(withExtension("a", "pdf")).toBe("a.pdf");
    expect(() => parsePatch({ title: [] }, "p")).toThrow(/an array/);
    expect(() => parsePatch({ title: {} }, "p")).toThrow(/an object/);
  });

  test("should tell a HEIC by its brand", () => {
    const heic = Uint8Array.from([0, 0, 0, 24, ...text("ftypheic"), 0, 0]);
    expect(detectFileType(heic)?.extension).toBe("heic");
    const other = Uint8Array.from([0, 0, 0, 24, ...text("ftypisom"), 0, 0]);
    expect(detectFileType(other)).toBeNull();
  });
});

describe("rules", () => {
  test("should read an instant and refuse a patch that is not an object", () => {
    expect(parseInstant("2026-11-12T07:05:31.123Z", "at")).toBe(
      "2026-11-12T07:05:31.123Z"
    );
    expect(() => parseInstant("2026-11-12", "at")).toThrow(
      /at: expected an ISO/
    );
    for (const bad of [null, [], "x"])
      expect(() => parsePatch(bad, "p")).toThrow(/p: expected an object/);
  });

  test("should fall back to the defaults for values that make no sense", () => {
    expect(resolveLimits()).toEqual(DEFAULT_LIMITS);
    expect(
      resolveLimits({
        maxFileBytes: -1,
        maxDocumentsPerEntity: 0.5,
        allowedKinds: [],
        imageMaxSide: Number.NaN,
        imageQuality: 101,
        thumbnailSide: 8,
        previewMaxBytes: 0,
        previewSide: 32,
      })
    ).toEqual(DEFAULT_LIMITS);
    expect(
      resolveLimits({
        maxFileBytes: 10,
        maxDocumentsPerEntity: 0,
        allowedKinds: ["pdf"],
        imageMaxSide: 0,
        imageQuality: 1,
        thumbnailSide: 16,
        previewMaxBytes: 1,
        previewSide: 64,
      })
    ).toEqual({
      maxFileBytes: 10,
      maxDocumentsPerEntity: 0,
      allowedKinds: ["pdf"],
      imageMaxSide: 0,
      imageQuality: 1,
      thumbnailSide: 16,
      previewMaxBytes: 1,
      previewSide: 64,
    });
  });

  test("should answer the document that ran out last among several", () => {
    const status = requiredDocumentsStatus({
      required: ["ruhsat"],
      documents: [
        documentOf({ category: "ruhsat", expiresOn: "2026-01-01" }),
        documentOf({
          category: "ruhsat",
          expiresOn: "2026-03-01",
          title: "son",
        }),
        documentOf({ category: "ruhsat", expiresOn: "2026-02-01" }),
      ],
      today: "2026-11-14",
    });
    expect(status.expired.map((document) => document.title)).toEqual(["son"]);
  });
});

describe("attachmentRows", () => {
  test("should lay out a record's attachments as a printed table's text", () => {
    const documents = [
      documentOf({
        title: "Ruhsat",
        category: "ruhsat",
        createdAt: "2026-11-13T22:30:00.000Z",
      }),
      documentOf({
        title: "Foto",
        current: versionOf({ no: 2, size: 2048, fileName: "on.jpg" }),
        createdAt: "2026-11-13T22:30:00.000Z",
      }),
    ];
    const table = attachmentRows(documents);
    expect(table.columns).toEqual([
      "Belge",
      "Tür",
      "Dosya",
      "Boyut",
      "Sürüm",
      "Eklenme",
    ]);
    expect(table.rows[0]?.[1]).toBe("ruhsat");
    expect(table.rows[1]).toEqual([
      "Foto",
      "Görsel",
      "on.jpg",
      expect.any(String),
      "2",
      "14.11.2026",
    ]);
    // One without its file yet leaves the file's columns empty.
    const [bare] = attachmentRows([documentOf({ current: null })]).rows;
    expect(bare?.slice(1, 5)).toEqual(["", "", "", ""]);
    const berlin = attachmentRows(documents, {
      columns: { title: "Ek" },
      texts: { kinds: { ...ATTACHMENT_TEXTS.kinds, image: "Resim" } },
      timeZone: "Europe/Berlin",
    });
    expect(berlin.columns[0]).toBe("Ek");
    expect(berlin.rows[1]?.[1]).toBe("Resim");
    expect(berlin.rows[1]?.[5]).toBe("13.11.2026");
  });
});

describe("the records over the data process", () => {
  test("should carry a call and its refusal, with nothing given as no call", async () => {
    const records = {
      getDocument: (id: string) => (id === "x" ? null : documentOf()),
    } as unknown as AttachmentRecords;
    const ops = attachmentOps(records);
    const handler = Object.values(ops)[0] as (input: unknown) => unknown;
    expect(handler(undefined)).toMatchObject({ ok: false });
    const remote = createRecordsOverData({ request: dataPortOf(ops) });
    expect(await remote.getDocument("x")).toBeNull();
  });
});
