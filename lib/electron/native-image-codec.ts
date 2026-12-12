import type { ImageCodec } from "@handijitcom/domain-attachment";

/** The part of Electron's `NativeImage` the codec uses. */
type NativeImageLike = {
  isEmpty: () => boolean;
  getSize: () => { width: number; height: number };
  resize: (options: {
    width?: number;
    height?: number;
    quality?: "good" | "better" | "best";
  }) => NativeImageLike;
  toJPEG: (quality: number) => Uint8Array;
};

/**
 * The part of Electron's `nativeImage` module the codec uses (pass `nativeImage` from
 * "electron"). Electron documents these at https://www.electronjs.org/docs/latest/api/native-image:
 * `createFromBuffer(buffer)`, `createFromPath(path)` and, on macOS and Windows only,
 * `createThumbnailFromPath(path, size)`, which asks the OS (Quick Look, the Windows shell) to
 * draw a thumbnail, PDFs included.
 */
type NativeImageModule = {
  createFromBuffer: (buffer: Uint8Array) => NativeImageLike;
  createFromPath: (path: string) => NativeImageLike;
  createThumbnailFromPath?: (
    path: string,
    size: { width: number; height: number }
  ) => Promise<NativeImageLike>;
};

type NativeImageCodecOptions = {
  /** `process.platform`: the OS thumbnailer is asked only on `darwin` and `win32`. */
  platform: string;
  /** A thumbnail's JPEG quality. Default 80. */
  thumbnailQuality?: number;
};

const OS_THUMBNAILS: ReadonlySet<string> = new Set(["darwin", "win32"]);

/** The image at most `maxSide` on its longest side (never enlarged). */
const fit = (image: NativeImageLike, maxSide: number): NativeImageLike => {
  const { width, height } = image.getSize();
  if (Math.max(width, height) <= maxSide) return image;
  return width >= height
    ? image.resize({ width: maxSide, quality: "best" })
    : image.resize({ height: maxSide, quality: "best" });
};

/**
 * The `ImageCodec` over Electron's `nativeImage` (main process). `nativeImage` decodes PNG and
 * JPEG everywhere, and more where the OS does (HEIC and TIFF on macOS); what it cannot decode
 * answers null, so such a file is stored as it is, without a size or a shrunk copy. Thumbnails
 * come from the OS thumbnailer on macOS and Windows (PDFs included), else from the image itself.
 */
const createNativeImageCodec = (
  nativeImage: NativeImageModule,
  { platform, thumbnailQuality = 80 }: NativeImageCodecOptions
): ImageCodec => {
  const decode = (bytes: Uint8Array): NativeImageLike | null => {
    try {
      const image = nativeImage.createFromBuffer(bytes);
      return image.isEmpty() ? null : image;
    } catch {
      return null;
    }
  };

  const fromOs = async (
    path: string,
    maxSide: number
  ): Promise<NativeImageLike | null> => {
    if (
      !OS_THUMBNAILS.has(platform) ||
      nativeImage.createThumbnailFromPath === undefined
    )
      return null;
    try {
      const image = await nativeImage.createThumbnailFromPath(path, {
        width: maxSide,
        height: maxSide,
      });
      return image.isEmpty() ? null : image;
    } catch {
      // No thumbnailer for this type (or the file is damaged): try the image itself.
      return null;
    }
  };

  return {
    inspect: (bytes) => decode(bytes)?.getSize() ?? null,
    toJpeg: (bytes, { maxSide, quality }) => {
      const image = decode(bytes);
      return image === null ? null : fit(image, maxSide).toJPEG(quality);
    },
    thumbnail: async (path, maxSide) => {
      let image = await fromOs(path, maxSide);
      if (image === null) {
        try {
          const own = nativeImage.createFromPath(path);
          image = own.isEmpty() ? null : own;
        } catch {
          image = null;
        }
      }
      if (image === null) return null;
      const bytes = fit(image, maxSide).toJPEG(thumbnailQuality);
      // An OS thumbnail carries the screen's scale (512 px for 256 on a Retina display): the
      // encoded pixels are measured again and brought down to the size asked for.
      const encoded = decode(bytes);
      return encoded !== null &&
        Math.max(encoded.getSize().width, encoded.getSize().height) > maxSide
        ? fit(encoded, maxSide).toJPEG(thumbnailQuality)
        : bytes;
    },
  };
};

export type { NativeImageCodecOptions, NativeImageLike, NativeImageModule };
export { createNativeImageCodec };
