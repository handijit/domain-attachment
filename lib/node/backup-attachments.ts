import { isAttachmentFileName } from "@handijitcom/domain-attachment";

type BackupAttachmentsOptions = {
  /** The files folder (the one `createFileStore` was given). */
  directory: string;
  /** The program's own attachment names kept in the same folder (data's `isSafeAttachmentName`). */
  alsoSafe?: (name: string) => boolean;
};

/**
 * The `attachments` option of `@handijitcom/data/node`'s `createBackupService`, so every backup
 * carries the module's files and thumbnails (and the program's own, with `alsoSafe`), and a
 * restore puts them back: `createBackupService({ …, attachments: backupAttachments({
 * directory, alsoSafe: isSafeAttachmentName }) })`. Give the data host the same `isSafe` as its
 * `isSafeAttachment` and `attachmentFileNames` in its `attachments`.
 */
const backupAttachments = ({
  directory,
  alsoSafe,
}: BackupAttachmentsOptions): {
  directory: string;
  isSafe: (name: string) => boolean;
} => {
  if (typeof directory !== "string" || directory === "")
    throw new TypeError(
      "backupAttachments: directory must be the files folder"
    );
  return {
    directory,
    isSafe: (name) => isAttachmentFileName(name) || alsoSafe?.(name) === true,
  };
};

export type { BackupAttachmentsOptions };
export { backupAttachments };
