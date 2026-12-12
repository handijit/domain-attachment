/**
 * The image work the module leaves to the platform: Electron's `nativeImage` in a program
 * (`createNativeImageCodec`), a stand-in in tests. Every method answers null for what it cannot
 * do instead of throwing, so a missing codec feature only means a missing thumbnail.
 */
type ImageCodec = {
  /** An image's size in pixels, or null when the bytes cannot be decoded. */
  inspect: (bytes: Uint8Array) => {
    width: number;
    height: number;
  } | null;
  /** The image re-encoded as JPEG with its longest side at most `maxSide`; null if undecodable. */
  toJpeg: (
    bytes: Uint8Array,
    options: {
      maxSide: number;
      quality: number;
    }
  ) => Uint8Array | null;
  /** A JPEG thumbnail of a file on disk (an image; a PDF where the OS draws one), or null. */
  thumbnail: (path: string, maxSide: number) => Promise<Uint8Array | null>;
};

export type { ImageCodec };
