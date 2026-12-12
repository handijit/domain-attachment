import { describe, expect, test, vi } from "vitest";

import {
  chooseFolder,
  createNativeImageCodec,
  pickFiles,
} from "../../lib/electron";
import type { DialogModule, NativeImageLike } from "../../lib/electron";

/** A stand-in NativeImage of a size; its JPEG is `w,h` as bytes, so it can be decoded again. */
const image = (
  width: number,
  height: number,
  empty = false
): NativeImageLike => ({
  isEmpty: () => empty,
  getSize: () => ({ width, height }),
  resize: ({ width: w, height: h }) =>
    w === undefined
      ? image(Math.round((width * (h as number)) / height), h as number)
      : image(w, Math.round((height * w) / width)),
  toJPEG: () =>
    Uint8Array.from([width >> 8, width & 255, height >> 8, height & 255]),
});

const decodeJpeg = (bytes: Uint8Array): NativeImageLike =>
  bytes.length === 4
    ? image(
        ((bytes[0] as number) << 8) | (bytes[1] as number),
        ((bytes[2] as number) << 8) | (bytes[3] as number)
      )
    : image(0, 0, true);

const sizeOf = (bytes: Uint8Array | null): string =>
  bytes === null
    ? "none"
    : `${String(decodeJpeg(bytes).getSize().width)}x${String(decodeJpeg(bytes).getSize().height)}`;

describe("createNativeImageCodec", () => {
  test("should read sizes and shrink to the longest side, never enlarging", () => {
    const nativeImage = {
      createFromBuffer: vi.fn((bytes: Uint8Array) => {
        if (bytes[0] === 0) throw new Error("bozuk");
        return bytes.length === 4
          ? decodeJpeg(bytes)
          : image(4000, 3000, bytes[0] === 9);
      }),
      createFromPath: vi.fn(() => image(0, 0, true)),
    };
    const codec = createNativeImageCodec(nativeImage, { platform: "linux" });
    expect(codec.inspect(Uint8Array.from([1, 2, 3]))).toEqual({
      width: 4000,
      height: 3000,
    });
    expect(codec.inspect(Uint8Array.from([9, 2, 3]))).toBeNull();
    expect(codec.inspect(Uint8Array.from([0]))).toBeNull();
    expect(
      sizeOf(
        codec.toJpeg(Uint8Array.from([1, 2, 3]), { maxSide: 1920, quality: 85 })
      )
    ).toBe("1920x1440");
    expect(
      codec.toJpeg(Uint8Array.from([0]), { maxSide: 1920, quality: 85 })
    ).toBeNull();
    // A portrait photo is fitted by its height; a small one is kept.
    nativeImage.createFromBuffer.mockReturnValueOnce(image(1000, 2000));
    expect(
      sizeOf(codec.toJpeg(Uint8Array.from([1]), { maxSide: 500, quality: 85 }))
    ).toBe("250x500");
    nativeImage.createFromBuffer.mockReturnValueOnce(image(100, 50));
    expect(
      sizeOf(codec.toJpeg(Uint8Array.from([1]), { maxSide: 500, quality: 85 }))
    ).toBe("100x50");
  });

  test("should ask the OS for a thumbnail on macOS and Windows, else draw the image", async () => {
    const createThumbnailFromPath = vi.fn(async () => image(640, 480));
    const nativeImage = {
      createFromBuffer: decodeJpeg,
      createFromPath: vi.fn(() => image(2000, 1000)),
      createThumbnailFromPath,
    };
    const mac = createNativeImageCodec(nativeImage, {
      platform: "darwin",
      thumbnailQuality: 70,
    });
    // A Retina thumbnail at twice the size is brought down to the size asked for.
    expect(sizeOf(await mac.thumbnail("/a.pdf", 320))).toBe("320x240");
    expect(createThumbnailFromPath).toHaveBeenCalledWith("/a.pdf", {
      width: 320,
      height: 320,
    });
    // A Retina thumbnail reports its size in points but encodes twice the pixels.
    const retina: NativeImageLike = {
      ...image(320, 240),
      resize: () => retina,
      toJPEG: () => Uint8Array.from([640 >> 8, 640 & 255, 480 >> 8, 480 & 255]),
    };
    createThumbnailFromPath.mockResolvedValueOnce(retina);
    expect(sizeOf(await mac.thumbnail("/c.pdf", 320))).toBe("320x240");
    // One already small enough is kept as the OS drew it.
    createThumbnailFromPath.mockResolvedValueOnce(image(200, 100));
    expect(sizeOf(await mac.thumbnail("/b.pdf", 320))).toBe("200x100");
    // No OS thumbnail (empty, or a failure): the image itself.
    createThumbnailFromPath.mockResolvedValueOnce(image(0, 0, true));
    expect(sizeOf(await mac.thumbnail("/a.jpg", 256))).toBe("256x128");
    createThumbnailFromPath.mockRejectedValueOnce(new Error("no thumbnailer"));
    expect(sizeOf(await mac.thumbnail("/a.jpg", 256))).toBe("256x128");
    const linux = createNativeImageCodec(nativeImage, { platform: "linux" });
    expect(sizeOf(await linux.thumbnail("/a.jpg", 4000))).toBe("2000x1000");
    expect(createThumbnailFromPath).toHaveBeenCalledTimes(5);
    // Nothing to draw: an empty image, or one that cannot be read.
    nativeImage.createFromPath.mockReturnValueOnce(image(0, 0, true));
    expect(await linux.thumbnail("/a.doc", 256)).toBeNull();
    nativeImage.createFromPath.mockImplementationOnce(() => {
      throw new Error("yok");
    });
    expect(await linux.thumbnail("/a.doc", 256)).toBeNull();
    // A JPEG the codec cannot decode again is answered as it is.
    const opaque = createNativeImageCodec(
      {
        createFromBuffer: () => image(0, 0, true),
        createFromPath: () => image(100, 100),
      },
      { platform: "win32" }
    );
    expect(await opaque.thumbnail("/a.jpg", 256)).toEqual(
      Uint8Array.from([0, 100, 0, 100])
    );
  });
});

