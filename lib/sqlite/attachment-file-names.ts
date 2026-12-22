import type { AttachmentRef } from "@handijitcom/data";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import { isAttachmentFileName } from "@handijitcom/domain-attachment";

/**
 * The files a database refers to, as `@handijitcom/data`'s data host takes them: each file with the
 * name the user added it by (its first version's), so a backup without it can say which one is missing, and its
 * thumbnail as derived (it is drawn again). `ATTACHMENT_MODULE` gives them to every backup of an
 * engine by itself. A database without the module's tables (a backup's copy made before the program
 * used it) answers [].
 */
const attachmentFiles = (db: SqlConnection): AttachmentRef[] => {
  const present = db
    .prepare(
      "SELECT 1 AS found FROM sqlite_schema WHERE type = 'table' AND name = 'attachment_file'"
    )
    .get();
  if (present === undefined) return [];
  return (
    db
      .prepare(
        `SELECT f.stored_name, f.thumbnail, (
           SELECT v.file_name FROM attachment_version v WHERE v.file_hash = f.hash
           ORDER BY v.created_at, v.id LIMIT 1
         ) AS label
         FROM attachment_file f ORDER BY f.hash`
      )
      .all() as {
      stored_name: string;
      thumbnail: string | null;
      label: string | null;
    }[]
  )
    .flatMap((row): AttachmentRef[] => [
      {
        name: row.stored_name,
        ...(row.label === null ? {} : { label: row.label }),
      },
      ...(row.thumbnail === null
        ? []
        : [{ name: row.thumbnail, isDerived: true }]),
    ])
    .filter(({ name }) => isAttachmentFileName(name));
};

/**
 * The stored names alone (files and thumbnails), for a data host of a program without engine-kit:
 * `attachments: (db) => [...programImages(db), ...attachmentFileNames(db.raw)]`.
 */
const attachmentFileNames = (db: SqlConnection): string[] =>
  attachmentFiles(db).map(({ name }) => name);

export { attachmentFileNames, attachmentFiles };
