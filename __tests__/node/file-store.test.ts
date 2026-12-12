import { mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test, vi } from "vitest";

import { createFileStore, createScanInbox } from "../../lib/node";
import { jpeg, pdf, text } from "../support/files";
import { tempFolder } from "../support/folders";

const HASH = "c".repeat(64);

describe("createFileStore", () => {
  test("should store once by content, replace a damaged copy and refuse other names", async () => {
    const directory = join(tempFolder(), "files");
    const files = createFileStore({ directory });
    expect(() => createFileStore({ directory: "" })).toThrow(/files folder/);
    expect(() => files.pathOf("../x.pdf")).toThrow(/not a stored name/);
    expect(await files.list()).toEqual([]);
    expect(await files.removePartials(Date.now())).toBe(0);
    const first = await files.putBytes(pdf(1), "pdf");
    expect(first.created).toBe(true);
    expect(await files.putBytes(pdf(1), "pdf")).toMatchObject({
      created: false,
    });
    // A copy of another size (cut off) is replaced by a whole one.
    writeFileSync(files.pathOf(first.storedName), "kesik");
    expect(await files.putBytes(pdf(1), "pdf")).toMatchObject({
      created: true,
    });
    expect(await files.read(first.storedName)).toEqual(Buffer.from(pdf(1)));
    // From disk, streamed: the same content is found, a larger one refused.
    const source = join(directory, "..", "a.pdf");
    writeFileSync(source, pdf(1));
    expect(
      await files.putFile(source, "pdf", { maxBytes: 1000 })
    ).toMatchObject({
      hash: first.hash,
      created: false,
    });
    writeFileSync(source, pdf(2, 5000));
    expect(await files.putFile(source, "pdf", { maxBytes: 1000 })).toBeNull();
    await expect(
      files.putFile(join(directory, "yok.pdf"), "pdf", { maxBytes: 1000 })
    ).rejects.toThrow();
    expect(
      readdirSync(directory).filter((name) => name.endsWith(".part"))
    ).toEqual([]);
    // A thumbnail, the listing, a hash check, a removal.
    expect(await files.writeThumbnail(first.hash, jpeg(1))).toBe(
      `${first.hash}-thumb.jpg`
    );
    writeFileSync(join(directory, "baska.txt"), "x");
    expect((await files.list()).map((entry) => entry.name)).toEqual([
      `${first.hash}-thumb.jpg`,
      first.storedName,
    ]);
    expect(await files.hashOf(first.storedName)).toBe(first.hash);
    expect(await files.hashOf(`${HASH}.pdf`)).toBeNull();
    expect(await files.remove(first.storedName)).toBe(true);
    expect(await files.remove(first.storedName)).toBe(false);
    expect(await files.has(first.storedName)).toBe(false);
  });

  test("should clean up after a failed write and remove old partial files only", async () => {
    const directory = join(tempFolder(), "files");
    const files = createFileStore({ directory });
    await expect(files.putBytes(pdf(1), "nope")).rejects.toThrow(
      /storedFileName/
    );
    await expect(files.writeThumbnail("x", jpeg(1))).rejects.toThrow(
      /thumbnailFileName/
    );
    mkdirSync(directory, { recursive: true });
    // A stored name that is a folder cannot be written over.
    const blocked = await files.putBytes(text("a"), "txt");
    await files.remove(blocked.storedName);
    mkdirSync(files.pathOf(blocked.storedName));
    await expect(files.putBytes(text("a"), "txt")).rejects.toThrow();
    await expect(files.writeThumbnail(blocked.hash, jpeg(1))).resolves.toBe(
      `${blocked.hash}-thumb.jpg`
    );
    mkdirSync(files.pathOf(`${HASH}-thumb.jpg`));
    await expect(files.writeThumbnail(HASH, jpeg(1))).rejects.toThrow();
    expect(
      readdirSync(directory).filter((name) => name.endsWith(".part"))
    ).toEqual([]);
    // A hash of a folder is no missing file: the error comes through.
    await expect(files.hashOf(blocked.storedName)).rejects.toThrow();
    const old = join(
      directory,
      `.attachment-${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}.part`
    );
    const fresh = join(
      directory,
      `.attachment-${"1".repeat(8)}-0000-0000-0000-${"0".repeat(12)}.part`
    );
    writeFileSync(old, "x");
    writeFileSync(fresh, "x");
    utimesSync(old, new Date(2020, 0, 1), new Date(2020, 0, 1));
    expect(await files.removePartials(Date.parse("2024-01-01"))).toBe(1);
    expect(readdirSync(directory)).toContain(fresh.slice(directory.length + 1));
  });
});

describe("createScanInbox", () => {
  test("should list scans of the kinds asked for and tell about new ones", async () => {
    const directory = tempFolder();
    expect(() => createScanInbox({ directory: "" })).toThrow(/scan folder/);
    const later = () => Date.now() + 60_000;
    const inbox = createScanInbox({
      directory,
      minAgeMs: 0,
      intervalMs: 5,
      now: later,
    });
    writeFileSync(join(directory, "tarama.pdf"), pdf(1));
    writeFileSync(join(directory, "foto.jpg"), jpeg(1));
    writeFileSync(join(directory, "not.txt"), "x");
    expect(
      (await inbox.list()).map((scan) => [scan.id, scan.kind]).sort()
    ).toEqual([
      ["foto.jpg", "image"],
      ["tarama.pdf", "pdf"],
    ]);
    expect(inbox.pathOf("foto.jpg")).toBe(join(directory, "foto.jpg"));
    const onScans = vi.fn();
    inbox.start(onScans);
    await inbox.check();
    inbox.stop();
    expect(onScans).toHaveBeenCalled();
    await inbox.done("foto.jpg", { remove: true });
    expect((await inbox.list()).map((scan) => scan.id)).toEqual(["tarama.pdf"]);
    const pdfOnly = createScanInbox({
      directory,
      kinds: ["pdf"],
      minAgeMs: 0,
      now: later,
    });
    expect((await pdfOnly.list()).map((scan) => scan.id)).toEqual([
      "tarama.pdf",
    ]);
  });
});
