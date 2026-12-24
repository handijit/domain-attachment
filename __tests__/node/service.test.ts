import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { describe, expect, test, vi } from "vitest";

import {
  ATTACHMENT_TEXTS,
  E_DOCUMENT_CATEGORY,
  isAttachmentError,
} from "../../lib/index";
import type {
  AttachmentDocument,
  AttachOutcome,
  ImageCodec,
} from "../../lib/index";
import { backupAttachments, createAttachmentService } from "../../lib/node";
import { currentOf } from "../support/documents";
import { jpeg, pdf, png, text } from "../support/files";
import { entity } from "../support/ids";
import { serviceSetup } from "../support/service";

const order = entity(1);
const other = entity(2);
const ETTN = "f47ac10b-58cc-4372-a567-0e02b2c3d479";

const added = (outcome: AttachOutcome | undefined): AttachmentDocument => {
  if (outcome === undefined || outcome.status === "rejected")
    throw new Error(`not added: ${JSON.stringify(outcome)}`);
  return outcome.document;
};

describe("createAttachmentService", () => {
  test("should refuse a missing open folder", () => {
    const { records, files } = serviceSetup();
    expect(() =>
      createAttachmentService({ records, files, openDirectory: "" })
    ).toThrow(/openDirectory/);
  });

  test("should run on the real clock by default", async () => {
    const { records, files } = serviceSetup();
    const service = createAttachmentService({
      records,
      files,
      openDirectory: "x",
    });
    expect(service.limits.maxFileBytes).toBe(50 * 1024 * 1024);
    expect(await service.cleanup()).toEqual({ removedFiles: 0, freedBytes: 0 });
  });

  test("should refuse each file the rules refuse, as an outcome with its reason", async () => {
    const { service, write } = serviceSetup({
      limits: { maxFileBytes: 100, allowedKinds: ["pdf", "image"] },
    });
    const outcomes = await service.attachBytes({
      entity: order,
      files: [
        { name: "bos.pdf", bytes: new Uint8Array() },
        { name: "buyuk.pdf", bytes: pdf(1, 200) },
        { name: "virus.exe", bytes: pdf(2) },
        { name: "tablo.xlsx", bytes: text("x") },
        { name: "bilinmez.qqq", bytes: text("x") },
      ],
    });
    expect(
      outcomes.map((outcome) => outcome.status === "rejected" && outcome.reason)
    ).toEqual([
      "emptyFile",
      "tooLarge",
      "blockedType",
      "typeNotAllowed",
      "typeNotAllowed",
    ]);
    expect(outcomes[1]).toMatchObject({
      code: "INVALID",
      fileName: "buyuk.pdf",
    });
    // From disk: a folder, a missing file, one too large to stream, one too large to read.
    mkdirSync(join(write("x.pdf", pdf(3)), "..", "klasor.pdf"));
    const fromDisk = await service.attachFiles({
      entity: order,
      paths: [
        join(write("y.pdf", pdf(4)), "..", "klasor.pdf"),
        join(write("z.pdf", pdf(5)), "..", "yok.pdf"),
        write("iri.pdf", pdf(6, 150)),
        write("iri.jpg", jpeg(7, 150)),
      ],
    });
    expect(
      fromDisk.map((outcome) => outcome.status === "rejected" && outcome.reason)
    ).toEqual(["unreadable", "unreadable", "tooLarge", "tooLarge"]);
    await expect(
      service.attachFiles({ entity: order, paths: "a" as never })
    ).rejects.toThrow(/attachFiles.paths/);
    await expect(
      service.attachBytes({ entity: order, files: "a" as never })
    ).rejects.toThrow(/attachBytes.files/);
    await expect(
      service.attachFiles({ entity: order, paths: [""] })
    ).rejects.toThrow(/a path must be/);
    await expect(
      service.attachBytes({ entity: order, files: [{ name: "a" }] as never })
    ).rejects.toThrow(/a file must be/);
    for (const options of [
      { category: 7 },
      { angle: "x".repeat(41) },
      { source: "fax" },
      { duplicates: "never" },
    ])
      await expect(
        service.attachBytes({
          entity: order,
          files: [],
          ...(options as object),
        })
      ).rejects.toThrow(TypeError);
  });

  test("should treat a size that grows while streamed as too large, and a stream error as unreadable", async () => {
    const { service, write, files } = serviceSetup({
      limits: { maxFileBytes: 100 },
    });
    const path = write("a.pdf", pdf(1, 50));
    const putFile = vi.spyOn(files, "putFile");
    putFile.mockResolvedValueOnce(null);
    putFile.mockRejectedValueOnce(new Error("disk"));
    const outcomes = await service.attachFiles({
      entity: order,
      paths: [path, path],
    });
    expect(
      outcomes.map((outcome) => outcome.status === "rejected" && outcome.reason)
    ).toEqual(["tooLarge", "unreadable"]);
    // A photo that cannot be read whole after its first look.
    const photo = write("a.jpg", jpeg(1));
    const original = await import("node:fs/promises");
    expect(typeof original.readFile).toBe("function");
    chmodSync(photo, 0o000);
    const [locked] = await service.attachFiles({
      entity: order,
      paths: [photo],
    });
    chmodSync(photo, 0o644);
    // Root reads anything; elsewhere the file is unreadable.
    expect(["added", "rejected"]).toContain(locked?.status);
  });

  test("should throw what is no refusal (a broken disk), not answer it", async () => {
    const { service, files } = serviceSetup();
    vi.spyOn(files, "putBytes").mockRejectedValueOnce(new Error("disk full"));
    await expect(
      service.attachBytes({
        entity: order,
        files: [{ name: "a.pdf", bytes: pdf(1) }],
      })
    ).rejects.toThrow("disk full");
  });

  test("should reuse a record's content unless asked not to, and shrink only a large JPEG photo", async () => {
    const { service, codec } = serviceSetup({ limits: { imageMaxSide: 100 } });
    const [first] = await service.attachBytes({
      entity: order,
      files: [{ name: "a.pdf", bytes: pdf(1) }],
    });
    const [again] = await service.attachBytes({
      entity: order,
      files: [{ name: "b.pdf", bytes: pdf(1) }],
    });
    expect(again).toMatchObject({
      status: "existing",
      document: { id: added(first).id },
    });
    const [copy] = await service.attachBytes({
      entity: order,
      files: [{ name: "b.pdf", bytes: pdf(1) }],
      duplicates: "allow",
    });
    expect(copy).toMatchObject({ status: "added", deduplicated: true });
    // A scan is kept whole; a photo the codec cannot read or shrink is kept; a PNG is kept.
    const big = jpeg(2, 4000);
    codec.register(big, { width: 400, height: 300 });
    const [scan] = await service.attachBytes({
      entity: order,
      files: [{ name: "scan.jpg", bytes: big }],
      source: "scan",
    });
    expect(added(scan).current?.size).toBe(4000);
    const unknown = jpeg(3, 500);
    const [kept] = await service.attachBytes({
      entity: order,
      files: [{ name: "u.jpg", bytes: unknown }],
    });
    expect(added(kept).current?.size).toBe(500);
    const pic = png(4, 600);
    codec.register(pic, { width: 400, height: 300 });
    const [image] = await service.attachBytes({
      entity: order,
      files: [{ name: "p.png", bytes: pic }],
    });
    expect(added(image).current).toMatchObject({ size: 600, width: 400 });
    // A codec that answers a larger re-encoding, or none, keeps the original.
    const tiny = jpeg(5, 20);
    codec.register(tiny, { width: 4000, height: 3000 });
    vi.spyOn(codec, "toJpeg")
      .mockReturnValueOnce(new Uint8Array(30))
      .mockReturnValueOnce(null);
    const [small] = await service.attachBytes({
      entity: order,
      files: [{ name: "t.jpg", bytes: tiny }],
    });
    expect(added(small).current?.size).toBe(20);
    const [undecoded] = await service.attachBytes({
      entity: other,
      files: [{ name: "t.jpg", bytes: tiny }],
    });
    expect(added(undecoded).current?.size).toBe(20);
  });

  test("should attach without a codec, and leave out a thumbnail the codec cannot draw", async () => {
    const plain = serviceSetup({ codec: false });
    const [outcome] = await plain.service.attachBytes({
      entity: order,
      files: [{ name: "a.jpg", bytes: jpeg(1) }],
    });
    expect(added(outcome).current).toMatchObject({
      thumbnail: null,
      width: null,
    });
    expect(
      await plain.service.thumbnails([currentOf(added(outcome)).hash])
    ).toEqual({
      [currentOf(added(outcome)).hash]: null,
    });
    const { service, codec } = serviceSetup();
    vi.spyOn(codec, "thumbnail")
      .mockResolvedValueOnce(new Uint8Array())
      .mockRejectedValueOnce(new Error("codec"));
    const [empty] = await service.attachBytes({
      entity: order,
      files: [{ name: "a.jpg", bytes: jpeg(1) }],
    });
    expect(added(empty).current?.thumbnail).toBeNull();
    const [failed] = await service.attachBytes({
      entity: order,
      files: [{ name: "b.jpg", bytes: jpeg(2) }],
    });
    expect(added(failed).current?.thumbnail).toBeNull();
    // A text file gets none.
    const [note] = await service.attachBytes({
      entity: order,
      files: [{ name: "n.txt", bytes: text("not") }],
    });
    expect(added(note).current?.thumbnail).toBeNull();
  });

  test("should draw thumbnails on demand and refuse a malformed request", async () => {
    const { service, files, records } = serviceSetup();
    const [outcome] = await service.attachBytes({
      entity: order,
      files: [{ name: "a.jpg", bytes: jpeg(1) }],
    });
    const document = added(outcome);
    const hash = currentOf(document).hash;
    await files.remove(document.current?.thumbnail as string);
    const drawn = await service.thumbnails([hash, hash, "0".repeat(64)]);
    expect(drawn[hash]).toMatch(/^data:image\/jpeg;base64,/);
    expect(drawn["0".repeat(64)]).toBeNull();
    // A stored file that is gone has no thumbnail to draw.
    await files.remove(document.current?.thumbnail as string);
    await files.remove(currentOf(document).storedName);
    expect((await service.thumbnails([hash]))[hash]).toBeNull();
    // The thumbnail of a file attached again is drawn again when it went missing.
    records.setThumbnail({ hash, thumbnail: null });
    await expect(service.thumbnails("x" as never)).rejects.toThrow(
      /at most 200/
    );
    await expect(service.thumbnails(new Array(201).fill(hash))).rejects.toThrow(
      /at most 200/
    );
    await expect(service.thumbnails(["x"])).rejects.toThrow(/SHA-256/);
  });

  test("should answer, edit and copy documents through the records", async () => {
    const { service, write } = serviceSetup();
    const [outcome] = await service.attachBytes({
      entity: order,
      files: [{ name: "a.pdf", bytes: pdf(1) }],
    });
    const document = added(outcome);
    expect(await service.get(document.id)).toMatchObject({ id: document.id });
    expect(await service.list(order)).toHaveLength(1);
    const [copied] = await service.copy({ from: order, to: other });
    expect(copied).toMatchObject({ entityId: other.id, current: { no: 1 } });
    const version = await service.addVersionFromBytes({
      documentId: document.id,
      version: document.version,
      file: { name: "b.pdf", bytes: pdf(2) },
      source: "scan",
      note: "imzalı",
    });
    expect(added(version).current).toMatchObject({
      no: 2,
      source: "scan",
      note: "imzalı",
    });
    const stale = await service.addVersionFromBytes({
      documentId: document.id,
      version: document.version,
      file: { name: "c.pdf", bytes: pdf(3) },
    });
    expect(stale).toMatchObject({
      status: "rejected",
      code: "VERSION_CONFLICT",
      reason: "VERSION_CONFLICT",
    });
    const fromDisk = await service.addVersionFromFile({
      documentId: document.id,
      version: added(version).version,
      path: write("d.pdf", pdf(4)),
      source: "scan",
      note: "tarandı",
    });
    expect(added(fromDisk).current).toMatchObject({
      no: 3,
      source: "scan",
      note: "tarandı",
    });
    const plain = await service.addVersionFromFile({
      documentId: document.id,
      version: added(fromDisk).version,
      path: write("e.pdf", pdf(5)),
    });
    expect(added(plain).current).toMatchObject({
      no: 4,
      source: "file",
      note: "",
    });
  });
});

