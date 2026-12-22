import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { createDataKey, isSealed } from "@handijitcom/data/node";
import { describe, expect, test, vi } from "vitest";

import { createAttachmentExtension } from "../../lib/electron";
import type { AttachmentExtensionContext } from "../../lib/electron";
import { attachmentOps } from "../../lib/index";
import type { AttachmentDocument, DataOpRequester } from "../../lib/index";
import { pdf, text } from "../support/files";
import { dataPortOf } from "../support/data-port";
import { entity } from "../support/ids";
import { serviceSetup } from "../support/service";

const CHANNEL = "shop:attachments";
const record = entity(1);
/** The data process over a file's records. */
const dataPort = (records: ReturnType<typeof serviceSetup>["records"]) => ({
  request: dataPortOf(attachmentOps(records)),
});
type Answer = { ok: boolean; value?: unknown; code?: string };

/** A program's main side over a file and folders of its own. */
const setup = ({
  isReadOnly = false,
  ...more
}: {
  isReadOnly?: boolean;
  dataKey?: AttachmentExtensionContext["dataKey"];
} = {}) => {
  const base = serviceSetup({ codec: false });
  const port = dataPort(base.records);
  const attachments = join(base.root, "files");
  const picked: string[] = [];
  const openPath = vi.fn<(path: string) => Promise<string>>(async () => "");
  let isDown = false;
  const extension = createAttachmentExtension({
    channel: CHANNEL,
    electron: {
      app: { getPath: () => join(base.root, "user") },
      nativeImage: {
        createFromBuffer: () => ({ isEmpty: () => true }),
        createFromPath: () => ({ isEmpty: () => true }),
        createThumbnailFromPath: async () => ({ isEmpty: () => true }),
      },
      shell: { openPath },
    },
    limits: { maxFileBytes: 1000 },
    texts: { errors: { openFailed: "Açılamadı." } },
  });
  const start = () =>
    extension.handlers({
      data: {
        request: async (message: Parameters<DataOpRequester>[0]) => {
          if (isDown) throw new Error("the data did not open");
          return port.request(message);
        },
      },
      window: () => "pencere",
      dialog: {
        showOpenDialog: async () => ({
          canceled: false,
          filePaths: picked.splice(0),
        }),
      },
      folders: { attachments },
      guard: { check: () => (isReadOnly ? { ok: false } : null) },
      ...more,
    });
  const attach = async (
    call: (method: string, ...args: unknown[]) => Promise<Answer>,
    path: string
  ) => {
    picked.push(path);
    return call("pick", { entity: record });
  };
  const run = () => {
    const handler = start()[CHANNEL];
    return (method: string, ...args: unknown[]) =>
      handler?.({ method, args }) as Promise<unknown> as Promise<Answer>;
  };
  return {
    ...base,
    attachments,
    extension,
    openPath,
    run,
    attach,
    down: (state: boolean) => (isDown = state),
  };
};

describe("createAttachmentExtension", () => {
  test("should attach, open a read-only copy and clear it at the quit", async () => {
    const host = setup();
    const call = host.run();
    expect(host.extension.contract.invoke[CHANNEL]).toBeDefined();
    expect(
      await host.attach(call, host.write("not.pdf", pdf(1)))
    ).toMatchObject({ ok: true, value: [{ status: "added" }] });
    const { value } = await call("list", record);
    const [document] = value as AttachmentDocument[];
    expect(await call("open", { documentId: document?.id })).toMatchObject({
      ok: true,
    });
    const copy = host.openPath.mock.calls[0]?.[0] as string;
    expect(copy.startsWith(join(host.root, "user", "acilan-belgeler"))).toBe(
      true
    );
    expect(existsSync(copy)).toBe(true);
    await host.extension.atQuit();
    expect(existsSync(copy)).toBe(false);
  });

  test("should open only a recorded document and say a failure in the program's words", async () => {
    const host = setup();
    const call = host.run();
    expect(await call("open", { documentId: "/etc/passwd" })).toMatchObject({
      ok: false,
    });
    expect(await call("open", { documentId: record.id })).toMatchObject({
      ok: false,
    });
    expect(host.openPath).not.toHaveBeenCalled();
    await host.attach(call, host.write("not.pdf", pdf(1)));
    const { value } = await call("list", record);
    host.openPath.mockResolvedValueOnce("no program");
    expect(
      JSON.stringify(
        await call("open", {
          documentId: (value as AttachmentDocument[])[0]?.id,
        })
      )
    ).toContain("Açılamadı.");
  });

  test("should refuse a program that runs and a file over the limit", async () => {
    const host = setup();
    const call = host.run();
    for (const path of [
      host.write("kur.exe", text("MZ")),
      host.write("fatura.pdf.exe", pdf(1)),
      host.write("uzun.txt", text("a".repeat(1001))),
    ])
      expect(await host.attach(call, path)).toMatchObject({
        value: [{ status: "rejected" }],
      });
  });

  test("should refuse a write while the license is read-only, and still list", async () => {
    const host = setup({ isReadOnly: true });
    const call = host.run();
    expect(
      await host.attach(call, host.write("not.pdf", pdf(1)))
    ).toMatchObject({ ok: false });
    expect(await call("list", record)).toMatchObject({ ok: true, value: [] });
  });

  test("should refuse a call that is not a method and its arguments", async () => {
    const host = setup();
    await expect(
      host.extension
        .handlers({
          data: dataPort(host.records),
          window: () => null,
          dialog: {},
          folders: { attachments: host.attachments },
          guard: { check: () => null },
        })
        [CHANNEL]?.("list")
    ).rejects.toThrow();
  });

  test("should seal the files of an encrypted program, those of before too", async () => {
    const { dataKey } = createDataKey();
    const host = setup({ dataKey: async () => dataKey });
    const put = await host.files.putBytes(text("Açık not"), "txt");
    // Recorded before the encryption, so the start's cleaning keeps it.
    await host.service.attachFiles({
      entity: record,
      paths: [host.write("not.txt", text("Açık not"))],
    });
    host.run();
    await host.extension.service();
    expect(isSealed(readFileSync(host.files.pathOf(put.storedName)))).toBe(
      true
    );
  });

  test("should try again once the data opened, and not hold the quit until then", async () => {
    const host = setup();
    await expect(host.extension.service()).rejects.toThrow("not started");
    host.down(true);
    const call = host.run();
    await expect(call("list", record)).rejects.toThrow("did not open");
    await expect(host.extension.atQuit()).resolves.toBeUndefined();
    host.down(false);
    expect(await call("list", record)).toMatchObject({ ok: true });
  });

  test("should clear at the start what a crash left opened", async () => {
    const host = setup();
    const call = host.run();
    await host.attach(call, host.write("not.pdf", pdf(1)));
    const { value } = await call("list", record);
    await call("open", { documentId: (value as AttachmentDocument[])[0]?.id });
    const copy = host.openPath.mock.calls[0]?.[0] as string;
    // The same company's folders, a new start.
    const again = createAttachmentExtension({
      channel: CHANNEL,
      electron: {
        app: { getPath: () => join(host.root, "user") },
        nativeImage: {},
        shell: { openPath: host.openPath },
      },
    });
    const answers = again.handlers({
      data: dataPort(host.records),
      window: () => null,
      dialog: {},
      folders: { attachments: host.attachments },
      guard: { check: () => null },
    });
    expect(
      await answers[CHANNEL]?.({ method: "list", args: [record] })
    ).toMatchObject({ ok: true, value: [{ id: expect.any(String) }] });
    expect(existsSync(copy)).toBe(false);
  });
});
