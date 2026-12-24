import {
  createServiceClient,
  createServiceDispatcher,
} from "@handijitcom/data";
import type {
  MethodName,
  ServiceDispatcher,
  ServiceInvoke,
} from "@handijitcom/data";

import type { AttachmentApi, AttachmentPageService } from "../../types/api";
import { reviveAttachmentError } from "../errors/attachment-error";

/** One method of the page service. */
type AttachmentMethod = MethodName<AttachmentPageService>;

/**
 * Every method of `AttachmentPageService`, for `@handijitcom/data`'s service bridge (one IPC channel
 * carries the method's name and arguments). Reads first, then writes; `ATTACHMENT_WRITE_METHODS`
 * names the writes, which a read-only (expired) program refuses.
 */
const ATTACHMENT_METHODS: readonly AttachmentMethod[] = [
  "list",
  "versions",
  "thumbnails",
  "preview",
  "open",
  "saveAs",
  "listScans",
  "pick",
  "attachBytes",
  "create",
  "pickVersion",
  "addVersionBytes",
  "update",
  "setLocked",
  "setCurrentVersion",
  "deleteVersion",
  "remove",
  "restore",
  "attachScans",
  "dismissScan",
];

/** The methods that write (everything from `pick` on). */
const ATTACHMENT_WRITE_METHODS: readonly AttachmentMethod[] =
  ATTACHMENT_METHODS.slice(ATTACHMENT_METHODS.indexOf("pick"));

/** The error revivers of the module's clients: a `AttachmentError` comes back as a `AttachmentError`. */
const ATTACHMENT_ERROR_REVIVERS = {
  AttachmentError: reviveAttachmentError,
} as const;

type AttachmentClientOptions = {
  /** Whether main set up a scan inbox (`createAttachmentPageService({ scans })`). Default false. */
  scans?: boolean;
};

/**
 * The page's `AttachmentApi` over the program's bridge (`ipcInvoke(ipcRenderer, "attachment")` from
 * `@handijitcom/data/electron` in the preload). A refusal comes back as a `AttachmentError` with its
 * code, a stale version as data's `DataError` (`VERSION_CONFLICT`), a write while the program is
 * read-only as `READ_ONLY`.
 */
const createAttachmentClient = (
  invoke: ServiceInvoke,
  { scans = false }: AttachmentClientOptions = {}
): AttachmentApi => {
  const { listScans, attachScans, dismissScan, ...client } =
    createServiceClient<AttachmentPageService, AttachmentMethod>({
      methods: ATTACHMENT_METHODS,
      invoke,
      errors: ATTACHMENT_ERROR_REVIVERS,
    });
  return scans
    ? {
        ...client,
        scans: { list: listScans, attach: attachScans, dismiss: dismissScan },
      }
    : client;
};

/**
 * Main's half: answers a `AttachmentApi` client's calls with the page service, refuses the writes
 * while `readOnly()` is true (the license is not in force), answers a malformed input
 * from the page (a `TypeError`) with `INVALID_INPUT`, and sends every refusal as plain data so
 * its class and code cross the process. Hand it to `serveServiceOverIpc`.
 */
const createAttachmentDispatcher = (
  service: AttachmentPageService,
  { readOnly }: { readOnly?: () => boolean } = {}
): ServiceDispatcher =>
  createServiceDispatcher<AttachmentPageService, AttachmentMethod>({
    methods: ATTACHMENT_METHODS,
    service,
    writes: ATTACHMENT_WRITE_METHODS,
    ...(readOnly === undefined ? {} : { readOnly }),
    isRefusal: (error) => error instanceof TypeError,
  });

export type { AttachmentClientOptions, AttachmentMethod };
export {
  createAttachmentClient,
  createAttachmentDispatcher,
  ATTACHMENT_ERROR_REVIVERS,
  ATTACHMENT_METHODS,
  ATTACHMENT_WRITE_METHODS,
};