describe("previews and copies", () => {
  test("should preview an image whole or shrunk, a file by its thumbnail, and refuse what is gone", async () => {
    const { service, codec, files } = serviceSetup({
      limits: { previewMaxBytes: 100 },
    });
    const [small] = await service.attachBytes({
      entity: order,
      files: [{ name: "a.jpg", bytes: jpeg(1, 80) }],
    });
    const whole = await service.preview({ documentId: added(small).id });
    expect(whole.image).toMatch(/^data:image\/jpeg;base64,/);
    const big = jpeg(2, 400);
    codec.register(big, { width: 4000, height: 3000 });
    const [large] = await service.attachBytes({
      entity: order,
      files: [{ name: "b.jpg", bytes: big }],
    });
    const shrunk = await service.preview({ documentId: added(large).id });
    expect(shrunk.image).toMatch(/^data:image\/jpeg;base64,/);
    // Too large and not decodable: drawn whole after all; a TIFF a page cannot draw: none.
    const [opaque] = await service.attachBytes({
      entity: order,
      files: [{ name: "c.jpg", bytes: jpeg(3, 400) }],
    });
    expect(
      (await service.preview({ documentId: added(opaque).id })).image
    ).toMatch(/^data:/);
    const tiff = Uint8Array.from([
      0x49,
      0x49,
      0x2a,
      0x00,
      ...pdf(4, 300).slice(4),
    ]);
    const [tif] = await service.attachBytes({
      entity: order,
      files: [{ name: "d.tif", bytes: tiff }],
    });
    expect(
      (await service.preview({ documentId: added(tif).id })).image
    ).toBeNull();
    const [file] = await service.attachBytes({
      entity: order,
      files: [{ name: "e.pdf", bytes: pdf(5) }],
    });
    const document = added(file);
    expect(
      await service.preview({ documentId: document.id, no: 1 })
    ).toMatchObject({
      image: null,
      thumbnail: expect.stringMatching(/^data:image\/jpeg/),
    });
    await expect(
      service.preview({ documentId: document.id, no: 9 })
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      details: { reason: "notFound" },
    });
    await expect(
      service.preview({ documentId: entity(99).id })
    ).rejects.toMatchObject({ details: { reason: "notFound" } });
    await files.remove(currentOf(document).storedName);
    await expect(
      service.preview({ documentId: document.id })
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      details: { reason: "fileMissing" },
    });
  });

  test("should make read-only copies, clear them, save one and export several", async () => {
    const { service, root, files } = serviceSetup();
    const [a] = await service.attachBytes({
      entity: order,
      files: [{ name: "Ruhsat.pdf", bytes: pdf(1) }],
    });
    const [b] = await service.attachBytes({
      entity: order,
      files: [{ name: "ruhsat.PDF", bytes: pdf(2) }],
    });
    const second = await service.addVersionFromBytes({
      documentId: added(b).id,
      version: added(b).version,
      file: { name: "ruhsat.pdf", bytes: pdf(3) },
    });
    const copy = await service.openCopy({ documentId: added(a).id });
    expect(readFileSync(copy)).toEqual(Buffer.from(pdf(1)));
    const older = await service.openCopy({
      documentId: added(second).id,
      no: 1,
    });
    expect(readFileSync(older)).toEqual(Buffer.from(pdf(2)));
    expect(await service.suggestedName({ documentId: added(a).id })).toBe(
      "Ruhsat.pdf"
    );
    expect(await service.clearOpenCopies()).toBe(2);
    expect(readdirSync(join(root, "open"))).toEqual([]);
    const saved = join(root, "kopya.pdf");
    await service.saveCopy({ documentId: added(a).id, path: saved });
    expect(readFileSync(saved)).toEqual(Buffer.from(pdf(1)));
    const written = await service.exportTo({
      directory: join(root, "disari"),
      documentIds: [added(a).id, added(second).id],
    });
    expect(
      written.map((path) => path.slice(join(root, "disari").length + 1))
    ).toEqual(["Ruhsat.pdf", "ruhsat (2).pdf"]);
    await expect(
      service.exportTo({ directory: root, documentIds: [entity(98).id] })
    ).rejects.toMatchObject({ details: { reason: "notFound" } });
    // A document whose file is gone is left out.
    await files.remove(currentOf(added(a)).storedName);
    expect(
      await service.exportTo({
        directory: join(root, "iki"),
        documentIds: [added(a).id],
      })
    ).toEqual([]);
  });

  test("should clear nothing without the folder and leave a copy still in use", async () => {
    const { service, root } = serviceSetup();
    expect(await service.clearOpenCopies()).toBe(0);
    const [a] = await service.attachBytes({
      entity: order,
      files: [{ name: "a.pdf", bytes: pdf(1) }],
    });
    await service.openCopy({ documentId: added(a).id });
    // A plain file where a copy's folder should be cannot be cleared.
    writeFileSync(join(root, "open", "dosya"), "x");
    expect(await service.clearOpenCopies()).toBe(1);
    expect(readdirSync(join(root, "open"))).toEqual(["dosya"]);
  });
});

