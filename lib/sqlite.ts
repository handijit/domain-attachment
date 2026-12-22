// The data process's entry: the module's tables on @handijitcom/data's table registry, their one
// migration step and the store that answers the records over a data context (node:sqlite).
export {
  attachmentFileNames,
  attachmentFiles,
} from "./sqlite/attachment-file-names";
export { createAttachmentStore } from "./sqlite/attachment-store";
export type {
  AttachmentStore,
  AttachmentStoreOptions,
} from "./sqlite/attachment-store";
export {
  ATTACHMENT_MODULE,
  ATTACHMENT_SCHEMA_SQL,
  ATTACHMENT_SCHEMA_STEPS,
  ATTACHMENT_SCHEMA_VERSION,
  attachmentSchemaVersion,
  migrateAttachmentSchema,
} from "./sqlite/schema";
export type { MigrateAttachmentOptions } from "./sqlite/schema";
export type { SubjectMove, SubjectMover } from "./sqlite/subject-move";
export { ATTACHMENT_TABLES } from "./sqlite/tables";
