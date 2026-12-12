import { writeFileSync } from "node:fs";
import type * as FsPromisesModule from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, test } from "vitest";
import { vi } from "vitest";

import { createFileStore } from "../../lib/node";
import { jpeg, pdf } from "../support/files";
import { tempFolder } from "../support/folders";
import { serviceSetup } from "../support/service";

// The disk failing at one call: a file deleted between the folder's listing and the look at
// it, a folder that cannot be read, a photo that cannot be read whole after its first look.
const failures = vi.hoisted(() => ({
  stat: null as NodeJS.ErrnoException | null,
  readdir: null as NodeJS.ErrnoException | null,
  readFile: null as NodeJS.ErrnoException | null,
}));

type FsPromises = typeof FsPromisesModule;

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<FsPromises>();
  const failing =
    <Name extends "stat" | "readdir" | "readFile">(name: Name) =>
    async (...args: unknown[]): Promise<unknown> => {
      const error = failures[name];
      failures[name] = null;
      if (error !== null) throw error;
      return (actual[name] as (...given: unknown[]) => Promise<unknown>)(
        ...args
      );
    };
  return {
    ...actual,
    stat: failing("stat"),
    readdir: failing("readdir"),
    readFile: failing("readFile"),
  };
});

const errno = (code: string): NodeJS.ErrnoException =>
  Object.assign(new Error(code), { code });

describe("the disk failing midway", () => {
  test("should pass over a file gone between the listing and the look, and report a broken disk", async () => {
    const directory = join(tempFolder(), "files");
    const files = createFileStore({ directory });
    await files.putBytes(pdf(1), "pdf");
    failures.stat = errno("ENOENT");
    expect(await files.list()).toEqual([]);
    failures.stat = errno("EIO");
    await expect(files.list()).rejects.toThrow("EIO");
    failures.stat = errno("EIO");
    await expect(files.has(`${"a".repeat(64)}.pdf`)).rejects.toThrow("EIO");
    failures.readdir = errno("EACCES");
    await expect(files.list()).rejects.toThrow("EACCES");
    // A partial file gone, or unreadable, between the listing and the look.
    const partial = `.attachment-${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}.part`;
    writeFileSync(join(directory, partial), "x");
    failures.stat = errno("ENOENT");
    expect(await files.removePartials(Date.now() + 1000)).toBe(0);
    failures.stat = errno("EIO");
    await expect(files.removePartials(Date.now() + 1000)).rejects.toThrow(
      "EIO"
    );
  });

  test("should refuse a photo it cannot read whole as unreadable", async () => {
    const { service, write } = serviceSetup();
    const path = write("a.jpg", jpeg(1));
    failures.readFile = errno("EBUSY");
    const [outcome] = await service.attachFiles({
      entity: {
        type: "workorder.work_order",
        id: "0193a3c4-7e21-7a3b-9c4d-000000000001",
      },
      paths: [path],
    });
    expect(outcome).toMatchObject({ status: "rejected", reason: "unreadable" });
  });
});
