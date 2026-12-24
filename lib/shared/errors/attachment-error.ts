import { isServiceError, ServiceError } from "@handijitcom/data";
import type {
  JsonValue,
  ServiceErrorOptions,
  ServiceFailure,
} from "@handijitcom/data";

import type { AttachmentErrorCode, AttachmentRefusal } from "../../types/api";

/**
 * A refusal of the module a program can show: `message` is a sentence for the user (no paths,
 * no SQL), `code` is the data contract's refusal code (§10) and `details.reason` names the
 * refusal (`AttachmentRefusal`, a key of `ATTACHMENT_TEXTS.errors`). `@handijitcom/data`'s
 * `ServiceError`, so the data process's and Electron's bridges carry it with its class, code and
 * details. One class for every entry: the other entries import it from
 * "@handijitcom/domain-attachment". A programmer's mistake (a malformed input) is a `TypeError`
 * instead.
 */
class AttachmentError extends ServiceError<AttachmentErrorCode> {
  constructor(
    message: string,
    code: AttachmentErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "AttachmentError";
  }
}

/** The code each refusal carries (data contract §10). */
const REFUSAL_CODES: Readonly<Record<AttachmentRefusal, AttachmentErrorCode>> =
  Object.freeze({
    tooLarge: "INVALID",
    emptyFile: "INVALID",
    typeNotAllowed: "INVALID",
    blockedType: "INVALID",
    openBlocked: "BLOCKED",
    unreadable: "INVALID",
    tooMany: "LIMIT_REACHED",
    notFound: "NOT_FOUND",
    fileMissing: "NOT_FOUND",
    noFile: "NOT_FOUND",
    openFailed: "NOT_FOUND",
    noScanInbox: "NOT_FOUND",
    locked: "WRONG_STATUS",
    deleted: "WRONG_STATUS",
    currentVersion: "BLOCKED",
    registryNoTaken: "CONFLICT",
  });

/**
 * The `AttachmentError` of a refusal: its sentence, its code and `details` with `reason` beside
 * the ones given.
 */
const attachmentError = (
  message: string,
  reason: AttachmentRefusal,
  details: Readonly<Record<string, JsonValue>> = {}
): AttachmentError =>
  new AttachmentError(message, REFUSAL_CODES[reason], {
    details: { ...details, reason },
  });

/** True for an `AttachmentError`, also one from another copy of this package or another process. */
const isAttachmentError = (value: unknown): value is AttachmentError =>
  isServiceError(value, "AttachmentError");

/** An `AttachmentError` rebuilt from a failure that crossed a process (data's service client). */
const reviveAttachmentError = (failure: ServiceFailure): AttachmentError =>
  new AttachmentError(failure.message, failure.code as AttachmentErrorCode, {
    fields: failure.fields,
    details: failure.details,
  });

/** The refusal behind a service error: its `details.reason`, else its code (data's). */
const refusalOf = (error: ServiceError): string =>
  typeof error.details.reason === "string" ? error.details.reason : error.code;

export {
  AttachmentError,
  attachmentError,
  isAttachmentError,
  REFUSAL_CODES,
  refusalOf,
  reviveAttachmentError,
};
