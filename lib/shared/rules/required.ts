import type { AttachmentDocument } from "../../types/document";

const DAY_MS = 24 * 60 * 60 * 1000;

const dayNumber = (day: string): number =>
  Date.UTC(
    Number(day.slice(0, 4)),
    Number(day.slice(5, 7)) - 1,
    Number(day.slice(8, 10))
  ) / DAY_MS;

/**
 * The days left until a document runs out (kalan gün): 0 on its expiry day, when it is still
 * valid, negative once it ran out. Both days are `YYYY-MM-DD` calendar days, counted without a
 * time zone, so a clock change never shifts the count.
 */
const daysRemaining = (expiresOn: string, today: string): number =>
  dayNumber(expiresOn) - dayNumber(today);

/** One record's required document types against its documents (`requiredDocumentsStatus`). */
type RequiredCheck = {
  /** The required types (`category`), in the order they are shown. */
  required: readonly string[];
  /** The record's documents; those in the bin are left out. */
  documents: readonly AttachmentDocument[];
  /** `YYYY-MM-DD`. */
  today: string;
};

/**
 * Which required types a record lacks and which have run out: a type is met by a document in
 * use without an expiry day or expiring on `today` or later; a type whose every document ran
 * out answers the one that ran out last. A document written down before its file is there meets its
 * type like any other: the paper exists, its file comes later. The pure half of the store's `requiredDocuments`.
 */
const requiredDocumentsStatus = ({
  required,
  documents,
  today,
}: RequiredCheck): {
  missing: string[];
  expired: AttachmentDocument[];
  complete: boolean;
} => {
  const missing: string[] = [];
  const expired: AttachmentDocument[] = [];
  for (const category of new Set(required)) {
    const held = documents.filter(
      (document) =>
        document.deletedAt === null && document.category === category
    );
    if (held.length === 0) {
      missing.push(category);
      continue;
    }
    if (
      held.some(
        (document) => document.expiresOn === null || document.expiresOn >= today
      )
    )
      continue;
    expired.push(
      held.reduce((last, document) =>
        (document.expiresOn as string) > (last.expiresOn as string)
          ? document
          : last
      )
    );
  }
  return {
    missing,
    expired,
    complete: missing.length === 0 && expired.length === 0,
  };
};

export type { RequiredCheck };
export { daysRemaining, requiredDocumentsStatus };
