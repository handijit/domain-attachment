import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { createDataKey, isSealed } from "@handijitcom/data/node";
import { describe, expect, test, vi } from "vitest";

import { storedFileName, thumbnailFileName } from "../../lib/index";
import {
  copyStoredFiles,
  createFileStore,
  relocateFilesFolder,
} from "../../lib/node";
import { currentOf } from "../support/documents";
import { jpeg, pdf, text } from "../support/files";
import { tempFolder } from "../support/folders";
import { entity } from "../support/ids";
import { serviceSetup } from "../support/service";

const { dataKey } = createDataKey();
const key = async () => dataKey;
const patient = entity(1, "practice.client");
const SECRET = "Danışanın raporu: gizli";

/** Every file under a folder whose bytes hold `needle`. */
const plainFiles = (folder: string, needle: Uint8Array): string[] =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => readFileSync(path).includes(Buffer.from(needle)));

const store = (directory = join(tempFolder(), "files")) =>
  createFileStore({ directory, dataKey: key });

describe("an encrypted file store", () => {
  test("should keep contents encrypted and answer them whole", async () => {
    const files = store();
    const bytes = text(SECRET);
    const put = await files.putBytes(bytes, "txt");
    expect(files.isEncrypted).toBe(true);
    expect(put).toMatchObject({ size: bytes.length, created: true });
    expect(isSealed(readFileSync(files.pathOf(put.storedName)))).toBe(true);
    expect(plainFiles(files.directory, bytes)).toEqual([]);
    expect(await files.read(put.storedName)).toEqual(Buffer.from(bytes));
    expect(await files.hashOf(put.storedName)).toBe(put.hash);
    // The same content takes no second room and is not written again.
    const before = readFileSync(files.pathOf(put.storedName));
    expect(await files.putBytes(bytes, "txt")).toMatchObject({
      created: false,
    });
    expect(readFileSync(files.pathOf(put.storedName))).toEqual(before);
    // A damaged one is replaced, and told until then.
    writeFileSync(
      files.pathOf(put.storedName),
      before.subarray(0, before.length - 3)
    );
    expect(await files.hashOf(put.storedName)).not.toBe(put.hash);
    await expect(files.read(put.storedName)).rejects.toThrow();
    expect(await files.putBytes(bytes, "txt")).toMatchObject({ created: true });
    expect(await files.hashOf(put.storedName)).toBe(put.hash);
    expect(
      await files.hashOf(storedFileName("a".repeat(64), "txt"))
    ).toBeNull();
    const out = join(tempFolder(), "cikti.txt");
    await files.copyTo(put.storedName, out);
    expect(readFileSync(out, "utf8")).toBe(SECRET);
  });

  test("should take a file from disk up to the limit without a plain copy", async () => {
    const files = store();
    const source = join(tempFolder(), "a.pdf");
    writeFileSync(source, pdf(1, 300));
    expect(await files.putFile(source, "pdf", { maxBytes: 299 })).toBeNull();
    expect(existsSync(files.directory)).toBe(false);
    const put = await files.putFile(source, "pdf", { maxBytes: 300 });
    expect(put).toMatchObject({ size: 300, created: true });
    expect(plainFiles(files.directory, pdf(1, 300))).toEqual([]);
  });

  test("should leave nothing behind when a write fails, and pass a disk's fault on", async () => {
    const files = store();
    const name = storedFileName(
      (await files.putBytes(text("x"), "txt")).hash,
      "txt"
    );
    await files.remove(name);
    mkdirSync(join(files.directory, name));
    mkdirSync(join(files.directory, name, "dolu"));
    await expect(files.putBytes(text("x"), "txt")).rejects.toThrow();
    expect(
      readdirSync(files.directory).filter((entry) => entry.endsWith(".part"))
    ).toEqual([]);
    await expect(files.hashOf(name)).rejects.toThrow();
  });

  test("should encrypt what an earlier version left plain, once", async () => {
    const directory = join(tempFolder(), "files");
    const plain = createFileStore({ directory });
    expect(plain.isEncrypted).toBe(false);
    const put = await plain.putBytes(text(SECRET), "txt");
    const thumbnail = await plain.writeThumbnail(put.hash, text(SECRET));
    writeFileSync(join(directory, `.attachment-${randomUUID()}.part`), SECRET);
    expect(await plain.sealPlain()).toBe(0);
    const out = join(tempFolder(), "duz.txt");
    await plain.copyTo(put.storedName, out);
    expect(readFileSync(out, "utf8")).toBe(SECRET);

    const files = store(directory);
    // Read before it is converted, and taken as not whole by a new write of the same content.
    expect((await files.read(put.storedName)).toString()).toBe(SECRET);
    expect(await files.hashOf(put.storedName)).toBe(put.hash);
    expect(await files.sealPlain()).toBe(2);
    expect(plainFiles(directory, text(SECRET))).toEqual([]);
    expect((await files.read(thumbnail)).toString()).toBe(SECRET);
    expect(await files.sealPlain()).toBe(0);
    expect(readdirSync(directory).sort()).toEqual(
      [put.storedName, thumbnail].sort()
    );
  });

  test("should mirror and move encrypted files, and replace an earlier key's copies", async () => {
    const files = store();
    const put = await files.putBytes(text(SECRET), "txt");
    const second = await files.putBytes(text("ikinci"), "txt");
    const thumbnail = await files.writeThumbnail(put.hash, text(SECRET));
    const names = [put.storedName, second.storedName, thumbnail];
    const to = join(tempFolder(), "ayna");
    expect(await files.mirrorTo(to, names)).toMatchObject({
      copied: 3,
      damaged: [],
    });
    expect(await files.mirrorTo(to, names)).toMatchObject({ skipped: 3 });
    // Sealed again (a restore on this computer): the same size, other bytes.
    const size = statSync(files.pathOf(put.storedName)).size;
    await files.remove(put.storedName);
    await files.putBytes(text(SECRET), "txt");
    expect(statSync(files.pathOf(put.storedName)).size).toBe(size);
    expect(await files.mirrorTo(to, names)).toMatchObject({
      copied: 1,
      skipped: 2,
    });
    expect(readFileSync(join(to, put.storedName))).toEqual(
      readFileSync(files.pathOf(put.storedName))
    );
    // Of another key, or damaged: not carried as if it were whole.
    const other = createDataKey().dataKey;
    expect(
      await copyStoredFiles({
        from: files.directory,
        to: join(tempFolder(), "b"),
        names: [put.storedName],
        dataKey: async () => other,
      })
    ).toMatchObject({ copied: 0, damaged: [put.storedName] });
    // A file still plain is checked by its content too.
    writeFileSync(files.pathOf(second.storedName), text("ikinci"));
    const moved = join(tempFolder(), "yeni");
    expect(
      await relocateFilesFolder({
        from: files.directory,
        to: moved,
        removeSource: true,
        dataKey: key,
      })
    ).toMatchObject({ copied: 3, removed: 3, damaged: [] });
    expect((await store(moved).read(put.storedName)).toString()).toBe(SECRET);
  });
});

