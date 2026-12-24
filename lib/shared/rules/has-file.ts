import type {
  AttachmentDocument,
  DocumentWithFile,
} from "../../types/document";

/** Whether the document's file was added: one written down before its file is there has none. */
const hasFile = (document: AttachmentDocument): document is DocumentWithFile =>
  document.current !== null;

export { hasFile };
