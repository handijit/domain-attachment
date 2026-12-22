import { DataError } from "@handijitcom/data";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { AttachmentDocument, AttachOutcome } from "../../lib/index";
import {
  ATTACHMENT_PANEL_TEXTS,
  AttachmentViewer,
  DocumentEditDialog,
  ScanInboxDialog,
} from "../../lib/react";
import { createMemoryAttachmentApi } from "../../lib/testing";
import { documentOf } from "../support/documents";
import { violationsInBothThemes } from "../support/dom";
import { jpeg, pdf, text } from "../support/files";
import { entity } from "../support/ids";

const V = ATTACHMENT_PANEL_TEXTS.viewer;
const E = ATTACHMENT_PANEL_TEXTS.edit;
const S = ATTACHMENT_PANEL_TEXTS.scans;
const P = ATTACHMENT_PANEL_TEXTS.panel;
const order = entity(1);

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let round = 0; round < 5; round += 1) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const documentsOf = (outcomes: AttachOutcome[]): AttachmentDocument[] =>
  outcomes.map(
    (outcome) => (outcome as { document: AttachmentDocument }).document
  );

describe("AttachmentViewer", () => {
  test("should show an image, zoom and turn it, step through documents and pass axe", async () => {
    const api = createMemoryAttachmentApi();
    const documents = documentsOf(
      await api.attachBytes({
        entity: order,
        files: [
          { name: "on.jpg", bytes: jpeg(1) },
          { name: "rapor.pdf", bytes: pdf(2) },
          { name: "not.txt", bytes: text("not") },
        ],
      })
    );
    const [photo, report, note] = documents as [
      AttachmentDocument,
      AttachmentDocument,
      AttachmentDocument,
    ];
    const noted = {
      ...note,
      note: "Müşteri notu",
      category: "not",
      current: {
        ...note.current,
        width: 10,
        height: 20,
        capturedAt: "2026-11-12T07:00:00.000Z",
      },
    };
    const onClose = vi.fn();
    // The third document's versions are not known: its current one is shown.
    const versions = api.versions.bind(api);
    vi.spyOn(api, "versions").mockImplementation(async (id) =>
      id === note.id ? [] : versions(id)
    );
    render(
      <AttachmentViewer
        api={api}
        documents={[photo, report, noted]}
        documentId={photo.id}
        timeZone="Europe/Istanbul"
        onClose={onClose}
      />
    );
    const viewer = screen.getByTestId("attachment-viewer");
    expect(within(viewer).getByText(V.loading)).toBeTruthy();
    await flush();
    const image = viewer.querySelector(
      ".hd-attachment-viewer__image"
    ) as HTMLImageElement;
    expect(image.src).toMatch(/^data:image\/jpeg/);
    expect(await violationsInBothThemes()).toEqual([]);
    fireEvent.click(within(viewer).getByRole("button", { name: V.zoomActual }));
    expect(
      within(viewer)
        .getByRole("button", { name: V.zoomFit })
        .getAttribute("aria-pressed")
    ).toBe("true");
    fireEvent.click(within(viewer).getByRole("button", { name: V.rotate }));
    expect(image.getAttribute("data-rotation")).toBe("90");
    expect(
      (
        within(viewer).getByRole("button", {
          name: V.previous,
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    // Other keys do nothing; → and ← step.
    const stage = viewer.querySelector(".hd-attachment-viewer") as HTMLElement;
    fireEvent.keyDown(stage, { key: "Enter" });
    fireEvent.keyDown(stage, { key: "ArrowLeft" });
    fireEvent.keyDown(stage, { key: "ArrowRight" });
    await flush();
    expect(within(viewer).getByText(V.noPreview)).toBeTruthy();
    expect(within(viewer).queryByRole("button", { name: V.rotate })).toBeNull();
    fireEvent.click(within(viewer).getByRole("button", { name: V.next }));
    await flush();
    expect(within(viewer).getByText("Müşteri notu")).toBeTruthy();
    expect(within(viewer).getByText("10 × 20")).toBeTruthy();
    expect(within(viewer).getByText(V.capturedAt)).toBeTruthy();
    expect(
      (
        within(viewer).getByRole("button", {
          name: V.next,
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.keyDown(stage, { key: "ArrowRight" });
    fireEvent.click(within(viewer).getByRole("button", { name: V.previous }));
    await flush();
    fireEvent.click(within(viewer).getByRole("button", { name: P.saveAs }));
    fireEvent.click(
      within(viewer).getByRole("button", { name: P.openExternal })
    );
    await flush();
    expect(api.saved).toEqual([report.id]);
    expect(api.opened).toEqual([report.id]);
  });

  test("should list versions, show an older one, make it current, delete one and add one", async () => {
    let picks = [{ name: "v3.pdf", bytes: pdf(3) }];
    const api = createMemoryAttachmentApi({ picks: () => picks });
    let [document] = documentsOf(
      await api.attachBytes({
        entity: order,
        files: [{ name: "v1.jpg", bytes: jpeg(1) }],
      })
    ) as [AttachmentDocument];
    document = (
      (await api.addVersionBytes({
        documentId: document.id,
        version: document.version,
        file: { name: "v2.pdf", bytes: pdf(2) },
      })) as { document: AttachmentDocument }
    ).document;
    const onChanged = vi.fn();
    const onVersionAdded = vi.fn();
    const view = render(
      <AttachmentViewer
        api={api}
        documents={[document]}
        documentId={document.id}
        onClose={() => undefined}
        onChanged={onChanged}
        onVersionAdded={onVersionAdded}
      />
    );
    await flush();
    const viewer = screen.getByTestId("attachment-viewer");
    expect(within(viewer).getByText(V.current)).toBeTruthy();
    // The older version is shown, then the current one again.
    fireEvent.click(
      within(viewer).getByRole("button", { name: /^1\. sürüm(?!ü)/ })
    );
    await flush();
    expect(viewer.querySelector(".hd-attachment-viewer__image")).not.toBeNull();
    fireEvent.click(
      within(viewer).getByRole("button", { name: /^2\. sürüm(?!ü)/ })
    );
    await flush();
    expect(viewer.querySelector(".hd-attachment-viewer__image")).toBeNull();
    fireEvent.click(within(viewer).getByRole("button", { name: V.newVersion }));
    // The file is hashed off the page's own turn.
    await waitFor(() => {
      expect(onVersionAdded).toHaveBeenCalledWith(
        expect.objectContaining({ status: "added" })
      );
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
    picks = [];
    fireEvent.click(within(viewer).getByRole("button", { name: V.newVersion }));
    await flush();
    expect(onVersionAdded).toHaveBeenCalledTimes(1);
    // The list in hand is stale: a refusal shows in the viewer.
    fireEvent.click(
      within(viewer).getByRole("button", { name: V.makeCurrent })
    );
    await flush();
    expect(within(viewer).getByText(P.failed)).toBeTruthy();
    // With the fresh document the actions work.
    const fresh = await api.setCurrentVersion({
      documentId: document.id,
      version: (await api.list(order))[0]?.version as number,
      no: 2,
    });
    view.rerender(
      <AttachmentViewer
        api={api}
        documents={[fresh]}
        documentId={fresh.id}
        onClose={() => undefined}
        onChanged={onChanged}
      />
    );
    await flush();
    fireEvent.click(
      within(viewer).getByRole("button", { name: V.deleteVersion(1) })
    );
    await flush();
    expect(within(viewer).queryByText(P.failed)).toBeNull();
    expect(onChanged).toHaveBeenCalledTimes(3);
  });

  test("should tell a preview that failed, keep a locked document's versions read-only and show nothing for an unknown id", async () => {
    const api = createMemoryAttachmentApi();
    const [document] = documentsOf(
      await api.attachBytes({
        entity: order,
        files: [{ name: "a.pdf", bytes: pdf(1) }],
      })
    ) as [AttachmentDocument];
    vi.spyOn(api, "preview")
      .mockRejectedValueOnce(new DataError("Dosya bulunamadı.", "NOT_FOUND"))
      .mockRejectedValueOnce(new Error("x"));
    vi.spyOn(api, "versions").mockRejectedValueOnce(new Error("x"));
    vi.spyOn(api, "open")
      .mockRejectedValueOnce(new Error("x"))
      .mockRejectedValueOnce(new DataError("Açılamadı.", "NOT_FOUND"));
    const locked = { ...document, locked: true };
    const second = documentOf({ id: entity(77).id as never, title: "ikinci" });
    const view = render(
      <AttachmentViewer
        api={api}
        documents={[locked, second]}
        documentId={document.id}
        onClose={() => undefined}
      />
    );
    await flush();
    const viewer = screen.getByTestId("attachment-viewer");
    expect(within(viewer).getByText("Dosya bulunamadı.")).toBeTruthy();
    expect(
      (
        within(viewer).getByRole("button", {
          name: V.newVersion,
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.click(
      within(viewer).getByRole("button", { name: P.openExternal })
    );
    await flush();
    expect(within(viewer).getAllByText(P.unexpected).length).toBeGreaterThan(0);
    fireEvent.click(within(viewer).getByRole("button", { name: V.next }));
    await flush();
    expect(within(viewer).getByText(P.unexpected)).toBeTruthy();
    fireEvent.click(within(viewer).getByRole("button", { name: V.previous }));
    await flush();
    fireEvent.click(
      within(viewer).getByRole("button", { name: P.openExternal })
    );
    await flush();
    expect(within(viewer).getByText("Açılamadı.")).toBeTruthy();
    view.rerender(
      <AttachmentViewer
        api={api}
        documents={[]}
        documentId={document.id}
        onClose={() => undefined}
      />
    );
    expect(screen.queryByTestId("attachment-viewer")).toBeNull();
    // A preview answered after the viewer closed is dropped.
    let late: () => void = () => undefined;
    vi.spyOn(api, "preview").mockImplementationOnce(
      async () =>
        new Promise((_resolve, reject) => {
          late = () => reject(new Error("geç"));
        })
    );
    vi.spyOn(api, "versions").mockImplementationOnce(
      async () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new Error("geç")), 0);
        })
    );
    const closed = render(
      <AttachmentViewer
        api={api}
        documents={[document]}
        documentId={document.id}
        onClose={() => undefined}
      />
    );
    closed.unmount();
    late();
    await flush();
  });
});

describe("DocumentEditDialog", () => {
  test("should ask for a name, offer the program's types and save the patch", async () => {
    const onSave = vi.fn(async () => true);
    const onClose = vi.fn();
    const document = documentOf({
      title: "Ruhsat",
      category: "eski-tur",
      note: "n",
      expiresOn: "2027-01-01",
    });
    render(
      <DocumentEditDialog
        document={document}
        categories={[{ value: "ruhsat", label: "Ruhsat" }]}
        onSave={onSave}
        onClose={onClose}
      />
    );
    const dialog = screen.getByTestId("attachment-edit");
    expect(await violationsInBothThemes()).toEqual([]);
    fireEvent.change(within(dialog).getByLabelText(/Ad/), {
      target: { value: "  " },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: E.save }));
    await flush();
    expect(within(dialog).getByText(E.nameRequired)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(/Ad/), {
      target: { value: " Araç ruhsatı " },
    });
    expect(within(dialog).queryByText(E.nameRequired)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(E.expiresOn), {
      target: { value: "" },
    });
    fireEvent.change(within(dialog).getByLabelText(E.note), {
      target: { value: " yeni not " },
    });
    fireEvent.change(within(dialog).getByLabelText(E.number), {
      target: { value: " AB 123456 " },
    });
    fireEvent.change(within(dialog).getByLabelText(E.issuedOn), {
      target: { value: "2026-01-01" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: E.save }));
    await flush();
    expect(onSave).toHaveBeenCalledWith({
      title: "Araç ruhsatı",
      category: "eski-tur",
      note: "yeni not",
      number: "AB 123456",
      issuedOn: "2026-01-01",
      expiresOn: null,
    });
    expect(onClose).toHaveBeenCalled();
  });

  test("should take a free type without a list and stay open when the save fails", async () => {
    const onSave = vi.fn(async () => false);
    const onClose = vi.fn();
    render(
      <DocumentEditDialog
        document={documentOf({ title: "A" })}
        onSave={onSave}
        onClose={onClose}
      />
    );
    const dialog = screen.getByTestId("attachment-edit");
    fireEvent.change(within(dialog).getByLabelText(E.category), {
      target: { value: " fatura " },
    });
    fireEvent.change(within(dialog).getByLabelText(E.expiresOn), {
      target: { value: "2027-02-01" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: E.save }));
    await flush();
    expect(onSave).toHaveBeenCalledWith({
      title: "A",
      category: "fatura",
      note: "",
      number: "",
      issuedOn: null,
      expiresOn: "2027-02-01",
    });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: E.cancel }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("ScanInboxDialog", () => {
  test("should list the scans, choose, set one aside, look again and attach", async () => {
    const api = createMemoryAttachmentApi({
      scans: [
        { name: "a.pdf", bytes: pdf(1) },
        { name: "b.jpg", bytes: jpeg(2) },
      ],
    });
    const scans = api.scans as NonNullable<typeof api.scans>;
    const onAttach = vi.fn();
    render(
      <ScanInboxDialog
        scans={scans}
        onAttach={onAttach}
        onClose={() => undefined}
        timeZone="Europe/Istanbul"
      />
    );
    const dialog = screen.getByTestId("attachment-scans");
    await flush();
    expect(await violationsInBothThemes()).toEqual([]);
    expect(
      (
        within(dialog).getByRole("button", {
          name: S.attach(0),
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.click(within(dialog).getByLabelText("a.pdf"));
    fireEvent.click(within(dialog).getByLabelText("b.jpg"));
    fireEvent.click(within(dialog).getByLabelText("b.jpg"));
    fireEvent.click(within(dialog).getByLabelText("b.jpg"));
    fireEvent.click(
      within(dialog).getByRole("button", { name: S.dismiss("b.jpg") })
    );
    await flush();
    expect(within(dialog).queryByLabelText("b.jpg")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: S.refresh }));
    await flush();
    fireEvent.click(within(dialog).getByRole("button", { name: S.attach(1) }));
    expect(onAttach).toHaveBeenCalledWith(["a.pdf"]);
  });

  test("should show an empty inbox, also when it cannot be read", async () => {
    const api = createMemoryAttachmentApi({ scans: [] });
    const scans = api.scans as NonNullable<typeof api.scans>;
    vi.spyOn(scans, "list").mockRejectedValueOnce(new Error("klasör yok"));
    const view = render(
      <ScanInboxDialog
        scans={scans}
        onAttach={() => undefined}
        onClose={() => undefined}
      />
    );
    await flush();
    expect(screen.getByText(S.empty)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: S.refresh }));
    await flush();
    expect(screen.getByText(S.empty)).toBeTruthy();
    // A listing answered after the dialog closed is dropped, an error too.
    let late: (failed: boolean) => void = () => undefined;
    vi.spyOn(scans, "list").mockImplementation(
      async () =>
        new Promise((resolve, reject) => {
          late = (failed) => (failed ? reject(new Error("x")) : resolve([]));
        })
    );
    const second = render(
      <ScanInboxDialog
        scans={scans}
        onAttach={() => undefined}
        onClose={() => undefined}
      />
    );
    second.unmount();
    late(false);
    const third = render(
      <ScanInboxDialog
        scans={scans}
        onAttach={() => undefined}
        onClose={() => undefined}
      />
    );
    third.unmount();
    late(true);
    view.unmount();
    await flush();
  });
});
