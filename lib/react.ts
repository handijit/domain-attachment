// The renderer's entry: the attachment panel, its viewer, edit and scan inbox dialogs, the hook
// behind them and their Turkish words, built from @handijitcom/ui components.
export { AttachmentPanel } from "./react/AttachmentPanel";
export type { AttachmentPanelProps } from "./react/AttachmentPanel";
export {
  AttachmentTextsProvider,
  useAttachmentTexts,
} from "./react/AttachmentTextsProvider";
export type { AttachmentTextsProviderProps } from "./react/AttachmentTextsProvider";
export { AttachmentViewer } from "./react/AttachmentViewer";
export type { AttachmentViewerProps } from "./react/AttachmentViewer";
export { DocumentEditDialog } from "./react/DocumentEditDialog";
export type {
  DocumentCategory,
  DocumentEditDialogProps,
} from "./react/DocumentEditDialog";
export { ScanInboxDialog } from "./react/ScanInboxDialog";
export type { ScanInboxDialogProps } from "./react/ScanInboxDialog";
export { ATTACHMENT_PANEL_TEXTS } from "./react/texts";
export type { AttachmentPanelTexts } from "./react/texts";
export { useAttachments } from "./react/useAttachments";
export type {
  AttachmentNotice,
  Attachments,
  UseAttachmentsOptions,
} from "./react/useAttachments";
