import type { SqlConnection } from "@handijitcom/data/sqlite";
import { isAttachmentFileName } from "@handijitcom/domain-attachment";

/**
 * The stored names a database refers to (files and thumbnails), for `@handijitcom/data`'s data
 * host: `attachments: (db) => [...programImages(db), ...attachmentFileNames(db.raw)]`. The host
 * reads it from a backup's copy as well, so a database without the module's tables (made
 * before the program used it) answers [] instead of throwing.
 */
const attachmentFileNames = (db: SqlConnection): string[] => {
  const present = db
    .prepare(
      "SELECT 1 AS found FROM sqlite_schema WHERE type = 'table' AND name = 'attachment_file'"
    )
    .get();
  if (present === undefined) return [];
  return (
    db
      .prepare(
        "SELECT stored_name, thumbnail FROM attachment_file ORDER BY hash"
      )
      .all() as { stored_name: string; thumbnail: string | null }[]
  )
    .flatMap((row) =>
      row.thumbnail === null
        ? [row.stored_name]
        : [row.stored_name, row.thumbnail]
    )
    .filter(isAttachmentFileName);
};

export { attachmentFileNames };
