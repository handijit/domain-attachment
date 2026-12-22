// Main's entry (Node, no Electron): the files folder stored by content hash, the service that
// checks, stores and records attachments, copies of the stored files to another folder, the
// scan inbox (a watched folder) and the backup hook for @handijitcom/data's backup service.
export { createAttachmentService } from "./node/attachment-service";
export type {
  ArchiveData,
  ArchiveFile,
  AttachInput,
  AttachmentService,
  AttachmentServiceOptions,
  AttachStoredInput,
  CleanupOptions,
  CleanupReport,
  EDocumentArchive,
  EDocumentArchiveInput,
  IntakeInput,
  IssueOutgoingInput,
  PrintableAttachment,
  VerifyReport,
} from "./node/attachment-service";
export { backupAttachments } from "./node/backup-attachments";
export type { BackupAttachmentsOptions } from "./node/backup-attachments";
export { copyStoredFiles, relocateFilesFolder } from "./node/file-mirror";
export type { CopyReport, RelocateReport } from "./node/file-mirror";
export { createFileStore } from "./node/file-store";
export type {
  FileStore,
  FileStoreOptions,
  FolderEntry,
  PutResult,
} from "./node/file-store";
export { createScanInbox } from "./node/scan-inbox";
export type { ScanInbox, ScanInboxOptions } from "./node/scan-inbox";
