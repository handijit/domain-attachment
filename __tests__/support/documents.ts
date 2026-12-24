import type {
  AttachmentDocument,
  AttachmentVersion,
  DocumentId,
  VersionId,
} from "../../lib/index";
import { uid } from "./ids";

const CREATED = "2026-11-12T08:00:00.000Z";

/** A version as the records answer one, with `fields` laid over. */
const versionOf = (
  fields: Partial<AttachmentVersion> = {}
): AttachmentVersion => ({
  id: uid(900) as VersionId,
  documentId: uid(1) as DocumentId,
  no: 1,
  hash: "a".repeat(64),
  storedName: `${"a".repeat(64)}.jpg`,
  fileName: "foto.jpg",
  size: 1000,
  mime: "image/jpeg",
  extension: "jpg",
  kind: "image",
  width: null,
  height: null,
  thumbnail: null,
  note: "",
  source: "camera",
  capturedAt: null,
  createdAt: CREATED,
  createdBy: null,
  ...fields,
});

/** The file of a document that has one. */
const currentOf = (document: AttachmentDocument): AttachmentVersion => {
  if (document.current === null) throw new Error("the document has no file");
  return document.current;
};

/** A document as the records answer one, with `fields` laid over. */
const documentOf = (
  fields: Partial<AttachmentDocument> = {}
): AttachmentDocument => ({
  id: uid(1) as DocumentId,
  version: 1,
  entityType: "workorder.work_order",
  entityId: uid(500),
  title: "foto",
  category: "",
  note: "",
  locked: false,
  expiresOn: null,
  tag: "",
  angle: "",
  number: "",
  issuedOn: null,
  takenOn: null,
  registry: null,
  versionCount: 1,
  current: versionOf(),
  createdAt: CREATED,
  updatedAt: CREATED,
  createdBy: null,
  deletedAt: null,
  ...fields,
});

export { currentOf, documentOf, versionOf };
