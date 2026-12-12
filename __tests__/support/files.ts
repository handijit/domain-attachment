const encoder = new TextEncoder();

/** Bytes of `size` (at least the header) that start with `header`, different for each `seed`. */
const filled = (
  header: readonly number[],
  seed: number,
  size: number
): Uint8Array => {
  const bytes = new Uint8Array(Math.max(size, header.length + 8));
  bytes.set(header);
  for (let index = header.length; index < bytes.length; index += 1)
    bytes[index] = (seed * 31 + index * 7) % 251;
  return bytes;
};

/** A PDF's bytes (its signature and filler), different for each `seed`. */
const pdf = (seed: number, size = 64): Uint8Array =>
  filled([...encoder.encode("%PDF-1.7\n")], seed, size);

/** A JPEG's bytes (its signature and filler), different for each `seed`. */
const jpeg = (seed: number, size = 64): Uint8Array =>
  filled(
    [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46],
    seed,
    size
  );

/** A PNG's bytes (its signature and filler), different for each `seed`. */
const png = (seed: number, size = 64): Uint8Array =>
  filled([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], seed, size);

/** Text as UTF-8 bytes. */
const text = (value: string): Uint8Array => encoder.encode(value);

export { jpeg, pdf, png, text };
