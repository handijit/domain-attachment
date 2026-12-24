import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test, vi } from "vitest";

import {
  createAttachmentClient,
  createAttachmentDispatcher,
  ATTACHMENT_METHODS,
} from "../../lib/index";
import type {
  AttachmentDocument,
  AttachmentPageService,
} from "../../lib/index";
import { createAttachmentPageService } from "../../lib/electron";
import type { DialogModule } from "../../lib/electron";
import { createScanInbox } from "../../lib/node";
import { currentOf } from "../support/documents";
import { jpeg, pdf } from "../support/files";
import { uid } from "../support/ids";
import { serviceSetup } from "../support/service";

const entity = { type: "product.product", id: uid(7) };

const setup = ({ withScans = true }: { withScans?: boolean } = {}) => {
  const base = serviceSetup();
  const picked: string[][] = [];
  const dialog = {
    showOpenDialog: vi.fn<DialogModule<string>["showOpenDialog"]>(async () => {
      const filePaths = picked.shift() ?? [];
      return { canceled: filePaths.length === 0, filePaths };
    }),
    showSaveDialog: vi.fn(async () => ({
      canceled: false,
      filePath: join(base.root, "kopya.pdf"),
    })),
  } satisfies DialogModule<string>;
  const shell = {
    openPath: vi.fn<(path: string) => Promise<string>>(async () => ""),
  };
  const scanFolder = join(base.root, "taramalar");
  mkdirSync(scanFolder);
  const onChange = vi.fn();
  const page = createAttachmentPageService({
    service: base.service,
    dialog,
    shell,
    window: () => "pencere",
    onChange,
    ...(withScans
      ? { scans: createScanInbox({ directory: scanFolder, minAgeMs: 0 }) }
      : {}),
  });
  // The page's client and main's dispatcher, joined through a structured clone as IPC copies.
  const dispatch = createAttachmentDispatcher(page);
  const api = createAttachmentClient(
    async (method, args) =>
      structuredClone(await dispatch(method, structuredClone(args))),
    { scans: withScans }
  );
  return {
    ...base,
    page,
    dispatch,
    api,
    dialog,
    shell,
    picked,
    scanFolder,
    onChange,
  };
};

const documentOf = (outcome: unknown): AttachmentDocument =>
  (outcome as { document: AttachmentDocument }).document;

