import { zonedTimeToInstant } from "@handijitcom/date";

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
const DATE_TIME_ORIGINAL = 0x9003;
const OFFSET_TIME_ORIGINAL = 0x9011;
const EXIF_IFD_POINTER = 0x8769;
const ASCII = 2;
const EXIF_DATE = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/;
const OFFSET = /^([+-])(0\d|1[0-4]):([0-5]\d)$/;
const DEFAULT_TIME_ZONE = "Europe/Istanbul";
// How far into a JPEG the APP1 segment is looked for (cameras put it first).
const SCAN_LIMIT = 256 * 1024;

type Reader = { u16: (at: number) => number; u32: (at: number) => number };

const readerOf = (view: DataView, little: boolean): Reader => ({
  u16: (at) => view.getUint16(at, little),
  u32: (at) => view.getUint32(at, little),
});

/** The ASCII value of a tag in one IFD, or null. Offsets are relative to the TIFF header. */
const asciiTag = (
  view: DataView,
  read: Reader,
  tiff: number,
  ifd: number,
  wanted: number
): string | null => {
  const count = read.u16(tiff + ifd);
  for (let i = 0; i < count; i += 1) {
    const entry = tiff + ifd + 2 + i * 12;
    if (read.u16(entry) !== wanted) continue;
    if (read.u16(entry + 2) !== ASCII) return null;
    const length = read.u32(entry + 4);
    const start = length <= 4 ? entry + 8 : tiff + read.u32(entry + 8);
    let text = "";
    for (let at = start; at < start + length && at < view.byteLength; at += 1) {
      const code = view.getUint8(at);
      if (code === 0) break;
      text += String.fromCharCode(code);
    }
    return text;
  }
  return null;
};

const pointerTag = (
  read: Reader,
  tiff: number,
  ifd: number,
  wanted: number
): number | null => {
  const count = read.u16(tiff + ifd);
  for (let i = 0; i < count; i += 1) {
    const entry = tiff + ifd + 2 + i * 12;
    if (read.u16(entry) === wanted) return read.u32(entry + 8);
  }
  return null;
};

const zones = new Set<string>();

/** Refuses an unknown IANA zone with a `RangeError` before any file is read. */
const checkZone = (timeZone: string): void => {
  if (zones.has(timeZone)) return;
  // Throws a RangeError for a name the time zone database does not know.
  new Intl.DateTimeFormat("en-US", { timeZone });
  zones.add(timeZone);
};

/**
 * The instant an EXIF date names, or null for one that is no real date and time. The calendar
 * date and the wall time are read by `@handijitcom/date` (the one owner of date arithmetic, data
 * contract §5.2): in the company's zone without an offset (a time the clocks skip moves forward
 * by the gap, one that happens twice is the first), at the camera's offset with one. The
 * seconds are added after, since zone offsets are whole minutes.
 */
const toInstant = (
  date: string,
  offset: string | null,
  timeZone: string
): string | null => {
  const match = EXIF_DATE.exec(date);
  if (match === null) return null;
  const [, year, month, day, hour, minute, second] = match as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (Number(second) > 59) return null;
  const offsetMatch = offset === null ? null : OFFSET.exec(offset.trim());
  let time: number;
  try {
    time = zonedTimeToInstant(`${year}-${month}-${day}`, `${hour}:${minute}`, {
      timeZone: offsetMatch === null ? timeZone : "UTC",
    });
  } catch {
    // Month 13, day 45, hour 25 or minute 61: no date (the zone was checked before).
    return null;
  }
  if (offsetMatch !== null)
    time -=
      (offsetMatch[1] === "-" ? -1 : 1) *
      (Number(offsetMatch[2]) * 60 + Number(offsetMatch[3])) *
      60_000;
  return new Date(time + Number(second) * 1000).toISOString();
};

/**
 * When a JPEG photo or scan was taken, as an ISO 8601 UTC instant: its EXIF `DateTimeOriginal`
 * with `OffsetTimeOriginal` when the camera wrote one; without it the wall-clock time is read in
 * the company's time zone (`timeZone`, default `Europe/Istanbul`; data contract §5.2). Null for
 * any other file, a photo without the tag, or damaged EXIF (it never throws for those). An
 * unknown time zone is a `RangeError`.
 */
const readExifDate = (
  bytes: Uint8Array,
  { timeZone = DEFAULT_TIME_ZONE }: { timeZone?: string } = {}
): string | null => {
  checkZone(timeZone);
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    let at = 2;
    while (at + 4 <= Math.min(view.byteLength, SCAN_LIMIT)) {
      if (view.getUint8(at) !== 0xff) return null;
      const marker = view.getUint8(at + 1);
      const length = view.getUint16(at + 2, false);
      if (
        marker === 0xe1 &&
        EXIF_HEADER.every(
          (byte, index) => view.getUint8(at + 4 + index) === byte
        )
      ) {
        const tiff = at + 10;
        const little = view.getUint16(tiff, false) === 0x4949;
        const read = readerOf(view, little);
        const ifd0 = read.u32(tiff + 4);
        const exif = pointerTag(read, tiff, ifd0, EXIF_IFD_POINTER);
        if (exif === null) return null;
        const date = asciiTag(view, read, tiff, exif, DATE_TIME_ORIGINAL);
        if (date === null) return null;
        return toInstant(
          date,
          asciiTag(view, read, tiff, exif, OFFSET_TIME_ORIGINAL),
          timeZone
        );
      }
      // Start of scan: the image data follows, no metadata after it.
      if (marker === 0xda) return null;
      at += 2 + length;
    }
    return null;
  } catch {
    // An offset past the end of a damaged file: no date, not a failure.
    return null;
  }
};

export { readExifDate };
