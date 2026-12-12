import type { AttachmentDocument } from "../../types/document";

/**
 * The tags a service program files its photos and documents under (work order engine E4):
 * taken in, handed back, before and after the work, the site survey, an incident, the
 * diagnosis. A program may use codes of its own beside these; `ATTACHMENT_TEXTS.tags` names these.
 */
const ATTACHMENT_TAGS = [
  "intake",
  "delivery",
  "before",
  "after",
  "survey",
  "incident",
  "diagnosis",
] as const;

/** One of `ATTACHMENT_TAGS`. */
type AttachmentTag = (typeof ATTACHMENT_TAGS)[number];

/** A side or view with the photo of each of the two tags compared, or null for one not taken. */
type AnglePair = {
  angle: string;
  before: AttachmentDocument | null;
  after: AttachmentDocument | null;
};

/** Which tags `pairByAngle` compares. */
type PairTags = {
  /** Default `intake` (taken in). */
  before?: string;
  /** Default `delivery` (handed back). */
  after?: string;
};

const later = (a: AttachmentDocument, b: AttachmentDocument): boolean =>
  a.createdAt > b.createdAt || (a.createdAt === b.createdAt && a.id > b.id);

/**
 * A record's photos paired by angle for a before and after view (attachments.compare): for
 * each angle that has a photo with either tag, the latest of each. Documents in the bin, those
 * without an angle and those with other tags are left out. Angles in Turkish alphabetical order.
 */
const pairByAngle = (
  documents: readonly AttachmentDocument[],
  { before = "intake", after = "delivery" }: PairTags = {}
): AnglePair[] => {
  const pairs = new Map<string, AnglePair>();
  for (const document of documents) {
    if (document.deletedAt !== null || document.angle === "") continue;
    const side =
      document.tag === before
        ? "before"
        : document.tag === after
          ? "after"
          : null;
    if (side === null) continue;
    const pair = pairs.get(document.angle) ?? {
      angle: document.angle,
      before: null,
      after: null,
    };
    const kept = pair[side];
    if (kept === null || later(document, kept)) pair[side] = document;
    pairs.set(document.angle, pair);
  }
  return [...pairs.values()].sort((a, b) =>
    a.angle.localeCompare(b.angle, "tr")
  );
};

export type { AnglePair, AttachmentTag, PairTags };
export { ATTACHMENT_TAGS, pairByAngle };