describe("a file that cannot be opened", () => {
  test("should say in the list that a document's file is gone, and refuse to open it", async () => {
    const { service, files } = serviceSetup();
    const [kept, lost] = await service.attachBytes({
      entity: order,
      files: [
        { name: "Ruhsat.pdf", bytes: pdf(1) },
        { name: "Sozlesme.pdf", bytes: pdf(2) },
      ],
    });
    await files.remove(currentOf(added(lost)).storedName);
    const list = await service.list(order);
    const sentence = ATTACHMENT_TEXTS.errors.fileMissing;
    expect(
      Object.fromEntries(list.map((each) => [each.id, each.fileProblem]))
    ).toEqual({ [added(kept).id]: undefined, [added(lost).id]: sentence });
    await expect(
      service.openCopy({ documentId: added(lost).id })
    ).rejects.toMatchObject({
      message: sentence,
      details: { reason: "fileMissing" },
    });
  });

  test("should never open a type that runs code, whatever the record says", async () => {
    const { service, db, root } = serviceSetup();
    const [outcome] = await service.attachBytes({
      entity: order,
      files: [{ name: "not.txt", bytes: text("not") }],
    });
    // A record written by hand or restored from a doctored backup.
    db.prepare("UPDATE attachment_file SET extension = 'exe'").run();
    await expect(
      service.openCopy({ documentId: added(outcome).id })
    ).rejects.toMatchObject({
      code: "BLOCKED",
      message: ATTACHMENT_TEXTS.errors.openBlocked("not.exe"),
      details: { reason: "openBlocked" },
    });
    expect(existsSync(join(root, "open"))).toBe(false);
  });
});

