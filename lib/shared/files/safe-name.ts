// What a file name may not hold on Windows or macOS: separators, the characters Windows
// reserves, control characters and the invisible marks that reorder text (a name like
// "fatura‮fdp.exe" displays as "fatura.exe.pdf").
/* eslint-disable no-control-regex -- control characters are exactly what is removed */
const UNSAFE_CHARACTERS =
  /[\u0000-\u001f\u007f<>:"/\\|?*\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
/* eslint-enable no-control-regex */
const SPACES = /\s+/g;
const EDGE_DOTS_AND_SPACES = /^[\s.]+|[\s.]+$/g;
// Names Windows keeps for devices, with or without an extension (`CON.txt` cannot be created).
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

/** The longest name `safeFileName` returns, in characters (Windows paths stay well short). */
const MAX_NAME_LENGTH = 120;

/** A name split at its last dot; `extension` is "" when there is none. */
const splitFileName = (
  fileName: string
): { base: string; extension: string } => {
  const dot = fileName.lastIndexOf(".");
  return dot <= 0 || dot === fileName.length - 1
    ? { base: fileName, extension: "" }
    : { base: fileName.slice(0, dot), extension: fileName.slice(dot + 1) };
};

/**
 * A file name that is safe to show, to write into any folder on Windows and macOS and to put in
 * a zip: no folders (`../`), no reserved or invisible characters, no device names, no leading or
 * trailing dots and spaces, at most 120 characters with the extension kept. Turkish letters are
 * kept. A name with nothing left, or a device name, becomes `fallback` (default `belge`, which
 * must itself be safe) with the extension kept.
 */
const safeFileName = (fileName: string, fallback = "belge"): string => {
  // Only the last part of a path is a name: "C:\\Users\\a\\fatura.pdf" is "fatura.pdf".
  const last = fileName.split(/[\\/]/).at(-1) as string;
  const cleaned = last
    .normalize("NFC")
    .replace(UNSAFE_CHARACTERS, " ")
    .replace(SPACES, " ")
    .replace(EDGE_DOTS_AND_SPACES, "");
  const { base, extension } = splitFileName(cleaned);
  const tail = extension === "" ? "" : `.${extension.slice(0, 16)}`;
  const room = MAX_NAME_LENGTH - tail.length;
  const shortBase = [...base].slice(0, room).join("").trimEnd();
  const name = `${shortBase}${tail}`;
  return shortBase === "" || RESERVED.test(name) ? `${fallback}${tail}` : name;
};

/** A title made from a file name: the safe name without its extension. */
const titleFromFileName = (fileName: string): string =>
  splitFileName(safeFileName(fileName)).base;

/**
 * The key two names collide under in one folder on any of the computers the programs run on:
 * NTFS upper-cases by its table (`i` and `ı` both become `I`), APFS folds case without a locale
 * and both treat composed and decomposed letters alike. So the key is the NFC name upper-cased
 * without a locale, with `İ` taken as `I` too: names that may collide anywhere share a key. A
 * Turkish lower-casing (`I` → `ı`) would keep "INVOICE.pdf" and "invoice.pdf" apart, and the
 * second copy would overwrite the first.
 */
const fileNameKey = (fileName: string): string =>
  fileName.normalize("NFC").toUpperCase().replaceAll("İ", "I");

/**
 * Names that do not collide in one folder, comparing as Windows and macOS do (`fileNameKey`):
 * the second "Fatura.pdf" becomes "Fatura (2).pdf", "INVOICE.pdf" after "invoice.pdf" becomes
 * "INVOICE (2).pdf". The input is not changed.
 */
const uniqueFileNames = (fileNames: readonly string[]): string[] => {
  const taken = new Set<string>();
  return fileNames.map((fileName) => {
    const { base, extension } = splitFileName(fileName);
    const tail = extension === "" ? "" : `.${extension}`;
    let candidate = fileName;
    for (let copy = 2; taken.has(fileNameKey(candidate)); copy += 1)
      candidate = `${base} (${String(copy)})${tail}`;
    taken.add(fileNameKey(candidate));
    return candidate;
  });
};

/** A name with its extension replaced (or added) by `extension`. */
const withExtension = (fileName: string, extension: string): string => {
  const { base, extension: current } = splitFileName(fileName);
  return current.toLowerCase() === extension
    ? fileName
    : `${base}.${extension}`;
};

export {
  fileNameKey,
  MAX_NAME_LENGTH,
  safeFileName,
  splitFileName,
  titleFromFileName,
  uniqueFileNames,
  withExtension,
};
