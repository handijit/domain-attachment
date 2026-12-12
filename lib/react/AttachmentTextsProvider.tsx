import { createTextsContext } from "@handijitcom/app-kit/react";
import type { TextsProviderProps } from "@handijitcom/app-kit/react";

import { ATTACHMENT_PANEL_TEXTS } from "./texts";
import type { AttachmentPanelTexts } from "./texts";

// The one text pattern of every package (app-kit's `createTextsContext`): a provider lays a
// program's words over the provider above it, at any depth, and the screens read them with
// `useAttachmentTexts`.
const { TextsProvider, useTexts } = createTextsContext(ATTACHMENT_PANEL_TEXTS, {
  name: "AttachmentTexts",
});

/** Props of `AttachmentTextsProvider`: the words to replace (`texts`) and the screens below it. */
type AttachmentTextsProviderProps = TextsProviderProps<AttachmentPanelTexts>;

/** Gives the panel, the viewer and the dialogs the program's words, over a provider above. */
const AttachmentTextsProvider = TextsProvider;

/** The texts of the nearest `AttachmentTextsProvider`, or the Turkish defaults. */
const useAttachmentTexts = (): AttachmentPanelTexts => useTexts();

export type { AttachmentTextsProviderProps };
export { AttachmentTextsProvider, useAttachmentTexts };
