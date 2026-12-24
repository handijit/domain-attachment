import { describe, expect, expectTypeOf, test } from "vitest";

import type { Id } from "@handijitcom/data";

import * as electron from "../lib/electron";
import * as pure from "../lib/index";
import type { AttachmentErrorCode, DocumentId, VersionId } from "../lib/index";
import * as node from "../lib/node";
import * as react from "../lib/react";
import * as sqlite from "../lib/sqlite";
import * as testing from "../lib/testing";

// The public surface of every entry, name for name (NPM_PACKAGE.md section 12): a name missing
// or added here is a breaking change or a new feature, never an accident.

const PURE_EXPORTS = [
  "ATTACHMENT_ERROR_REVIVERS",
  "ATTACHMENT_METHODS",
  "ATTACHMENT_MODULE_ID",
  "ATTACHMENT_TAGS",
  "ATTACHMENT_TEXTS",
  "ATTACHMENT_WRITE_METHODS",
  "AttachmentError",
  "BLOCKED_EXTENSIONS",
  "DEFAULT_KINDS",
  "DEFAULT_LIMITS",
  "E_DOCUMENT_CATEGORY",
  "FILE_TYPES",
  "MAX_ANGLE",
  "MAX_CATEGORY",
  "MAX_NAME_LENGTH",
  "MAX_NOTE",
  "MAX_NUMBER",
  "MAX_TITLE",
  "RECORDS_CHANNEL",
  "RECORD_METHODS",
  "REFUSAL_CODES",
  "SIGNATURE_BYTES",
  "SNIPPET_RADIUS",
  "VIEWABLE_IMAGE_MIMES",
  "attachmentError",
  "attachmentOps",
  "attachmentRows",
  "createAttachmentClient",
  "createAttachmentDispatcher",
  "createRecordsOverData",
  "daysRemaining",
  "detectFileType",
  "extensionOf",
  "extensionsOfKinds",
  "fileNameKey",
  "fileTypeOfExtension",
  "hasFile",
  "hashOfStoredName",
  "isAttachmentError",
  "isAttachmentFileName",
  "isContentHash",
  "isHeldFor",
  "looksLikePdf",
  "looksLikeXml",
  "pairByAngle",
  "parseDay",
  "parseEntity",
  "parseEntityType",
  "parseEttn",
  "parseId",
  "parseInstant",
  "parseNo",
  "parsePatch",
  "parseRef",
  "parseTag",
  "parseText",
  "readExifDate",
  "refusalOf",
  "requiredDocumentsStatus",
  "resolveFileType",
  "resolveLimits",
  "reviveAttachmentError",
  "safeFileName",
  "splitFileName",
  "storedFileName",
  "textSnippet",
  "thumbnailFileName",
  "titleFromFileName",
  "uniqueFileNames",
  "withExtension",
];

const SQLITE_EXPORTS = [
  "ATTACHMENT_MODULE",
  "ATTACHMENT_SCHEMA_SQL",
  "ATTACHMENT_SCHEMA_STEPS",
  "ATTACHMENT_SCHEMA_VERSION",
  "ATTACHMENT_TABLES",
  "attachmentFileNames",
  "attachmentFiles",
  "attachmentSchemaVersion",
  "createAttachmentStore",
  "migrateAttachmentSchema",
];

const NODE_EXPORTS = [
  "backupAttachments",
  "copyStoredFiles",
  "createAttachmentService",
  "createFileStore",
  "createScanInbox",
  "relocateFilesFolder",
];

const ELECTRON_EXPORTS = [
  "chooseFolder",
  "chooseSavePath",
  "createAttachmentExtension",
  "createAttachmentPageService",
  "createNativeImageCodec",
  "pickFiles",
];

const REACT_EXPORTS = [
  "ATTACHMENT_PANEL_TEXTS",
  "AttachmentPanel",
  "AttachmentTextsProvider",
  "AttachmentViewer",
  "DocumentEditDialog",
  "ScanInboxDialog",
  "useAttachmentTexts",
  "useAttachments",
];

const TESTING_EXPORTS = ["createFakeImageCodec", "createMemoryAttachmentApi"];

describe("public surface", () => {
  test.each([
    ["@handijitcom/domain-attachment", pure, PURE_EXPORTS],
    ["/sqlite", sqlite, SQLITE_EXPORTS],
    ["/node", node, NODE_EXPORTS],
    ["/electron", electron, ELECTRON_EXPORTS],
    ["/react", react, REACT_EXPORTS],
    ["/testing", testing, TESTING_EXPORTS],
  ] as const)("%s should export exactly its names", (_entry, module, names) => {
    expect(Object.keys(module).sort()).toEqual([...names].sort());
  });

  test("should keep its schema steps and the attachment_ tables", () => {
    expect(sqlite.ATTACHMENT_SCHEMA_VERSION).toBe(2);
    expect(sqlite.ATTACHMENT_SCHEMA_STEPS).toEqual([
      sqlite.ATTACHMENT_SCHEMA_SQL,
      "ALTER TABLE attachment_document ADD COLUMN taken_on TEXT;",
    ]);
    expect(
      Object.values(sqlite.ATTACHMENT_TABLES).map((table) => table.name)
    ).toEqual([
      "attachment_file",
      "attachment_document",
      "attachment_version",
      "attachment_file_search_row",
      "attachment_schema",
    ]);
    expect(pure.ATTACHMENT_MODULE_ID).toBe("attachment");
  });

  test("should brand the ids by entity and answer the contract's refusal codes", () => {
    expectTypeOf<DocumentId>().toEqualTypeOf<Id<"attachment.document">>();
    expectTypeOf<VersionId>().toEqualTypeOf<Id<"attachment.version">>();
    expectTypeOf<AttachmentErrorCode>().toEqualTypeOf<
      | "INVALID"
      | "NOT_FOUND"
      | "WRONG_STATUS"
      | "BLOCKED"
      | "LIMIT_REACHED"
      | "CONFLICT"
    >();
  });
});
