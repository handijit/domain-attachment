import { isCalendarDate, isId, isInstant } from "@handijitcom/data";

import type {
  DocumentPatch,
  DocumentRef,
  EntityRef,
} from "../../types/document";

// `<short name>.<entity>` (data contract §3.2): `workorder.work_order`, `party.account`.
const ENTITY_TYPE = /^[a-z][a-z0-9]{1,19}\.[a-z][a-z0-9_]{0,39}$/;
// eslint-disable-next-line no-control-regex -- control characters are exactly what is removed
const CONTROL_ALL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

// A tag code: `intake`, `before`, a program's own `paint_check`.
const TAG = /^[a-z][a-z0-9_]{0,31}$/;

/** The longest title, category and note, in characters. */
const MAX_TITLE = 200;
const MAX_CATEGORY = 60;
const MAX_NOTE = 2000;
/** The longest angle and document number, in characters. */
const MAX_ANGLE = 40;
const MAX_NUMBER = 60;

const describe = (value: unknown): string => {
  if (typeof value === "string") return JSON.stringify(value.slice(0, 60));
  if (value === null || typeof value !== "object") return String(value);
  return Array.isArray(value) ? "an array" : "an object";
};

const fail = (where: string, expected: string, value: unknown): never => {
  throw new TypeError(
    `${where}: expected ${expected}, received ${describe(value)}`
  );
};

/** A version number within a document, or a lock version: a positive safe integer. */
const parseNo = (value: unknown, where: string): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : fail(where, "a positive integer", value);

/** A record's id: a UUIDv7 (`data.newId()`). */
const parseId = (value: unknown, where: string): string =>
  isId(value) ? value : fail(where, "a UUIDv7", value);

/** A record type, `<short name>.<entity>` (`workorder.work_order`, `party.account`). */
const parseEntityType = (value: unknown, where: string): string =>
  typeof value === "string" && ENTITY_TYPE.test(value)
    ? value
    : fail(where, "<short name>.<entity>, such as workorder.work_order", value);

/** A record reference: its namespaced type and its UUIDv7. */
const parseEntity = (value: unknown, where: string): EntityRef => {
  if (typeof value !== "object" || value === null)
    return fail(where, "an entity { type, id }", value);
  const { type, id } = value as Partial<EntityRef>;
  return {
    type: parseEntityType(type, `${where}.type`),
    id: parseId(id, `${where}.id`),
  };
};

/** A document named for a change: its id and the version the caller read. */
const parseRef = (value: unknown, where: string): DocumentRef => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return fail(where, "{ documentId, version }", value);
  const input = value as Partial<DocumentRef>;
  return {
    documentId: parseId(input.documentId, `${where}.documentId`),
    version: parseNo(input.version, `${where}.version`),
  };
};

/** A text field: control characters (but line breaks and tabs) removed, trimmed, length capped. */
const parseText = (
  value: unknown,
  where: string,
  { max, required = false }: { max: number; required?: boolean }
): string => {
  if (typeof value !== "string") return fail(where, "text", value);
  const text = value.replace(CONTROL_ALL, "").trim();
  if (required && text === "")
    return fail(where, "text that is not empty", value);
  if ([...text].length > max)
    return fail(where, `at most ${String(max)} characters`, value);
  return text;
};

/** A tag code (lower-case letters, digits and `_`, at most 32, starting with a letter) or "". */
const parseTag = (value: unknown, where: string): string =>
  value === "" || (typeof value === "string" && TAG.test(value))
    ? value
    : fail(where, 'a tag code such as "intake", or ""', value);

/** A calendar day `YYYY-MM-DD` that exists (data's `isCalendarDate`), or null. */
const parseDay = (value: unknown, where: string): string | null => {
  if (value === null) return null;
  return isCalendarDate(value)
    ? value
    : fail(where, "a day YYYY-MM-DD or null", value);
};

/** An ISO 8601 UTC instant (`2026-11-12T07:05:31.123Z`, data's `isInstant`). */
const parseInstant = (value: unknown, where: string): string =>
  isInstant(value) ? value : fail(where, "an ISO 8601 UTC instant", value);

/** A patch of a document's fields: only the fields given, each checked. */
const parsePatch = (value: unknown, where: string): DocumentPatch => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return fail(where, "an object", value);
  const input = value as Record<string, unknown>;
  const patch: DocumentPatch = {};
  if (input.title !== undefined)
    patch.title = parseText(input.title, `${where}.title`, {
      max: MAX_TITLE,
      required: true,
    });
  if (input.category !== undefined)
    patch.category = parseText(input.category, `${where}.category`, {
      max: MAX_CATEGORY,
    });
  if (input.note !== undefined)
    patch.note = parseText(input.note, `${where}.note`, { max: MAX_NOTE });
  if (input.expiresOn !== undefined)
    patch.expiresOn = parseDay(input.expiresOn, `${where}.expiresOn`);
  if (input.tag !== undefined) patch.tag = parseTag(input.tag, `${where}.tag`);
  if (input.angle !== undefined)
    patch.angle = parseText(input.angle, `${where}.angle`, { max: MAX_ANGLE });
  if (input.number !== undefined)
    patch.number = parseText(input.number, `${where}.number`, {
      max: MAX_NUMBER,
    });
  if (input.issuedOn !== undefined)
    patch.issuedOn = parseDay(input.issuedOn, `${where}.issuedOn`);
  if (input.takenOn !== undefined)
    patch.takenOn = parseDay(input.takenOn, `${where}.takenOn`);
  return patch;
};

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
};