describe("the service over an encrypted store", () => {
  test("should attach, show, open, export and check with nothing plain in the folder", async () => {
    const { root, service, files, codec, write } = serviceSetup({
      dataKey: key,
    });
    const thumbnail = vi.spyOn(codec, "thumbnail");
    const photo = jpeg(3, 900);
    codec.register(photo, { width: 800, height: 600 });
    const paper = pdf(4, 900);
    const outcomes = await service.attachFiles({
      entity: patient,
      paths: [write("foto.jpg", photo), write("rapor.pdf", paper)],
    });
    const [image, report] = outcomes.map((outcome) => {
      if (outcome.status !== "added") throw new Error(outcome.status);
      return outcome.document;
    });
    if (image === undefined || report === undefined) throw new Error("none");
    for (const bytes of [photo, paper])
      expect(plainFiles(files.directory, bytes)).toEqual([]);
    // The OS thumbnailer keeps a cache of its own: it never sees an encrypted store's files.
    expect(thumbnail).not.toHaveBeenCalled();
    expect(image.current?.thumbnail).toBe(
      thumbnailFileName(currentOf(image).hash)
    );
    expect(report.current?.thumbnail).toBeNull();
    const shown = await service.preview({ documentId: image.id });
    expect(shown.image).toBe(
      `data:image/jpeg;base64,${Buffer.from(photo).toString("base64")}`
    );
    expect(shown.thumbnail).toMatch(/^data:image\/jpeg/);
    expect(await service.printables({ entity: patient })).toHaveLength(2);
    expect(await service.verify()).toMatchObject({ missing: [], damaged: [] });

    const copy = await service.openCopy({ documentId: report.id });
    expect(readFileSync(copy)).toEqual(Buffer.from(paper));
    expect(await service.clearOpenCopies()).toBe(1);
    expect(plainFiles(join(root, "open"), paper)).toEqual([]);

    const saved = join(root, "kaydedilen.pdf");
    await service.saveCopy({ documentId: report.id, path: saved });
    expect(readFileSync(saved)).toEqual(Buffer.from(paper));
    const [exported] = await service.exportTo({
      directory: join(root, "disari"),
      documentIds: [report.id],
    });
    expect(readFileSync(exported as string)).toEqual(Buffer.from(paper));
    await expect(service.archiveEntries()).rejects.toThrow(/archiveData/);
    const archived = await service.archiveData({ prefix: "e/" });
    expect(
      archived.map(({ name, data }) => [name.split("/").at(-1), data.length])
    ).toEqual([
      ["foto.jpg", photo.length],
      ["rapor.pdf", paper.length],
    ]);
    expect(
      await service.mirrorFiles({ directory: join(root, "ayna") })
    ).toMatchObject({ damaged: [], missing: [] });
  });

  test("should leave an image nobody can draw without a thumbnail", async () => {
    const { service, codec } = serviceSetup({ dataKey: key });
    vi.spyOn(codec, "toJpeg").mockReturnValue(null);
    const [outcome] = await service.attachBytes({
      entity: patient,
      files: [{ name: "a.jpg", bytes: jpeg(5) }],
    });
    expect(outcome).toMatchObject({
      document: { current: { thumbnail: null } },
    });
  });
});
