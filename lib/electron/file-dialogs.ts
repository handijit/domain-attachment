import { mergeTexts } from "@handijitcom/app-kit";
import {
  ATTACHMENT_TEXTS,
  extensionsOfKinds,
} from "@handijitcom/domain-attachment";
import type {
  AttachmentTextsOverrides,
  FileKind,
  PickPurpose,
} from "@handijitcom/domain-attachment";

/**
 * The part of Electron's `dialog` the helpers use (pass `dialog` from "electron"), as
 * https://www.electronjs.org/docs/latest/api/dialog documents it: `showOpenDialog(window,
 * options)` resolves `{ canceled, filePaths }`, `showSaveDialog(window, options)` resolves
 * `{ canceled, filePath }`.
 */
type DialogModule<Window> = {
  showOpenDialog: (
    window: Window,
    options: {
      title?: string;
      buttonLabel?: string;
      defaultPath?: string;
      filters?: { name: string; extensions: string[] }[];
      properties?: (
        "openFile" | "openDirectory" | "multiSelections" | "createDirectory"
      )[];
    }
  ) => Promise<{ canceled: boolean; filePaths: string[] }>;
  showSaveDialog: (
    window: Window,
    options: {
      title?: string;
      defaultPath?: string;
      filters?: { name: string; extensions: string[] }[];
    }
  ) => Promise<{ canceled: boolean; filePath?: string }>;
};

type DialogOptions = {
  texts?: AttachmentTextsOverrides;
};

/** The kinds a purpose offers first in the dialog's filter. */
const kindsOf = (
  purpose: PickPurpose | "version",
  kinds: readonly FileKind[]
): FileKind[] => {
  if (purpose === "photo") return kinds.filter((kind) => kind === "image");
  if (purpose === "scan")
    return kinds.filter((kind) => kind === "image" || kind === "pdf");
  return [...kinds];
};

/**
 * Asks for files to attach with the OS's open dialog, filtered to what the program accepts
 * (`kinds`), with "all files" as the second choice; the service still checks each file.
 * Resolves the paths picked, [] when cancelled.
 */
const pickFiles = async <Window>(
  dialog: DialogModule<Window>,
  window: Window,
  {
    purpose = "file",
    multiple = true,
    kinds,
    defaultPath,
    texts,
  }: DialogOptions & {
    purpose?: PickPurpose | "version";
    multiple?: boolean;
    kinds: readonly FileKind[];
    defaultPath?: string;
  }
): Promise<string[]> => {
  const words = mergeTexts(ATTACHMENT_TEXTS, texts).dialogs;
  const titles = {
    file: words.pickFile,
    scan: words.pickScan,
    photo: words.pickPhoto,
    version: words.pickVersion,
  };
  const offered = kindsOf(purpose, kinds);
  const result = await dialog.showOpenDialog(window, {
    title: titles[purpose],
    buttonLabel: words.pickButton,
    ...(defaultPath === undefined ? {} : { defaultPath }),
    filters: [
      {
        name: words.supportedFiles,
        extensions: extensionsOfKinds(offered.length > 0 ? offered : kinds),
      },
      { name: words.allFiles, extensions: ["*"] },
    ],
    properties: multiple ? ["openFile", "multiSelections"] : ["openFile"],
  });
  return result.canceled ? [] : result.filePaths;
};

/** Asks where to save a copy; resolves the path, or null when cancelled. */
const chooseSavePath = async <Window>(
  dialog: DialogModule<Window>,
  window: Window,
  { defaultPath, texts }: DialogOptions & { defaultPath: string }
): Promise<string | null> => {
  const words = mergeTexts(ATTACHMENT_TEXTS, texts).dialogs;
  const result = await dialog.showSaveDialog(window, {
    title: words.saveAs,
    defaultPath,
  });
  return result.canceled ||
    result.filePath === undefined ||
    result.filePath === ""
    ? null
    : result.filePath;
};

/** Asks for a folder to export documents into; resolves its path, or null when cancelled. */
const chooseFolder = async <Window>(
  dialog: DialogModule<Window>,
  window: Window,
  { texts }: DialogOptions = {}
): Promise<string | null> => {
  const words = mergeTexts(ATTACHMENT_TEXTS, texts).dialogs;
  const result = await dialog.showOpenDialog(window, {
    title: words.exportFolder,
    buttonLabel: words.exportButton,
    properties: ["openDirectory", "createDirectory"],
  });
  return result.canceled ? null : (result.filePaths[0] ?? null);
};

export type { DialogModule, DialogOptions };
export { chooseFolder, chooseSavePath, pickFiles };
