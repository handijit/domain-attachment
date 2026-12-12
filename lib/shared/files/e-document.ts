import { detectFileType } from "./file-types";

/**
 * The document type the local e-document archive files under (catalog Ç40): the XML and PDF of
 * an e-invoice, e-archive invoice or e-waybill `@handijitcom/connect-e-document` sent or received.
 */
const E_DOCUMENT_CATEGORY = "e-belge";

const ETTN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An e-document's ETTN (the UUID GİB knows it by) in upper case, or null for anything else. */
const parseEttn = (value: unknown): string | null =>
  typeof value === "string" && ETTN.test(value) ? value.toUpperCase() : null;

/** Whether bytes start as an XML document: a `<` after an optional UTF-8 BOM and white space. */
const looksLikeXml = (bytes: Uint8Array): boolean => {
  let at = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) at = 3;
  while (
    at < bytes.length &&
    (bytes[at] === 0x20 ||
      bytes[at] === 0x09 ||
      bytes[at] === 0x0a ||
      bytes[at] === 0x0d)
  )
    at += 1;
  return bytes[at] === 0x3c;
};

/** Whether bytes start with a PDF's signature (`%PDF-`). */
const looksLikePdf = (bytes: Uint8Array): boolean =>
  detectFileType(bytes.subarray(0, 32))?.extension === "pdf";

export { E_DOCUMENT_CATEGORY, looksLikePdf, looksLikeXml, parseEttn };
