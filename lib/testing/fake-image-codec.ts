import type { ImageCodec } from "@handijitcom/domain-attachment";

/** A picture the fake codec "decodes": the size it reports for bytes it was told about. */
type FakeImage = { width: number; height: number };

/** The fake codec, with what a test wants to look at. */
type FakeImageCodec = ImageCodec & {
  /** Tells the codec the size of an image (by its exact bytes). */
  register: (bytes: Uint8Array, size: FakeImage) => void;
  /** Paths it was asked to draw thumbnails of, in order. */
  readonly thumbnailCalls: string[];
};

const keyOf = (bytes: Uint8Array): string => bytes.join(",");

/**
 * A stand-in `ImageCodec` for tests of the service: it "decodes" only the bytes registered with
 * a size; `toJpeg` answers a smaller, deterministic JPEG-looking byte string when the image is
 * larger than asked (and registers its size); `thumbnail` answers a small JPEG-looking byte
 * string for any path, unless `thumbnails` says otherwise.
 */
const createFakeImageCodec = ({
  thumbnails = () => true,
}: {
  /** Whether a thumbnail can be drawn for a path; default always. */
  thumbnails?: (path: string) => boolean;
} = {}): FakeImageCodec => {
  const sizes = new Map<string, FakeImage>();
  const thumbnailCalls: string[] = [];
  const register = (bytes: Uint8Array, size: FakeImage): void => {
    sizes.set(keyOf(bytes), size);
  };
  return {
    register,
    thumbnailCalls,
    inspect: (bytes) => sizes.get(keyOf(bytes)) ?? null,
    toJpeg: (bytes, { maxSide, quality }) => {
      const size = sizes.get(keyOf(bytes));
      if (size === undefined) return null;
      const scale = Math.min(1, maxSide / Math.max(size.width, size.height));
      const width = Math.round(size.width * scale);
      const height = Math.round(size.height * scale);
      const shrunk = Uint8Array.from([
        0xff,
        0xd8,
        0xff,
        0xe0,
        width % 256,
        height % 256,
        quality,
      ]);
      register(shrunk, { width, height });
      return shrunk;
    },
    thumbnail: async (path) => {
      thumbnailCalls.push(path);
      return thumbnails(path)
        ? Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 1, 2, 3])
        : null;
    },
  };
};

export type { FakeImage, FakeImageCodec };
export { createFakeImageCodec };
