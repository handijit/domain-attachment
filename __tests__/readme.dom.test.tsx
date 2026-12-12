import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { DataError } from "@handijitcom/data";
import type { DataRequest } from "@handijitcom/data";
import { ipcInvoke, serveServiceOverIpc } from "@handijitcom/data/electron";
import { createDataHost } from "@handijitcom/data/node";
import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import {
  createAttachmentClient,
  createAttachmentDispatcher,
  createRecordsOverData,
  attachmentOps,
  isAttachmentFileName,
} from "../lib/index";
import { createAttachmentPageService } from "../lib/electron";
import {
  createAttachmentService,
  createFileStore,
  createScanInbox,
} from "../lib/node";
import { AttachmentPanel } from "../lib/react";
import {
  createAttachmentStore,
  attachmentFileNames,
  migrateAttachmentSchema,
} from "../lib/sqlite";
import { createFakeImageCodec } from "../lib/testing";
import { pdf } from "./support/files";
import { tempFolder } from "./support/folders";
import { uid } from "./support/ids";

// The README's quick start as written there, with the program's placeholders (its own
// migrations and operations, Electron's modules, the bridge) stood in for by the test.

describe("README", () => {
  test("quick start: the data process, main and the page attach a document end to end", async () => {
    const root = tempFolder();
    const dataDirectory = join(root, "veri");
    const programOps = () => ({});
    const session = { userId: "0193a3c4-7e21-7a3b-9c4d-0000000000aa" };
    const workOrder = { id: uid(31) };

    // --- the data process ---
    const host = createDataHost({
      databaseFile: "program.db",
      migrations: [
        // …the program's own migrations; the first makes data's tables…
        {
          version: 1,
          name: "data",
          up: (db) => {
            migrateDataTables(db);
          },
        },
        {
          version: 2,
          name: "attachment",
          up: (db) => {
            migrateAttachmentSchema(db);
          },
        },
      ],
      createEngine: ({ db, now, actor }) => ({
        ops: {
          ...programOps(),
          ...attachmentOps(
            createAttachmentStore(
              createDataContext(db.raw, {
                transaction: db.transaction,
                now,
                actor: () => actor() as string | null,
              })
            )
          ),
        },
      }),
      attachments: (db) => attachmentFileNames(db.raw),
      isSafeAttachment: isAttachmentFileName,
      summarize: () => ({}),
      emptySummary: {},
    });
    let id = 0;
    const data = {
      request: async (request: DataRequest): Promise<unknown> => {
        id += 1;
        const reply = host.answer(id, request);
        if (!reply.ok)
          throw new DataError(reply.error.message, reply.error.code);
        return reply.result;
      },
    };
    await data.request({
      type: "init",
      dataDirectory,
      backupDirectory: join(root, "yedek"),
    });

    // --- main ---
    const picked = [join(root, "Servis formu.pdf")];
    writeFileSync(picked[0] as string, pdf(1));
    const dialog = {
      showOpenDialog: vi.fn(async () => ({
        canceled: false,
        filePaths: picked,
      })),
      showSaveDialog: async () => ({ canceled: true }),
    };
    const shell = { openPath: async () => "" };
    const handlers = new Map<
      string,
      (event: unknown, ...args: unknown[]) => Promise<unknown>
    >();
    const ipcMain = {
      handle: (
        channel: string,
        listener: (event: unknown, ...args: unknown[]) => Promise<unknown>
      ) => handlers.set(channel, listener),
      removeHandler: (channel: string) => handlers.delete(channel),
    };
    const filesDirectory = join(dataDirectory, "files");
    const attachment = createAttachmentService({
      records: createRecordsOverData({
        request: (request) => data.request(request),
        actorId: () => session.userId,
      }),
      files: createFileStore({ directory: filesDirectory }),
      codec: createFakeImageCodec(),
      openDirectory: join(root, "acilan-belgeler"),
      timeZone: "Europe/Istanbul",
    });
    await attachment.clearOpenCopies();
    const scanFolder = join(root, "taramalar");
    mkdirSync(scanFolder);
    const page = createAttachmentPageService({
      service: attachment,
      dialog,
      shell,
      window: () => null,
      scans: createScanInbox({ directory: scanFolder }),
    });
    serveServiceOverIpc({
      ipcMain,
      channel: "attachment",
      dispatch: createAttachmentDispatcher(page, { readOnly: () => false }),
      allow: () => true,
    });

    // --- the preload's invoke and the page ---
    const ipcRenderer = {
      invoke: (channel: string, ...args: unknown[]) =>
        (
          handlers.get(channel) as (
            event: unknown,
            ...args: unknown[]
          ) => Promise<unknown>
        )({}, ...args),
    };
    const client = createAttachmentClient(
      ipcInvoke(ipcRenderer, "attachment"),
      {
        scans: true,
      }
    );
    render(
      <AttachmentPanel
        api={client}
        entity={{ type: "workorder.work_order", id: workOrder.id }}
        categories={[
          { value: "servis-formu", label: "Servis formu" },
          { value: "fotograf", label: "Fotoğraf" },
        ]}
      />
    );
    await screen.findByText("Henüz belge eklenmedi");
    fireEvent.click(screen.getByRole("button", { name: "Dosya ekle" }));
    expect(await screen.findByText("1 belge eklendi.")).toBeTruthy();
    const [stored] = await attachment.list({
      type: "workorder.work_order",
      id: workOrder.id,
    });
    const card = await screen.findByTestId(
      `attachment-card-${String(stored?.id)}`
    );
    expect(within(card).getByText("Servis formu")).toBeTruthy();
    expect(stored?.createdBy).toBe(session.userId);
    expect(await attachment.archiveEntries()).toEqual([
      {
        name: `ekler/workorder.work_order/${workOrder.id}/Servis formu.pdf`,
        path: join(filesDirectory, stored?.current.storedName as string),
      },
    ]);
  });
});
