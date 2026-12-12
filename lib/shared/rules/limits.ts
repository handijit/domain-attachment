import type { FileKind } from "../../types/document";
import { DEFAULT_KINDS } from "../files/file-types";

/** How large and how many attachments may be, and how photos are kept. */
type AttachmentLimits = {
  /** The largest file accepted, in bytes. Default 50 MB. */
  maxFileBytes: number;
  /** The most documents in use one record may have; 0 = no limit. Default 200. */
  maxDocumentsPerEntity: number;
  /** The kinds accepted. Default every kind but `media` (sound and video). */
  allowedKinds: readonly FileKind[];
  /**
   * A JPEG photo's longest side once stored, in pixels: larger photos are re-encoded down to it
   * when that makes them smaller (never a scan, never another format). 0 = keep every photo as
   * it is. Default 2560.
   */
  imageMaxSide: number;
  /** The JPEG quality of a re-encoded photo, 1–100. Default 85. */
  imageQuality: number;
  /** A thumbnail's longest side, in pixels. Default 256. */
  thumbnailSide: number;
  /** The largest image the viewer gets whole; larger ones come shrunk. Default 15 MB. */
  previewMaxBytes: number;
  /** The longest side of a shrunk preview, in pixels. Default 2048. */
  previewSide: number;
};

const DEFAULT_LIMITS: AttachmentLimits = {
  maxFileBytes: 50 * 1024 * 1024,
  maxDocumentsPerEntity: 200,
  allowedKinds: DEFAULT_KINDS,
  imageMaxSide: 2560,
  imageQuality: 85,
  thumbnailSide: 256,
  previewMaxBytes: 15 * 1024 * 1024,
  previewSide: 2048,
};

const wholeAtLeast = (
  value: number | undefined,
  minimum: number,
  fallback: number
): number =>
  typeof value === "number" && Number.isInteger(value) && value >= minimum
    ? value
    : fallback;

/**
 * The limits in effect: the program's values where they are sensible, the defaults elsewhere
 * (a negative size, `NaN` or a fraction falls back instead of being guessed at).
 */
const resolveLimits = (
  limits: Partial<AttachmentLimits> = {}
): AttachmentLimits => {
  const quality = wholeAtLeast(
    limits.imageQuality,
    1,
    DEFAULT_LIMITS.imageQuality
  );
  return {
    maxFileBytes: wholeAtLeast(
      limits.maxFileBytes,
      1,
      DEFAULT_LIMITS.maxFileBytes
    ),
    maxDocumentsPerEntity: wholeAtLeast(
      limits.maxDocumentsPerEntity,
      0,
      DEFAULT_LIMITS.maxDocumentsPerEntity
    ),
    allowedKinds:
      Array.isArray(limits.allowedKinds) && limits.allowedKinds.length > 0
        ? [...limits.allowedKinds]
        : DEFAULT_LIMITS.allowedKinds,
    imageMaxSide: wholeAtLeast(
      limits.imageMaxSide,
      0,
      DEFAULT_LIMITS.imageMaxSide
    ),
    imageQuality: quality > 100 ? DEFAULT_LIMITS.imageQuality : quality,
    thumbnailSide: wholeAtLeast(
      limits.thumbnailSide,
      16,
      DEFAULT_LIMITS.thumbnailSide
    ),
    previewMaxBytes: wholeAtLeast(
      limits.previewMaxBytes,
      1,
      DEFAULT_LIMITS.previewMaxBytes
    ),
    previewSide: wholeAtLeast(
      limits.previewSide,
      64,
      DEFAULT_LIMITS.previewSide
    ),
  };
};

export type { AttachmentLimits };
export { DEFAULT_LIMITS, resolveLimits };