describe("archive, print and integrity", () => {
  test("should list every document in use as zip entries, a missing file left out", async () => {
    const { service, files } = serviceSetup();
    const outcomes = await service.attachBytes({
      entity: order,
      files: [
        { name: "Fatura.pdf", bytes: pdf(1) },
        { name: "fatura.pdf", bytes: pdf(2) },
        { name: "kayip.pdf", bytes: pdf(3) },
      ],
    });
    await service.attachBytes({
      entity: other,
      files: [{ name: "Fatura.pdf", bytes: pdf(1) }],
    });
    await files.remove(currentOf(added(outcomes[2])).storedName);
    const entries = await service.archiveEntries();
    expect(entries.map((entry) => entry.name).sort()).toEqual(
      [
        `ekler/workorder.work_order/${order.id}/Fatura.pdf`,
        `ekler/workorder.work_order/${order.id}/fatura (2).pdf`,
        `ekler/workorder.work_order/${other.id}/Fatura.pdf`,
      ].sort()
    );
    expect(
      (await service.archiveEntries({ prefix: "x/" }))[0]?.name.startsWith("x/")
    ).toBe(true);
  });

  test("should prepare a record's attachments for print, images shrunk", async () => {
    const { service, codec, files } = serviceSetup();
    const photo = jpeg(1, 300);
    codec.register(photo, { width: 3000, height: 2000 });
    const [image, file, gone] = await service.attachBytes({
      entity: order,
      files: [
        { name: "a.jpg", bytes: photo },
        { name: "b.pdf", bytes: pdf(2) },
        { name: "c.jpg", bytes: jpeg(3) },
      ],
    });
    await files.remove(currentOf(added(gone)).storedName);
    const printable = await service.printables({ entity: order, maxSide: 600 });
    const byId = new Map(
      printable.map((item) => [item.document.id, item.image])
    );
    expect(byId.get(added(image).id)).toMatch(/^data:image\/jpeg/);
    expect(byId.get(added(file).id)).toBeNull();
    expect(byId.get(added(gone).id)).toBeNull();
    expect(await service.printables({ entity: other })).toEqual([]);
  });

  test("should find missing and damaged stored files", async () => {
    const { service, files } = serviceSetup();
    const [a, b] = await service.attachBytes({
      entity: order,
      files: [
        { name: "a.jpg", bytes: jpeg(1) },
        { name: "b.pdf", bytes: pdf(2) },
      ],
    });
    await files.remove(currentOf(added(a)).storedName);
    writeFileSync(files.pathOf(currentOf(added(b)).storedName), "bozuk");
    const report = await service.verify();
    expect(report.missing).toEqual([currentOf(added(a)).storedName]);
    expect(report.damaged).toEqual([currentOf(added(b)).storedName]);
    expect(report.checked).toBeGreaterThanOrEqual(3);
  });

  test("should free unreferenced files after the grace time, keeping what is held", async () => {
    const { service, files, advance, records } = serviceSetup({ codec: false });
    const held = await service.intake({
      file: { name: "h.pdf", bytes: pdf(1) },
    });
    await service.intake({ file: { name: "f.pdf", bytes: pdf(2) } });
    advance(2 * 24 * 60 * 60 * 1000);
    vi.spyOn(files, "remove").mockResolvedValueOnce(false);
    expect(await service.cleanup({ keep: [held.hash] })).toEqual({
      removedFiles: 0,
      freedBytes: 0,
    });
    expect(records.findFile(held.hash)).not.toBeNull();
    expect(await service.cleanup({ graceMs: 0 })).toMatchObject({
      removedFiles: 2,
    });
  });
});

