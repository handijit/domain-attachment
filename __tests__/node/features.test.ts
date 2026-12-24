import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test, vi } from "vitest";

import { AttachmentError, storedFileName } from "../../lib/index";
import type { AttachOutcome, AttachmentDocument } from "../../lib/index";
import { copyStoredFiles, relocateFilesFolder } from "../../lib/node";
import { currentOf } from "../support/documents";
import { jpeg, pdf } from "../support/files";
import { tempFolder } from "../support/folders";
import { entity } from "../support/ids";
import { serviceSetup } from "../support/service";

const car = entity(1, "workorder.work_order");
const DAY = 24 * 60 * 60 * 1000;

const added = (outcome: AttachOutcome | undefined): AttachmentDocument => {
  if (outcome?.status !== "added")
    throw new Error(`not added: ${JSON.stringify(outcome)}`);
  return outcome.document;
};

describe("tagged photos", () => {
  test("should attach photos with a tag and an angle, shrunk to 1920 with a 320 thumbnail", async () => {
    const { service, codec, records } = serviceSetup({
      limits: { imageMaxSide: 1920, thumbnailSide: 320 },
    });
    const thumbnail = vi.spyOn(codec, "thumbnail");
    const photo = jpeg(1, 4000);
    codec.register(photo, { width: 4032, height: 3024 });
    const [front] = await service.attachBytes({
      entity: car,
      files: [{ name: "on.jpg", bytes: photo }],
      source: "camera",
      tag: "intake",
      angle: "ön",
    });
    expect(added(front)).toMatchObject({
      tag: "intake",
      angle: "ön",
      current: { width: 1920, height: 1440, source: "camera" },
    });
    // The longest side was asked for at 1920; the thumbnail at 320.
    expect(thumbnail.mock.calls.map((call) => call[1])).toEqual([320]);
    // A photo already small enough is kept as it is.
    const small = jpeg(2, 300);
    codec.register(small, { width: 1920, height: 1080 });
    const [kept] = await service.attachFiles({
      entity: car,
      paths: [serviceSetup().write("arka.jpg", small)],
      tag: "delivery",
      angle: "arka",
    });
    expect(added(kept).current).toMatchObject({ size: 300, width: 1920 });
    expect(
      records
        .listDocuments({ entity: car, tag: "delivery" })
        .map((d) => d.angle)
    ).toEqual(["arka"]);
    // Without labels the document has none.
    const [plain] = await service.attachBytes({
      entity: car,
      files: [{ name: "x.pdf", bytes: pdf(1) }],
    });
    expect(added(plain)).toMatchObject({ tag: "", angle: "" });
    // A malformed tag is the caller's mistake, found before any file is stored.
    await expect(
      service.attachBytes({
        entity: car,
        files: [{ name: "y.pdf", bytes: pdf(2) }],
        tag: "Kabul",
      })
    ).rejects.toThrow(/attachBytes.tag: expected a tag code/);
  });
});

describe("intake and attachStored", () => {
  test("should take a file in without a document and attach it later", async () => {
    const { service, records, write, files } = serviceSetup();
    const scanned = await service.intake({
      path: write("tarama.pdf", pdf(1)),
      source: "scan",
    });
    expect(scanned).toMatchObject({ kind: "pdf", extension: "pdf" });
    expect(await files.has(scanned.storedName)).toBe(true);
    const fromBytes = await service.intake({
      file: { name: "foto.jpg", bytes: jpeg(3) },
    });
    expect(fromBytes.kind).toBe("image");
    records.setExtractedText({ hash: scanned.hash, text: "Fatura 123" });
    const outcome = await service.attachStored({
      entity: car,
      hash: scanned.hash,
      fileName: "Fatura 123.pdf",
      category: "fatura",
      source: "scan",
      tag: "incident",
    });
    expect(outcome).toMatchObject({ status: "added", deduplicated: true });
    expect(added(outcome)).toMatchObject({
      title: "Fatura 123",
      category: "fatura",
      tag: "incident",
      current: { fileName: "Fatura 123.pdf", source: "scan" },
    });
    // The same content again answers the record's document.
    expect(
      (await service.attachStored({ entity: car, hash: scanned.hash })).status
    ).toBe("existing");
    // Without a name it goes by its hash.
    const other = await service.attachStored({
      entity: entity(2, "workorder.work_order"),
      hash: fromBytes.hash,
    });
    expect(added(other).current?.fileName).toBe(
      `${fromBytes.hash.slice(0, 12)}.jpg`
    );
    expect(
      records.searchText({ text: "fatura" }).map((match) => match.hash)
    ).toEqual([scanned.hash]);
  });

  test("should refuse what cannot be taken in or attached", async () => {
    const { service, files } = serviceSetup();
    await expect(
      service.intake({ file: { name: "x.exe", bytes: pdf(1) } })
    ).rejects.toBeInstanceOf(AttachmentError);
    await expect(service.intake(null as never)).rejects.toThrow(
      /intake: expected/
    );
    await expect(
      service.intake({ file: { name: "x.pdf" } } as never)
    ).rejects.toThrow(TypeError);
    await expect(
      service.attachStored({ entity: car, hash: "x" })
    ).rejects.toThrow(/attachStored.hash/);
    await expect(
      service.attachStored({
        entity: { type: "x", id: "y" },
        hash: "a".repeat(64),
      })
    ).rejects.toThrow(/attachStored.entity/);
    expect(
      await service.attachStored({ entity: car, hash: "a".repeat(64) })
    ).toMatchObject({
      status: "rejected",
      code: "NOT_FOUND",
      fileName: "a".repeat(64),
    });
    const stored = await service.intake({
      file: { name: "y.pdf", bytes: pdf(2) },
    });
    await files.remove(stored.storedName);
    expect(
      await service.attachStored({
        entity: car,
        hash: stored.hash,
        fileName: "y.pdf",
      })
    ).toMatchObject({
      status: "rejected",
      code: "NOT_FOUND",
      reason: "fileMissing",
      fileName: "y.pdf",
    });
  });

  test("should keep a file taken in through the grace time, then forget it", async () => {
    const { service, records, files, advance } = serviceSetup();
    const stored = await service.intake({
      file: { name: "z.pdf", bytes: pdf(3) },
    });
    advance(60_000);
    expect((await service.cleanup()).removedFiles).toBe(0);
    expect(records.findFile(stored.hash)).not.toBeNull();
    advance(2 * DAY);
    // The file and its thumbnail.
    expect((await service.cleanup()).removedFiles).toBe(2);
    expect(records.findFile(stored.hash)).toBeNull();
    expect(await files.has(stored.storedName)).toBe(false);
  });
});

