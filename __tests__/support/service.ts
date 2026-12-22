import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { DataKey } from "@handijitcom/data";

import type { AttachmentServiceOptions } from "../../lib/node";
import { createAttachmentService, createFileStore } from "../../lib/node";
import { createAttachmentStore } from "../../lib/sqlite";
import { createFakeImageCodec } from "../../lib/testing";
import { tempFolder } from "./folders";
import { openTestDatabase } from "./sqlite";

/**
 * The service over a fresh file and a files folder in a temporary folder, with the fake image
 * codec. The clock starts at the real time (the files' times on disk are real) and moves only
 * with `advance`; the records' clock is the same one.
 */
const serviceSetup = (
  options: Partial<
    Omit<AttachmentServiceOptions, "records" | "files" | "codec">
  > & { codec?: false; dataKey?: () => Promise<DataKey> } = {}
) => {
  const { codec: withCodec, dataKey, ...rest } = options;
  const root = tempFolder();
  let clock = Date.now();
  let tick = 0;
  const { db, context } = openTestDatabase({
    // The file's instants move on by a millisecond per read, from the shared clock.
    now: () => clock + (tick += 1),
  });
  const records = createAttachmentStore(context);
  const files = createFileStore({
    directory: join(root, "files"),
    ...(dataKey === undefined ? {} : { dataKey }),
  });
  const codec = createFakeImageCodec();
  const service = createAttachmentService({
    records,
    files,
    ...(withCodec === false ? {} : { codec }),
    openDirectory: join(root, "open"),
    now: () => clock,
    ...rest,
  });
  const inbox = join(root, "in");
  mkdirSync(inbox, { recursive: true });
  /** Writes a file to pick into the test's folder; answers its path. */
  const write = (name: string, bytes: Uint8Array): string => {
    const path = join(inbox, name);
    writeFileSync(path, bytes);
    return path;
  };
  /** Moves the clock on by `ms`. */
  const advance = (ms: number): void => {
    clock += ms;
  };
  return { root, db, context, records, files, codec, service, write, advance };
};

export { serviceSetup };