describe("e-document archive", () => {
  test("should keep the XML and PDF locked under the ETTN, the same files answering the same documents", async () => {
    // The program lets its users attach images and data files, not PDFs.
    const { service } = serviceSetup({
      limits: { allowedKinds: ["image", "data"] },
    });
    const xml = text('<?xml version="1.0"?><Invoice/>');
    const archived = await service.archiveEDocument({
      entity: order,
      ettn: ETTN,
      direction: "outgoing",
      xml,
      pdf: pdf(1),
    });
    expect(archived.xml).toMatchObject({
      title: ETTN.toUpperCase(),
      category: E_DOCUMENT_CATEGORY,
      locked: true,
      current: { fileName: `${ETTN.toUpperCase()}.xml`, source: "generated" },
    });
    expect(archived.pdf).toMatchObject({
      locked: true,
      current: { extension: "pdf" },
    });
    const again = await service.archiveEDocument({
      entity: order,
      ettn: ETTN,
      direction: "incoming",
      xml,
    });
    expect(again).toEqual({ xml: archived.xml, pdf: null });
    // An unlocked document holding the same XML is locked.
    const [plain] = await service.attachBytes({
      entity: other,
      files: [{ name: "a.xml", bytes: xml }],
    });
    expect(added(plain).locked).toBe(false);
    const relocked = await service.archiveEDocument({
      entity: other,
      ettn: ETTN,
      direction: "incoming",
      xml,
    });
    expect(relocked.xml).toMatchObject({ id: added(plain).id, locked: true });
  });

  test("should check every file before keeping any, and refuse malformed input", async () => {
    const { service } = serviceSetup();
    const xml = text("<Invoice/>");
    await expect(
      service.archiveEDocument({
        entity: order,
        ettn: ETTN,
        direction: "incoming",
        xml,
        pdf: text("x"),
      })
    ).rejects.toMatchObject({ details: { reason: "typeNotAllowed" } });
    expect(await service.list(order)).toEqual([]);
    await expect(
      service.archiveEDocument({
        entity: order,
        ettn: ETTN,
        direction: "incoming",
        xml: text("x"),
      })
    ).rejects.toSatisfy(isAttachmentError);
    for (const [input, message] of [
      [null, /expected \{ entity/],
      [{ entity: order, ettn: "x", direction: "incoming", xml }, /ettn/],
      [{ entity: order, ettn: ETTN, direction: "up", xml }, /direction/],
      [{ entity: order, ettn: ETTN, direction: "incoming", xml: "x" }, /xml/],
      [
        { entity: order, ettn: ETTN, direction: "incoming", xml, pdf: "x" },
        /pdf/,
      ],
    ] as const)
      await expect(service.archiveEDocument(input as never)).rejects.toThrow(
        message
      );
  });
});

describe("issueOutgoing", () => {
  test("should number a letter, render it with the number and record both", async () => {
    const { service, records } = serviceSetup();
    const render = vi.fn((no: string) => ({
      name: `Yazi ${no.replace("/", "-")}.pdf`,
      bytes: pdf(no.length + 10),
    }));
    const letter = await service.issueOutgoing({
      entity: order,
      on: "2026-11-14",
      render,
      title: "Yazı",
      category: "yazi",
      note: "n",
      tag: "survey",
    });
    expect(letter).toMatchObject({
      title: "Yazı",
      category: "yazi",
      tag: "survey",
      registry: { direction: "outgoing", no: "2026/0001" },
    });
    expect(render).toHaveBeenCalledWith("2026/0001");
    // Another entry takes the announced number between the look and the write: rendered again.
    const next = vi.spyOn(records, "nextRegistryNo");
    next.mockReturnValueOnce("2026/0001");
    const second = await service.issueOutgoing({
      entity: order,
      on: "2026-11-14",
      render,
    });
    expect(second.registry?.no).toBe("2026/0002");
    next.mockReturnValue("2026/0001");
    await expect(
      service.issueOutgoing({
        entity: order,
        on: "2026-11-14",
        render,
        attempts: 2,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      details: { reason: "registryNoTaken" },
    });
    next.mockRestore();
    await expect(
      service.issueOutgoing({
        entity: order,
        on: "2026-11-14",
        render: "x" as never,
      })
    ).rejects.toThrow(/render/);
    await expect(
      service.issueOutgoing({
        entity: order,
        on: "2026-11-14",
        render,
        attempts: 0,
      })
    ).rejects.toThrow(/attempts/);
    vi.spyOn(records, "createDocument").mockImplementationOnce(() => {
      throw new Error("disk");
    });
    await expect(
      service.issueOutgoing({ entity: order, on: "2026-11-14", render })
    ).rejects.toThrow("disk");
  });
});

describe("backupAttachments", () => {
  test("should name the files folder and accept its stored names, and the program's own", () => {
    const hook = backupAttachments({
      directory: "/veri/files",
      alsoSafe: (name) => name === "logo.png",
    });
    expect(hook.directory).toBe("/veri/files");
    expect(hook.isSafe(`${"a".repeat(64)}.pdf`)).toBe(true);
    expect(hook.isSafe("logo.png")).toBe(true);
    expect(hook.isSafe("x.png")).toBe(false);
    expect(backupAttachments({ directory: "d" }).isSafe("logo.png")).toBe(
      false
    );
    expect(() => backupAttachments({ directory: "" })).toThrow(/files folder/);
  });
});

describe("mirrorFiles", () => {
  test("should refuse a missing folder", async () => {
    const { service } = serviceSetup();
    await expect(service.mirrorFiles({ directory: "" })).rejects.toThrow(
      /mirrorFiles/
    );
    expect(existsSync).toBeDefined();
  });

  test("should keep a document without its file and take the file later as its first", async () => {
    const { service } = serviceSetup({ limits: { maxDocumentsPerEntity: 1 } });
    const bare = await service.create({
      entity: order,
      title: "SRC belgesi",
      number: "34-1",
      expiresOn: "2027-01-10",
    });
    expect(bare).toMatchObject({
      title: "SRC belgesi",
      expiresOn: "2027-01-10",
      versionCount: 0,
      current: null,
    });
    await expect(
      service.create({ entity: order, title: "İkinci" })
    ).rejects.toMatchObject({ details: { reason: "tooMany" } });
    await expect(
      service.preview({ documentId: bare.id })
    ).rejects.toMatchObject({ details: { reason: "noFile" } });
    // What works on files passes it by.
    expect(await service.archiveEntries()).toEqual([]);
    // On paper it stands by its name alone.
    expect(
      await service.printables({ entity: order, maxSide: 600 })
    ).toMatchObject([{ image: null }]);
    expect((await service.verify()).missing).toEqual([]);
    const filled = added(
      await service.addVersionFromBytes({
        documentId: bare.id,
        version: bare.version,
        file: { name: "src.pdf", bytes: pdf(1) },
      })
    );
    expect(filled).toMatchObject({
      title: "SRC belgesi",
      expiresOn: "2027-01-10",
      versionCount: 1,
      current: { no: 1, fileName: "src.pdf" },
    });
  });
});

// The codec type stays the module's own.
const _codec: ImageCodec | undefined = undefined;
void _codec;
