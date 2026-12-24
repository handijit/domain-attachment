// The pure entry: types, user texts, the error class, file types and safe names, limits, input
// checks, tags and before/after pairs, required documents, the records over the data process and
// their answering ops, the page's client and main's dispatcher over @handijitcom/data's service
// bridge, and the attachment list a printed document lays out. It imports neither `node:*` nor
// Electron, so it loads in Electron's main process, the data process, a renderer and Node alike.
export {
  ATTACHMENT_ERROR_REVIVERS,
  ATTACHMENT_METHODS,
  ATTACHMENT_WRITE_METHODS,
  createAttachmentClient,
  createAttachmentDispatcher,
} from "./shared/client/attachment-client";
export type {
  AttachmentClientOptions,
  AttachmentMethod,
} from "./shared/client/attachment-client";
export {
  AttachmentError,
  attachmentError,
  isAttachmentError,
  REFUSAL_CODES,
  refusalOf,
  reviveAttachmentError,
} from "./shared/errors/attachment-error";
export {
  E_DOCUMENT_CATEGORY,
  looksLikePdf,
  looksLikeXml,
  parseEttn,
} from "./shared/files/e-document";
export { readExifDate } from "./shared/files/exif-date";
export {
  BLOCKED_EXTENSIONS,
  DEFAULT_KINDS,
  detectFileType,
  extensionOf,
  extensionsOfKinds,
  FILE_TYPES,
  fileTypeOfExtension,
  resolveFileType,
  SIGNATURE_BYTES,
  VIEWABLE_IMAGE_MIMES,
} from "./shared/files/file-types";
export type { ResolvedType } from "./shared/files/file-types";
export {
  fileNameKey,
  MAX_NAME_LENGTH,
  safeFileName,
  splitFileName,
  titleFromFileName,
  uniqueFileNames,
  withExtension,
} from "./shared/files/safe-name";
export { SNIPPET_RADIUS, textSnippet } from "./shared/files/snippet";
export {
  hashOfStoredName,
  isAttachmentFileName,
  isContentHash,
  storedFileName,
  thumbnailFileName,
} from "./shared/files/stored-name";
export { ATTACHMENT_MODULE_ID } from "./shared/module-id";
export { attachmentRows } from "./shared/print/attachment-rows";
export type {
  AttachmentColumns,
  AttachmentRowsOptions,
} from "./shared/print/attachment-rows";
export {
  attachmentOps,
  createRecordsOverData,
  RECORD_METHODS,
  RECORDS_CHANNEL,
} from "./shared/records/records-over-data";
export type {
  DataOpRequester,
  RecordsOverDataOptions,
} from "./shared/records/records-over-data";
export {
  MAX_ANGLE,
  MAX_CATEGORY,
  MAX_NOTE,
  MAX_NUMBER,
  MAX_TITLE,
  parseDay,
  parseEntity,
  parseEntityType,
  parseId,
  parseInstant,
  parseNo,
  parsePatch,
  parseRef,
  parseTag,
  parseText,
} from "./shared/rules/inputs";
export { DEFAULT_LIMITS, resolveLimits } from "./shared/rules/limits";
export type { AttachmentLimits } from "./shared/rules/limits";
export { hasFile } from "./shared/rules/has-file";
export {
  daysRemaining,
  isHeldFor,
  requiredDocumentsStatus,
} from "./shared/rules/required";
export type { RequiredCheck } from "./shared/rules/required";
export { ATTACHMENT_TAGS, pairByAngle } from "./shared/rules/tags";
export type { AnglePair, AttachmentTag, PairTags } from "./shared/rules/tags";
export { ATTACHMENT_TEXTS } from "./shared/texts/attachment.texts";
export type {
  AttachmentTexts,
  AttachmentTextsOverrides,
} from "./shared/texts/attachment.texts";
export type {
  AttachmentApi,
  AttachmentErrorCode,
  AttachmentPageService,
  AttachmentPreview,
  AttachmentRefusal,
  AttachOptions,
  AttachOutcome,
  BytesFile,
  PickPurpose,
  ScanFile,
  VersionRef,
} from "./types/api";
export type { ImageCodec } from "./types/codec";
export type {
  AttachmentDocument,
  AttachmentVersion,
  DocumentDetails,
  DocumentId,
  DocumentPatch,
  DocumentRef,
  DocumentWithFile,
  EntityRef,
  FileKind,
  FileType,
  RegistryDirection,
  RegistryEntry,
  VersionId,
  VersionSource,
} from "./types/document";
export type {
  AsyncAttachmentRecords,
  AttachmentRecords,
  AttachmentRecordsLike,
  Awaitable,
  DocumentSearch,
  NewDocument,
  NewRegistryEntry,
  NewVersion,
  RegistryQuery,
  RequiredDocument,
  RequiredDocumentsQuery,
  RequiredDocumentsStatus,
  RequiredEntity,
  StoredFile,
  TextMatch,
  TextSearch,
  TextSnippet,
} from "./types/records";
