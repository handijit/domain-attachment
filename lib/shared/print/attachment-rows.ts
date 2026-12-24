import { createFormat, formatBytes, formatDay } from "@handijitcom/app-kit";

import type { AttachmentDocument } from "../../types/document";
import type { AttachmentTexts } from "../texts/attachment.texts";
import { ATTACHMENT_TEXTS } from "../texts/attachment.texts";

/** The column headings of a printed attachment list. */
type AttachmentColumns = {
  title: string;
  category: string;
  fileName: string;
  size: string;
  version: string;
  addedOn: string;
};

const DEFAULT_COLUMNS: AttachmentColumns = {
  title: "Belge",
  category: "Tür",
  fileName: "Dosya",
  size: "Boyut",
  version: "Sürüm",
  addedOn: "Eklenme",
};

type AttachmentRowsOptions = {
  /** Replaces any heading. */
  columns?: Partial<AttachmentColumns>;
  /** The names of file kinds. */
  texts?: Pick<AttachmentTexts, "kinds">;
  /** The company's time zone the days are read in; default Europe/Istanbul. */
  timeZone?: string;
};

/**
 * A record's attachments as a table to print under its document (a work order's list of
 * photos, an invoice's appendices): headings and one row of text per document, in the order
 * given. A document without a type shows its file kind (`PDF`, `Görsel`), one
 * whose file was not added yet leaves the file's columns empty. Sizes and days are
 * written by `@handijitcom/app-kit`'s formatters.
 */
const attachmentRows = (
  documents: readonly AttachmentDocument[],
  {
    columns = {},
    texts = ATTACHMENT_TEXTS,
    timeZone,
  }: AttachmentRowsOptions = {}
): { columns: string[]; rows: string[][] } => {
  const headings = { ...DEFAULT_COLUMNS, ...columns };
  const day =
    timeZone === undefined ? formatDay : createFormat({ timeZone }).formatDay;
  return {
    columns: [
      headings.title,
      headings.category,
      headings.fileName,
      headings.size,
      headings.version,
      headings.addedOn,
    ],
    rows: documents.map(({ category, createdAt, current, title }) => [
      title,
      category === "" && current !== null
        ? texts.kinds[current.kind]
        : category,
      current?.fileName ?? "",
      current === null ? "" : formatBytes(current.size),
      current === null ? "" : String(current.no),
      day(createdAt),
    ]),
  };
};

export type { AttachmentColumns, AttachmentRowsOptions };
export { attachmentRows };
