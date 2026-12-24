import { todayIso } from "@handijitcom/app-kit";
import type { AttachmentDocument } from "@handijitcom/domain-attachment";

/**
 * The day a document is of, `YYYY-MM-DD`: a picture's is the day written on it, else the one its
 * camera wrote, else the day it was added; any other document's is the day it was added.
 */
const dayOfDocument = (
  { createdAt, current, takenOn }: AttachmentDocument,
  timeZone?: string
): string =>
  current?.kind === "image"
    ? (takenOn ?? todayIso(current.capturedAt ?? createdAt, timeZone))
    : todayIso(createdAt, timeZone);

/** The documents by their day, the newest first; those of one day stay as they came. */
const byDay = (
  documents: readonly AttachmentDocument[],
  timeZone?: string
): AttachmentDocument[] =>
  documents
    .map((document) => ({ document, day: dayOfDocument(document, timeZone) }))
    .sort((one, other) => other.day.localeCompare(one.day))
    .map(({ document }) => document);

export { byDay, dayOfDocument };
