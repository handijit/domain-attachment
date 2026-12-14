import {
  createServiceClient,
  createSyncServiceDispatcher,
} from "@handijitcom/data";
import type { ServiceReply } from "@handijitcom/data";

import type {
  AsyncAttachmentRecords,
  AttachmentRecords,
} from "../../types/records";
import { ATTACHMENT_ERROR_REVIVERS } from "../client/attachment-client";

/** Every call of `AttachmentRecords`, in the order the docs list them. */
const RECORD_METHODS = [
  "putFile",
  "findFile",
  "setThumbnail",
  "createDocument",
  "findByContent",
  "addVersion",
  "setCurrentVersion",
  "deleteVersion",
  "updateDocument",
  "setLocked",
  "removeDocument",
  "restoreDocument",
  "getDocument",
  "listDocuments",
  "listVersions",
  "countDocuments",
  "search",
  "copyDocuments",
  "pageDocuments",
  "listExpiring",
  "disposeDocument",
  "pruneFiles",
  "fileNames",
  "setExtractedText",
  "extractedText",
  "searchText",
  "rebuildTextIndex",
  "documentsWithFile",
  "requiredDocuments",
  "listRegistry",
  "nextRegistryNo",
  "cancelRegistry",
] as const satisfies readonly (keyof AttachmentRecords)[];

/** The data process operation that answers the records: one `op` channel for every call. */
const RECORDS_CHANNEL = "attachment-records";

/** The part of `@handijitcom/data`'s client the records need (`data.request`). */
type DataOpRequester = (request: {
  type: "op";
  channel: string;
  input?: unknown;
  actorId?: string | null;
}) => Promise<unknown>;

type RecordsOverDataOptions = {
  /** Sends one operation to the data process: `(request) => data.request(request)`. */
  request: DataOpRequester;
  /** The signed-in `access` user each call runs for (the data host's actor); default none. */
  actorId?: () => string | null;
};

/**
 * The records answered by the data process, over `@handijitcom/data`'s service bridge: each call
 * travels as the operation `attachment-records` with `{ method, args }`, which `attachmentOps(store)`
 * answers there. A refusal comes back with its class (`AttachmentError`, data's `DataError`) and
 * code. Main hands this to `createAttachmentService`.
 */
const createRecordsOverData = ({
  request,
  actorId = () => null,
}: RecordsOverDataOptions): AsyncAttachmentRecords =>
  createServiceClient<AttachmentRecords, (typeof RECORD_METHODS)[number]>({
    methods: RECORD_METHODS,
    invoke: (method, args) =>
      request({
        type: "op",
        channel: RECORDS_CHANNEL,
        input: { method, args },
        actorId: actorId(),
      }),
    errors: ATTACHMENT_ERROR_REVIVERS,
  });

/**
 * The data process's half: the `ops` entry that answers `createRecordsOverData` with the store.
 * Spread it into the engine's `ops` beside the program's own:
 * `ops: { ...programOps, ...attachmentOps(createAttachmentStore(context)) }`. The data host
 * posts what an op returns at once, so the answer is the `ServiceReply` itself (data's
 * synchronous dispatcher), never a promise.
 */
const attachmentOps = (
  records: AttachmentRecords
): Record<string, (input: unknown) => ServiceReply> => {
  const dispatch = createSyncServiceDispatcher<
    AttachmentRecords,
    (typeof RECORD_METHODS)[number]
  >({ methods: RECORD_METHODS, service: records });
  return {
    [RECORDS_CHANNEL]: (input) => {
      const { method, args } = (input ?? {}) as {
        method?: unknown;
        args?: unknown;
      };
      return dispatch(method, args);
    },
  };
};

export type { DataOpRequester, RecordsOverDataOptions };
export {
  createRecordsOverData,
  attachmentOps,
  RECORD_METHODS,
  RECORDS_CHANNEL,
};