describe("createAttachmentPageService", () => {
  test("should answer every method the bridge carries", () => {
    const { page } = setup();
    expect(Object.keys(page).sort()).toEqual([...ATTACHMENT_METHODS].sort());
  });

  test("should attach what the dialog picks and tell the program", async () => {
    const { api, write, picked, dialog, onChange } = setup();
    picked.push([write("fatura.pdf", pdf(1))]);
    const [outcome] = await api.pick({
      entity,
      purpose: "scan",
      category: "fatura",
      tag: "intake",
      angle: "ön",
    });
    expect(outcome).toMatchObject({
      status: "added",
      document: {
        category: "fatura",
        tag: "intake",
        angle: "ön",
        current: { source: "scan" },
      },
    });
    expect(dialog.showOpenDialog.mock.calls[0]?.[0]).toBe("pencere");
    expect(onChange).toHaveBeenCalledWith("pick");
    expect(await api.pick({ entity })).toEqual([]);
    picked.push([write("foto.jpg", jpeg(3))]);
    expect((await api.pick({ entity, purpose: "photo" }))[0]).toMatchObject({
      document: { current: { source: "file" } },
    });
    const listed = await api.list(entity);
    expect(listed).toHaveLength(2);
    expect(await api.versions(listed[0]?.id as string)).toHaveLength(1);
  });

  test("should attach bytes from the page and add versions at the version read", async () => {
    const { api, write, picked } = setup();
    const [first] = await api.attachBytes({
      entity,
      files: [{ name: "a.jpg", bytes: jpeg(1) }],
      source: "paste",
    });
    const document = documentOf(first);
    expect(document.current?.source).toBe("paste");
    const second = documentOf(
      await api.addVersionBytes({
        documentId: document.id,
        version: document.version,
        file: { name: "b.jpg", bytes: jpeg(2) },
      })
    );
    expect(second.versionCount).toBe(2);
    picked.push([write("c.pdf", pdf(3))]);
    const third = documentOf(
      await api.pickVersion({
        documentId: document.id,
        version: second.version,
        purpose: "scan",
      })
    );
    expect(third).toMatchObject({
      versionCount: 3,
      current: { source: "scan" },
    });
    picked.push([write("d.pdf", pdf(4))]);
    const fourth = documentOf(
      await api.pickVersion({ documentId: document.id, version: third.version })
    );
    expect(fourth.versionCount).toBe(4);
    expect(
      await api.pickVersion({
        documentId: document.id,
        version: fourth.version,
      })
    ).toBeNull();
    picked.push([write("e.png", jpeg(5))]);
    expect(
      await api.pickVersion({
        documentId: document.id,
        version: fourth.version,
        purpose: "photo",
      })
    ).toMatchObject({
      document: { current: { source: "file" } },
    });
    const thumbnails = await api.thumbnails([currentOf(document).hash]);
    expect(Object.keys(thumbnails)).toEqual([currentOf(document).hash]);
    expect((await api.preview({ documentId: document.id, no: 1 })).no).toBe(1);
  });

  test("should edit, lock, choose versions, remove and restore", async () => {
    const { api } = setup();
    const [outcome] = await api.attachBytes({
      entity,
      files: [{ name: "a.pdf", bytes: pdf(1) }],
    });
    const { id } = documentOf(outcome);
    await api.addVersionBytes({
      documentId: id,
      version: 1,
      file: { name: "b.pdf", bytes: pdf(2) },
    });
    const edited = await api.update({
      documentId: id,
      version: 2,
      patch: { title: "Ruhsat", expiresOn: "2027-01-01" },
    });
    expect(edited).toMatchObject({ title: "Ruhsat", version: 3 });
    await expect(
      api.update({ documentId: id, version: 2, patch: { note: "eski" } })
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    const back = await api.setCurrentVersion({
      documentId: id,
      version: 3,
      no: 1,
    });
    expect(back.current?.no).toBe(1);
    // Taking a version out is the document's change: its version goes up.
    const taken = await api.deleteVersion({
      documentId: id,
      version: back.version,
      no: 2,
    });
    expect(taken).toMatchObject({ versionCount: 1, version: back.version + 1 });
    const locked = await api.setLocked({
      documentId: id,
      version: taken.version,
      locked: true,
    });
    expect(locked.locked).toBe(true);
    await expect(
      api.remove({ documentId: id, version: locked.version })
    ).rejects.toMatchObject({
      code: "WRONG_STATUS",
      details: { reason: "locked" },
      message: expect.stringContaining("kilidini açın"),
    });
    const open = await api.setLocked({
      documentId: id,
      version: locked.version,
      locked: false,
    });
    const removed = await api.remove({ documentId: id, version: open.version });
    expect(removed.deletedAt).not.toBeNull();
    expect(
      (await api.restore({ documentId: id, version: removed.version }))
        .deletedAt
    ).toBeNull();
  });

  test("should open a read-only copy and save a copy where the user says", async () => {
    const { api, shell, root, dialog } = setup();
    const [outcome] = await api.attachBytes({
      entity,
      files: [{ name: "Kira.pdf", bytes: pdf(1) }],
    });
    const { id } = documentOf(outcome);
    await api.open({ documentId: id });
    expect(shell.openPath.mock.calls[0]?.[0]).toMatch(/Kira\.pdf$/);
    expect(await api.saveAs({ documentId: id })).toBe(true);
    expect(dialog.showSaveDialog).toHaveBeenCalledWith("pencere", {
      title: "Belgenin kopyasını kaydedin",
      defaultPath: "Kira.pdf",
    });
    expect(readFileSync(join(root, "kopya.pdf"))).toEqual(Buffer.from(pdf(1)));
    shell.openPath.mockResolvedValueOnce("No application");
    await expect(api.open({ documentId: id })).rejects.toMatchObject({
      code: "NOT_FOUND",
      details: { reason: "openFailed" },
    });
    dialog.showSaveDialog.mockResolvedValueOnce({
      canceled: true,
      filePath: "",
    });
    expect(await api.saveAs({ documentId: id, no: 1 })).toBe(false);
  });

  test("should attach scans and set them aside, never deleting one", async () => {
    const { api, scanFolder } = setup();
    for (const name of ["a.pdf", "b.exe.pdf", "c.pdf"]) {
      writeFileSync(
        join(scanFolder, name),
        name === "c.pdf" ? new Uint8Array() : pdf(name.length)
      );
      const old = new Date(Date.now() - 10_000);
      utimesSync(join(scanFolder, name), old, old);
    }
    const listed = await api.scans?.list();
    expect(listed?.map((scan) => scan.id).sort()).toEqual([
      "a.pdf",
      "b.exe.pdf",
    ]);
    expect(listed?.[0]?.modifiedAt).toMatch(/Z$/);
    writeFileSync(join(scanFolder, "d.pdf"), new Uint8Array());
    const outcomes = await api.scans?.attach({
      entity,
      ids: ["a.pdf", "d.pdf"],
      category: "tarama",
    });
    expect(outcomes?.map((outcome) => outcome.status)).toEqual([
      "added",
      "rejected",
    ]);
    await api.scans?.dismiss("b.exe.pdf");
    expect((await api.scans?.list())?.map((scan) => scan.id)).toEqual([]);
  });

  test("should answer INVALID_INPUT for anything malformed", async () => {
    const { dispatch } = setup();
    const ref = { documentId: uid(1), version: 1 };
    const invalid: [keyof AttachmentPageService, unknown][] = [
      ["list", { type: "X", id: 1 }],
      ["versions", "1"],
      ["thumbnails", ["x"]],
      ["thumbnails", "x"],
      ["thumbnails", Array.from({ length: 201 }, () => "a".repeat(64))],
      ["preview", null],
      ["preview", { documentId: uid(1), no: 0 }],
      ["pick", []],
      ["pick", { entity, purpose: "web" }],
      ["attachBytes", { entity, files: "x" }],
      [
        "attachBytes",
        { entity, files: Array.from({ length: 51 }, () => ({})) },
      ],
      ["attachBytes", { entity, files: [{ name: "a", bytes: [1] }] }],
      [
        "attachBytes",
        {
          entity,
          files: [{ name: "a", bytes: new Uint8Array(1) }],
          source: "scan",
        },
      ],
      ["attachBytes", { entity, files: [], source: 5 }],
      ["attachBytes", { entity, files: [], category: "x".repeat(61) }],
      ["pickVersion", { documentId: "1", version: 1 }],
      ["pickVersion", null],
      ["addVersionBytes", { ...ref, file: null }],
      ["addVersionBytes", { documentId: uid(1), file: null }],
      ["update", { ...ref, patch: { title: "" } }],
      ["setLocked", { ...ref, locked: "true" }],
      ["setCurrentVersion", ref],
      ["deleteVersion", ref],
      ["remove", null],
      ["restore", { documentId: uid(1), version: 0 }],
      ["open", {}],
      ["saveAs", { documentId: 1.5 }],
      ["attachScans", { entity, ids: [1] }],
      ["attachScans", { entity, ids: "a" }],
      ["attachScans", { entity, ids: ["../x.pdf"] }],
      ["dismissScan", 5],
    ];
    for (const [method, input] of invalid) {
      expect(await dispatch(method, [input]), method).toMatchObject({
        ok: false,
        error: { code: "INVALID_INPUT" },
      });
    }
  });

  test("should answer a refusal with its code, and rethrow what is not the module's", async () => {
    const { dispatch, service } = setup();
    expect(await dispatch("preview", [{ documentId: uid(99) }])).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    vi.spyOn(service, "list").mockRejectedValueOnce(new Error("disk"));
    await expect(dispatch("list", [entity])).rejects.toThrow("disk");
  });

  test("should refuse the scan calls without an inbox", async () => {
    const { api, dispatch } = setup({ withScans: false });
    expect(api.scans).toBeUndefined();
    for (const method of ["listScans", "attachScans", "dismissScan"])
      expect(await dispatch(method, [{ entity, ids: [] }])).toMatchObject({
        ok: false,
        error: {
          name: "AttachmentError",
          code: "NOT_FOUND",
          details: { reason: "noScanInbox" },
          message: expect.stringContaining("Tarayıcı klasörü"),
        },
      });
  });

  test("should run without a change listener, in the program's words", async () => {
    const base = serviceSetup();
    const page = createAttachmentPageService({
      service: base.service,
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true }),
      },
      shell: { openPath: async () => "" },
      window: () => null,
      texts: { errors: { noScanInbox: "Tarayıcı yok." } },
    });
    await expect(
      page.remove({ documentId: uid(99), version: 1 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(page.listScans()).rejects.toMatchObject({
      message: "Tarayıcı yok.",
    });
    expect(await page.attachBytes({ entity, files: [] })).toEqual([]);
  });

  test("should write down a document without its file for the page", async () => {
    const { api, onChange } = setup();
    const document = await api.create({
      entity,
      title: "Ruhsat",
      expiresOn: "2027-02-01",
    });
    expect(document).toMatchObject({ title: "Ruhsat", current: null });
    expect(onChange).toHaveBeenCalledWith("create");
    await expect(api.create({ entity, title: " " })).rejects.toThrow();
    await expect(api.open({ documentId: document.id })).rejects.toThrow();
  });
});
