import { describe, expect, test } from "vitest";

import type { AttachmentDocument, AttachOutcome } from "../../lib/index";
import {
  createFakeImageCodec,
  createMemoryAttachmentApi,
} from "../../lib/testing";
import { currentOf } from "../support/documents";
import { jpeg, pdf, text } from "../support/files";
import { entity, uid } from "../support/ids";

const order = entity(1);

const added = (
  outcome: AttachOutcome | null | undefined
): AttachmentDocument => {
  if (
    outcome === null ||
    outcome === undefined ||
    outcome.status === "rejected"
  )
    throw new Error(`not added: ${JSON.stringify(outcome)}`);
  return outcome.document;
};

describe("createMemoryAttachmentApi", () => {
  test("should attach as the module does: refusals, reuse, limits, labels", async () => {
    const api = createMemoryAttachmentApi({
      limits: {
        maxFileBytes: 100,
        maxDocumentsPerEntity: 3,
        allowedKinds: ["image", "pdf"],
      },
      now: () => Date.UTC(2026, 10, 12, 7),
    });
    const outcomes = await api.attachBytes({
      entity: order,
      files: [
        { name: "a.jpg", bytes: jpeg(1) },
        { name: "b.pdf", bytes: pdf(1) },
        { name: "a2.jpg", bytes: jpeg(1) },
        { name: "bos.pdf", bytes: new Uint8Array() },
        { name: "iri.pdf", bytes: pdf(2, 200) },
        { name: "x.exe", bytes: pdf(3) },
        { name: "x.txt", bytes: text("x") },
        { name: "x.qqq", bytes: text("x") },
      ],
      category: "foto",
      source: "camera",
      tag: "intake",
      angle: "ön",
    });
    expect(
      outcomes.map((outcome) =>
        outcome.status === "rejected" ? outcome.reason : outcome.status
      )
    ).toEqual([
      "added",
      "added",
      "existing",
      "emptyFile",
      "tooLarge",
      "blockedType",
      "typeNotAllowed",
      "typeNotAllowed",
    ]);
    expect(added(outcomes[0])).toMatchObject({
      category: "foto",
      tag: "intake",
      angle: "ön",
      title: "a",
      current: {
        source: "camera",
        kind: "image",
        createdAt: "2026-11-12T07:00:00.000Z",
      },
    });
    expect(added(outcomes[1]).current?.thumbnail).toBeNull();
    const [third] = await api.attachBytes({
      entity: order,
      files: [{ name: "c.pdf", bytes: pdf(4) }],
    });
    expect(added(third)).toMatchObject({ tag: "", angle: "" });
    // The same content on another record is stored once.
    const [elsewhere] = await api.attachBytes({
      entity: entity(2),
      files: [{ name: "c.pdf", bytes: pdf(4) }],
    });
    expect(elsewhere).toMatchObject({ status: "added", deduplicated: true });
    const [full] = await api.attachBytes({
      entity: order,
      files: [{ name: "d.pdf", bytes: pdf(5) }],
    });
    expect(full).toMatchObject({
      status: "rejected",
      code: "LIMIT_REACHED",
      reason: "tooMany",
    });
    expect(
      (await api.list(order)).map((document) => document.title)
    ).toHaveLength(3);
    expect(api.calls[0]?.[0]).toBe("attachBytes");
  });

  test("should keep versions, the lock, the bin and the optimistic lock", async () => {
    let picked = [{ name: "v2.pdf", bytes: pdf(2) }];
    const api = createMemoryAttachmentApi({ picks: () => picked });
    const document = added(
      (
        await api.attachBytes({
          entity: order,
          files: [{ name: "v1.pdf", bytes: pdf(1) }],
        })
      )[0]
    );
    const second = added(
      await api.pickVersion({
        documentId: document.id,
        version: document.version,
      })
    );
    expect(second).toMatchObject({
      version: 2,
      versionCount: 2,
      current: { no: 2 },
    });
    const third = added(
      await api.addVersionBytes({
        documentId: document.id,
        version: 2,
        file: { name: "v3.pdf", bytes: pdf(3) },
      })
    );
    expect(
      (await api.versions(document.id)).map((version) => version.no)
    ).toEqual([3, 2, 1]);
    const stale = await api.addVersionBytes({
      documentId: document.id,
      version: 1,
      file: { name: "x.pdf", bytes: pdf(9) },
    });
    expect(stale).toMatchObject({
      status: "rejected",
      code: "VERSION_CONFLICT",
      reason: "VERSION_CONFLICT",
    });
    picked = [];
    expect(
      await api.pickVersion({ documentId: document.id, version: third.version })
    ).toBeNull();
    const back = await api.setCurrentVersion({
      documentId: document.id,
      version: third.version,
      no: 1,
    });
    expect(back.current?.no).toBe(1);
    await expect(
      api.deleteVersion({
        documentId: document.id,
        version: back.version,
        no: 1,
      })
    ).rejects.toMatchObject({
      code: "BLOCKED",
      details: { reason: "currentVersion" },
    });
    const taken = await api.deleteVersion({
      documentId: document.id,
      version: back.version,
      no: 3,
    });
    expect(taken).toMatchObject({ version: back.version + 1, versionCount: 2 });
    // The removed number is never given again.
    const fourth = added(
      await api.addVersionBytes({
        documentId: document.id,
        version: taken.version,
        file: { name: "v4.pdf", bytes: pdf(4) },
      })
    );
    expect(fourth.current?.no).toBe(4);
    await expect(
      api.preview({ documentId: document.id, no: 3 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const edited = await api.update({
      documentId: document.id,
      version: fourth.version,
      patch: { title: "Ruhsat", expiresOn: "2027-01-01" },
    });
    expect(edited).toMatchObject({ title: "Ruhsat", expiresOn: "2027-01-01" });
    const kept = await api.update({
      documentId: document.id,
      version: edited.version,
      patch: { note: "n" },
    });
    expect(kept.expiresOn).toBe("2027-01-01");
    const locked = await api.setLocked({
      documentId: document.id,
      version: kept.version,
      locked: true,
    });
    await expect(
      api.update({
        documentId: document.id,
        version: locked.version,
        patch: {},
      })
    ).rejects.toMatchObject({
      code: "WRONG_STATUS",
      details: { reason: "locked" },
    });
    await expect(
      api.remove({ documentId: document.id, version: locked.version })
    ).rejects.toMatchObject({
      details: { reason: "locked" },
    });
    const open = await api.setLocked({
      documentId: document.id,
      version: locked.version,
      locked: false,
    });
    const removed = await api.remove({
      documentId: document.id,
      version: open.version,
    });
    expect(removed.deletedAt).not.toBeNull();
    expect(await api.remove({ documentId: document.id, version: 1 })).toEqual(
      removed
    );
    await expect(
      api.setLocked({
        documentId: document.id,
        version: removed.version,
        locked: true,
      })
    ).rejects.toMatchObject({
      details: { reason: "deleted" },
    });
    await expect(
      api.update({
        documentId: document.id,
        version: removed.version,
        patch: {},
      })
    ).rejects.toMatchObject({
      details: { reason: "deleted" },
    });
    expect(await api.list(order)).toEqual([]);
    const restored = await api.restore({
      documentId: document.id,
      version: removed.version,
    });
    expect(restored.deletedAt).toBeNull();
    expect(await api.restore({ documentId: document.id, version: 1 })).toEqual(
      restored
    );
    await expect(api.versions(uid(99))).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  test("should preview images, open and save copies, and pick files", async () => {
    const api = createMemoryAttachmentApi({
      picks: async () => [{ name: "s.jpg", bytes: jpeg(1) }],
    });
    const [scanned] = await api.pick({
      entity: order,
      purpose: "scan",
      tag: "after",
      angle: "arka",
      category: "k",
    });
    const image = added(scanned);
    expect(image).toMatchObject({
      tag: "after",
      angle: "arka",
      current: { source: "scan" },
    });
    const [picked] = await api.pick({ entity: entity(2) });
    expect(added(picked).current?.source).toBe("file");
    const preview = await api.preview({ documentId: image.id });
    expect(preview.image).toMatch(/^data:image\/jpeg;base64,/);
    expect(preview.thumbnail).toBe(preview.image);
    const [doc] = await api.attachBytes({
      entity: order,
      files: [{ name: "a.pdf", bytes: pdf(1) }],
    });
    expect(
      (await api.preview({ documentId: added(doc).id, no: 1 })).image
    ).toBeNull();
    expect(
      await api.thumbnails([
        currentOf(image).hash,
        currentOf(added(doc)).hash,
        "f".repeat(64),
      ])
    ).toEqual({
      [currentOf(image).hash]: preview.image,
      [currentOf(added(doc)).hash]: null,
      ["f".repeat(64)]: null,
    });
    await api.open({ documentId: image.id });
    expect(await api.saveAs({ documentId: image.id, no: 1 })).toBe(true);
    expect(api.opened).toEqual([image.id]);
    expect(api.saved).toEqual([image.id]);
  });

  test("should keep a scan inbox only when given one", async () => {
    expect(createMemoryAttachmentApi().scans).toBeUndefined();
    const api = createMemoryAttachmentApi({
      scans: [
        { name: "tarama.pdf", bytes: pdf(1) },
        { name: "bos.pdf", bytes: new Uint8Array() },
        { name: "garip.qqq", bytes: text("x") },
      ],
    });
    const scans = api.scans as NonNullable<typeof api.scans>;
    expect((await scans.list()).map((scan) => [scan.id, scan.kind])).toEqual([
      ["tarama.pdf", "pdf"],
      ["bos.pdf", "pdf"],
      ["garip.qqq", "image"],
    ]);
    const outcomes = await scans.attach({
      entity: order,
      ids: ["tarama.pdf", "bos.pdf"],
      tag: "intake",
    });
    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      "added",
      "rejected",
    ]);
    expect(added(outcomes[0]).current?.source).toBe("scan");
    await expect(
      scans.attach({ entity: order, ids: ["yok.pdf"] })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await scans.dismiss("bos.pdf");
    expect((await scans.list()).map((scan) => scan.id)).toEqual(["garip.qqq"]);
  });

  test("should answer a thumbnail only for a path it may draw", async () => {
    const codec = createFakeImageCodec({
      thumbnails: (path) => path.endsWith(".jpg"),
    });
    expect(await codec.thumbnail("/a.jpg", 10)).not.toBeNull();
    expect(await codec.thumbnail("/a.pdf", 10)).toBeNull();
    expect(codec.thumbnailCalls).toEqual(["/a.jpg", "/a.pdf"]);
    // An image smaller than asked is not enlarged.
    codec.register(jpeg(1), { width: 100, height: 50 });
    const same = codec.toJpeg(jpeg(1), { maxSide: 500, quality: 80 });
    expect(codec.inspect(same as Uint8Array)).toEqual({
      width: 100,
      height: 50,
    });
  });

  test("should write down a document without its file as the module does", async () => {
    const api = createMemoryAttachmentApi({
      limits: { maxDocumentsPerEntity: 1 },
    });
    const bare = await api.create({
      entity: order,
      title: "Ruhsat",
      category: "ruhsat",
    });
    expect(bare).toMatchObject({ category: "ruhsat", current: null });
    await expect(
      api.create({ entity: order, title: "x" })
    ).rejects.toMatchObject({ details: { reason: "tooMany" } });
    await expect(api.preview({ documentId: bare.id })).rejects.toMatchObject({
      details: { reason: "noFile" },
    });
    const filled = added(
      await api.addVersionBytes({
        documentId: bare.id,
        version: bare.version,
        file: { name: "a.pdf", bytes: pdf(1) },
      })
    );
    expect(filled.current?.no).toBe(1);
  });
});
