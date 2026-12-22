import { join } from "node:path";

import {
  createAttachmentDispatcher,
  createRecordsOverData,
} from "@handijitcom/domain-attachment";
import type {
  AttachmentLimits,
  AttachmentTextsOverrides,
} from "@handijitcom/domain-attachment";
import {
  createAttachmentService,
  createFileStore,
} from "@handijitcom/domain-attachment/node";
import type {
  AttachmentService,
  FileStoreOptions,
} from "@handijitcom/domain-attachment/node";
import { z } from "zod";

import type { DialogModule } from "./file-dialogs";
import type { NativeImageModule } from "./native-image-codec";
import { createNativeImageCodec } from "./native-image-codec";
import type { ShellModule } from "./page-service";
import { createAttachmentPageService } from "./page-service";

/**
 * The part of app-kit's `ProgramExtensionContext` the extension uses, declared here so this entry
 * asks for no more of the program than it needs.
 */
type AttachmentExtensionContext = {
  readonly data: Parameters<typeof createRecordsOverData>[0];
  readonly window: () => unknown;
  readonly dialog: unknown;
  readonly folders: { readonly attachments: string };
  /** `check` answers null for a call the license lets through. */
  readonly guard: { readonly check: (channel: string) => unknown };
  /** An encrypted program's key: its files are sealed with it. */
  readonly dataKey?: FileStoreOptions["dataKey"];
};

type AttachmentExtensionOptions = {
  /** The channel the page calls; name it in the program's `writeChannels` too. */
  readonly channel: string;
  /** Electron's modules (from "electron"): this entry does not import it. */
  readonly electron: {
    readonly app: { readonly getPath: (name: "userData") => string };
    readonly nativeImage: unknown;
    readonly shell: ShellModule;
  };
  readonly limits?: Partial<AttachmentLimits>;
  readonly texts?: AttachmentTextsOverrides;
};

type AttachmentExtension = {
  readonly contract: {
    readonly invoke: Readonly<
      Record<string, { readonly input: z.ZodType; readonly output: z.ZodType }>
    >;
    readonly events: Readonly<Record<string, never>>;
  };
  /** Typed as app-kit's `Handlers` of a contract known only by its channel's name. */
  readonly handlers: (
    context: AttachmentExtensionContext
  ) => Record<string, (input: unknown) => Promise<void>>;
  /** Clears the copies opened outside. */
  readonly atQuit: () => Promise<void>;
  /** The opened service, for a channel the engine adds beside this one (a purge). */
  readonly service: () => Promise<AttachmentService>;
};

const REQUEST = z.object({ method: z.string(), args: z.array(z.unknown()) });

/**
 * Main's half of the attachments as app-kit's `startProgram({ extension })` takes it: the company's
 * files folder (sealed in an encrypted program), the system's dialogs, and the read-only copies
 * opened outside, which go at the quit and at the next start. The page names a document by its id,
 * never a path, and a type that runs is not opened (`openCopy`).
 */
const createAttachmentExtension = ({
  channel,
  electron: { app, nativeImage, shell },
  limits,
  texts,
}: AttachmentExtensionOptions): AttachmentExtension => {
  let context: AttachmentExtensionContext | undefined;
  let service: Promise<AttachmentService> | undefined;
  let ready: AttachmentService | undefined;

  const open = async ({
    data,
    dataKey,
    folders,
  }: AttachmentExtensionContext): Promise<AttachmentService> => {
    const files = createFileStore({
      directory: folders.attachments,
      ...(dataKey === undefined ? {} : { dataKey }),
    });
    const opened = createAttachmentService({
      records: createRecordsOverData({
        request: (message) => data.request(message),
      }),
      files,
      codec: createNativeImageCodec(nativeImage as NativeImageModule, {
        platform: process.platform,
      }),
      openDirectory: join(app.getPath("userData"), "acilan-belgeler"),
      ...(limits === undefined ? {} : { limits }),
      ...(texts === undefined ? {} : { texts }),
    });
    // What a crash left behind: a copy opened outside, files nobody refers to.
    await opened.clearOpenCopies();
    if (dataKey !== undefined) await files.sealPlain();
    await opened.cleanup();
    return opened;
  };

  /** Opened once; after a failure (the data did not open) the next call tries again. */
  const opened = async (): Promise<AttachmentService> => {
    if (context === undefined)
      throw new Error("createAttachmentExtension: the program has not started");
    return (service ??= open(context).then(
      (value) => (ready = value),
      (cause: unknown) => {
        service = undefined;
        throw cause;
      }
    ));
  };

  return {
    contract: {
      invoke: { [channel]: { input: REQUEST, output: z.unknown() } },
      events: {},
    },
    handlers: (given) => {
      context = given;
      // A failure at the start is said by the first call.
      opened().catch(() => undefined);
      return {
        [channel]: async (input) => {
          const { args, method } = REQUEST.parse(input);
          return createAttachmentDispatcher(
            createAttachmentPageService({
              service: await opened(),
              dialog: given.dialog as DialogModule<unknown>,
              shell,
              window: given.window,
              ...(texts === undefined ? {} : { texts }),
            }),
            { readOnly: () => given.guard.check(channel) !== null }
          )(method, args) as Promise<never>;
        },
      };
    },
    // Records that never opened are not waited for: the quit would hang.
    atQuit: async () => {
      await ready?.clearOpenCopies();
    },
    service: opened,
  };
};

export type {
  AttachmentExtension,
  AttachmentExtensionContext,
  AttachmentExtensionOptions,
};
export { createAttachmentExtension };