describe("the incremental attachment backup and moving the folder", () => {
  test("should copy only what the mirror lacks, checking every file", async () => {
    const { service, root, files } = serviceSetup();
    const mirror = join(root, "yedek-disk");
    const [first] = await service.attachBytes({
      entity: car,
      files: [{ name: "a.jpg", bytes: jpeg(1) }],
    });
    const one = await service.mirrorFiles({ directory: mirror });
    // The file and its thumbnail.
    expect(one).toMatchObject({
      copied: 2,
      skipped: 0,
      missing: [],
      damaged: [],
    });
    expect(one.bytes).toBeGreaterThan(0);
    await service.attachBytes({
      entity: car,
      files: [{ name: "b.pdf", bytes: pdf(2) }],
    });
    const two = await service.mirrorFiles({ directory: mirror });
    expect(two).toMatchObject({ copied: 2, skipped: 2 });
    // A damaged file is not copied; a missing one is reported.
    const document = added(first);
    writeFileSync(files.pathOf(currentOf(document).storedName), "bozuk");
    await service.attachBytes({
      entity: car,
      files: [{ name: "c.pdf", bytes: pdf(3) }],
    });
    const c = (await service.list(car)).find((d) => d.title === "c");
    await files.remove(c?.current?.storedName as string);
    const fresh = join(root, "yeni-yedek");
    const three = await service.mirrorFiles({ directory: fresh });
    expect(three.damaged).toEqual([currentOf(document).storedName]);
    expect(three.missing).toEqual([c?.current?.storedName]);
    expect(readdirSync(fresh).some((name) => name.endsWith(".part"))).toBe(
      false
    );
    await expect(service.mirrorFiles({ directory: "" })).rejects.toThrow(
      /mirrorFiles.directory/
    );
  });

  test("should copy the stored names of a folder and pass over the rest", async () => {
    const from = tempFolder();
    const to = join(tempFolder(), "hedef");
    const hash = "0".repeat(63) + "1";
    writeFileSync(join(from, "notes.txt"), "x");
    const report = await copyStoredFiles({
      from,
      to,
      names: ["notes.txt", storedFileName(hash, "pdf")],
    });
    expect(report).toEqual({
      copied: 0,
      skipped: 0,
      bytes: 0,
      missing: [storedFileName(hash, "pdf")],
      damaged: [],
    });
    mkdirSync(join(from, storedFileName(hash, "jpg")));
    expect(
      (
        await copyStoredFiles({
          from,
          to,
          names: [storedFileName(hash, "jpg")],
        })
      ).missing
    ).toEqual([storedFileName(hash, "jpg")]);
  });

  test("should move the files folder to another disk and remove the old names only when whole", async () => {
    const { service, root, files, records } = serviceSetup();
    await service.attachBytes({
      entity: car,
      files: [
        { name: "a.jpg", bytes: jpeg(1) },
        { name: "b.pdf", bytes: pdf(2) },
      ],
    });
    writeFileSync(join(files.directory, "program.png"), "own");
    const names = records.fileNames().sort();
    const target = join(root, "ikinci-disk", "ekler");
    const report = await relocateFilesFolder({
      from: files.directory,
      to: target,
      removeSource: true,
    });
    expect(report).toMatchObject({
      copied: names.length,
      removed: names.length,
      damaged: [],
    });
    expect(readdirSync(target).sort()).toEqual(names);
    expect(readdirSync(files.directory)).toEqual(["program.png"]);
    // Kept when a file arrived damaged, or when not asked.
    const again = join(root, "ucuncu");
    mkdirSync(again);
    const name = names.find((entry) => entry.endsWith(".pdf")) as string;
    writeFileSync(join(target, name), "bozuk");
    const partial = await relocateFilesFolder({
      from: target,
      to: again,
      removeSource: true,
    });
    expect(partial).toMatchObject({ damaged: [name], removed: 0 });
    expect(existsSync(join(target, name))).toBe(true);
    const kept = await relocateFilesFolder({
      from: again,
      to: join(root, "d"),
    });
    expect(kept.removed).toBe(0);
    // Never into itself.
    await expect(
      relocateFilesFolder({ from: target, to: target })
    ).rejects.toThrow(/outside the files folder/);
    await expect(
      relocateFilesFolder({ from: target, to: join(target, "alt") })
    ).rejects.toThrow(/outside the files folder/);
    // Its parent is outside.
    expect(
      (await relocateFilesFolder({ from: again, to: root })).copied
    ).toBeGreaterThanOrEqual(0);
  });
});
