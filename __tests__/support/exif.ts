/**
 * A JPEG with an APP1 EXIF segment holding `DateTimeOriginal` (and `OffsetTimeOriginal` when
 * given), in either byte order; tags written inline (4 bytes or less) or at an offset. `exif:
 * false` leaves the EXIF pointer out; `segments` puts other segments before the APP1.
 */
const exifJpeg = ({
  date,
  offset,
  little = false,
  exif = true,
  dateType = 2,
  segments = [],
}: {
  date?: string;
  offset?: string;
  little?: boolean;
  exif?: boolean;
  dateType?: number;
  segments?: number[][];
}): Uint8Array => {
  const tiff: number[] = [];
  const u16 = (value: number): number[] =>
    little ? [value & 255, value >> 8] : [value >> 8, value & 255];
  const u32 = (value: number): number[] =>
    little
      ? [value & 255, (value >> 8) & 255, (value >> 16) & 255, value >>> 24]
      : [value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255];
  const ascii = (text: string): number[] => [
    ...[...text].map((c) => c.charCodeAt(0)),
    0,
  ];
  // Header, IFD0 at 8 with one entry: the EXIF pointer (or another tag).
  tiff.push(...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8));
  tiff.push(...u16(1), ...u16(exif ? 0x8769 : 0x0110), ...u16(4), ...u32(1));
  tiff.push(...u32(26), ...u32(0));
  // The EXIF IFD at 26: an unrelated tag first, then the date and the offset.
  const tags: [number, string][] = [[0x9000, "0231"]];
  if (date !== undefined) tags.push([0x9003, date]);
  if (offset !== undefined) tags.push([0x9011, offset]);
  const dataStart = 26 + 2 + tags.length * 12 + 4;
  const data: number[] = [];
  tiff.push(...u16(tags.length));
  for (const [tag, value] of tags) {
    const bytes = ascii(value);
    const type = tag === 0x9003 ? dateType : 2;
    tiff.push(...u16(tag), ...u16(type), ...u32(bytes.length));
    if (bytes.length <= 4)
      tiff.push(...bytes, ...new Array<number>(4 - bytes.length).fill(0));
    else {
      tiff.push(...u32(dataStart + data.length));
      data.push(...bytes);
    }
  }
  tiff.push(...u32(0), ...data);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const length = app1.length + 2;
  return Uint8Array.from([
    0xff,
    0xd8,
    ...segments.flat(),
    0xff,
    0xe1,
    length >> 8,
    length & 255,
    ...app1,
    0xff,
    0xda,
    0,
    2,
  ]);
};

export { exifJpeg };