describe("file dialogs", () => {
  const dialogOf = (filePaths: string[], canceled = false) =>
    ({
      showOpenDialog: vi.fn<DialogModule<string>["showOpenDialog"]>(
        async () => ({ canceled, filePaths })
      ),
      showSaveDialog: vi.fn<DialogModule<string>["showSaveDialog"]>(
        async () => ({ canceled })
      ),
    }) satisfies DialogModule<string>;

  test("should offer the kinds a purpose needs, all kinds when none of them is allowed", async () => {
    const dialog = dialogOf(["/a.pdf"]);
    expect(
      await pickFiles(dialog, "w", {
        purpose: "photo",
        multiple: false,
        kinds: ["pdf"],
        defaultPath: "/belgeler",
      })
    ).toEqual(["/a.pdf"]);
    const options = dialog.showOpenDialog.mock.calls[0]?.[1];
    expect(options).toMatchObject({
      title: "Eklenecek fotoğrafları seçin",
      defaultPath: "/belgeler",
      properties: ["openFile"],
      filters: [{ extensions: ["pdf"] }, { extensions: ["*"] }],
    });
    await pickFiles(dialog, "w", {
      purpose: "scan",
      kinds: ["image", "pdf", "text"],
    });
    expect(
      dialog.showOpenDialog.mock.calls[1]?.[1]?.filters?.[0]?.extensions
    ).not.toContain("txt");
    await pickFiles(dialog, "w", { purpose: "version", kinds: ["text"] });
    expect(dialog.showOpenDialog.mock.calls[2]?.[1]?.title).toBe(
      "Yeni sürümün dosyasını seçin"
    );
  });

  test("should ask for a folder, null when cancelled or nothing came back", async () => {
    expect(await chooseFolder(dialogOf(["/disari"]), "w")).toBe("/disari");
    expect(
      await chooseFolder(dialogOf([], true), "w", {
        texts: { dialogs: { exportButton: "Seç" } },
      })
    ).toBeNull();
    expect(await chooseFolder(dialogOf([]), "w")).toBeNull();
  });
});
