import { DataError } from "@handijitcom/data";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { AttachmentDocument } from "../../lib/index";
import {
  ATTACHMENT_PANEL_TEXTS,
  AttachmentPanel,
  AttachmentViewer,
  DocumentEditDialog,
  useAttachments,
} from "../../lib/react";
import { createMemoryAttachmentApi } from "../../lib/testing";
import { documentOf } from "../support/documents";
import { pdf } from "../support/files";
import { entity } from "../support/ids";

const P = ATTACHMENT_PANEL_TEXTS.panel;
const V = ATTACHMENT_PANEL_TEXTS.viewer;
const order = entity(1);

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let round = 0; round < 5; round += 1) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe("useAttachments", () => {
  test("should do nothing to undo without a removal, and tell a removal that failed", async () => {
    const api = createMemoryAttachmentApi();
    const [outcome] = await api.attachBytes({
      entity: order,
      files: [{ name: "a.pdf", bytes: pdf(1) }],
    });
    const document = (outcome as { document: AttachmentDocument }).document;
    const { result } = renderHook(() =>
      useAttachments({ api, entity: order, fallbackError: "x" })
    );
    await flush();
    await act(async () => {
      await result.current.undoRemove();
    });
    expect(result.current.notice).toBeNull();
    vi.spyOn(api, "remove").mockRejectedValueOnce(
      new DataError("Kilitli.", "WRONG_STATUS")
    );
    await act(async () => {
      await result.current.remove(document);
    });
    expect(result.current.notice).toEqual({
      kind: "error",
      message: "Kilitli.",
    });
  });

  test("should not carry one record's documents into another's failed load", async () => {
    const api = createMemoryAttachmentApi();
    await api.attachBytes({
      entity: order,
      files: [{ name: "a.pdf", bytes: pdf(1) }],
    });
    const { result, rerender } = renderHook(
      ({ asked }) =>
        useAttachments({ api, entity: asked, fallbackError: "Beklenmeyen" }),
      { initialProps: { asked: order } }
    );
    await flush();
    expect(result.current.documents).toHaveLength(1);
    vi.spyOn(api, "list").mockRejectedValueOnce(new Error("yok"));
    rerender({ asked: entity(2) });
    await flush();
    expect(result.current).toMatchObject({
      documents: null,
      loadError: "Beklenmeyen",
    });
  });
});

describe("the panel's viewer and editor", () => {
  test("should refresh after a version is added in the viewer, show a coming expiry and pick a listed type", async () => {
    const api = createMemoryAttachmentApi({
      picks: () => [{ name: "v2.pdf", bytes: pdf(2) }],
    });
    const [outcome] = await api.attachBytes({
      entity: order,
      files: [{ name: "Ruhsat.pdf", bytes: pdf(1) }],
    });
    const document = (outcome as { document: AttachmentDocument }).document;
    await api.update({
      documentId: document.id,
      version: document.version,
      patch: { expiresOn: "2027-01-01" },
    });
    render(
      <AttachmentPanel
        api={api}
        entity={order}
        today="2026-11-14"
        categories={[{ value: "ruhsat", label: "Ruhsat belgesi" }]}
      />
    );
    await flush();
    expect(await screen.findByText(P.expires("01.01.2027"))).toBeTruthy();
    fireEvent.click(screen.getByText("Ruhsat"));
    await flush();
    const viewer = screen.getByTestId("attachment-viewer");
    fireEvent.click(within(viewer).getByRole("button", { name: V.newVersion }));
    await flush();
    expect(await screen.findByText(P.added(1))).toBeTruthy();
    expect(screen.getAllByText(P.version(2)).length).toBeGreaterThan(0);
  });

  test("should edit with a free type when the program lists none", async () => {
    const api = createMemoryAttachmentApi();
    await api.attachBytes({
      entity: order,
      files: [{ name: "A.pdf", bytes: pdf(1) }],
    });
    render(<AttachmentPanel api={api} entity={order} />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: P.actions("A") }));
    fireEvent.click(screen.getByRole("menuitem", { name: P.edit }));
    const dialog = screen.getByTestId("attachment-edit");
    expect(
      within(dialog).getByRole("textbox", {
        name: ATTACHMENT_PANEL_TEXTS.edit.category,
      })
    ).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: ATTACHMENT_PANEL_TEXTS.edit.cancel,
      })
    );
    expect(screen.queryByTestId("attachment-edit")).toBeNull();
  });

  test("should choose a type from the list, and none", async () => {
    const onSave = vi.fn(async () => true);
    render(
      <DocumentEditDialog
        document={documentOf({ title: "A", category: "ruhsat" })}
        categories={[
          { value: "ruhsat", label: "Ruhsat" },
          { value: "fatura", label: "Fatura" },
        ]}
        onSave={onSave}
        onClose={() => undefined}
      />
    );
    const dialog = screen.getByTestId("attachment-edit");
    // The trigger's name is the label and the value shown.
    const select = within(dialog).getByRole("combobox", { name: /^Tür/ });
    fireEvent.click(select);
    fireEvent.click(screen.getByRole("option", { name: "Fatura" }));
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: ATTACHMENT_PANEL_TEXTS.edit.save,
      })
    );
    await flush();
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: "fatura" })
    );
    fireEvent.click(select);
    fireEvent.click(
      screen.getByRole("option", {
        name: ATTACHMENT_PANEL_TEXTS.edit.categoryNone,
      })
    );
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: ATTACHMENT_PANEL_TEXTS.edit.save,
      })
    );
    await flush();
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: "" })
    );
  });

  test("should draw a file's thumbnail, work without change handlers and drop late answers", async () => {
    const api = createMemoryAttachmentApi({
      picks: () => [{ name: "v2.pdf", bytes: pdf(2) }],
    });
    const [outcome] = await api.attachBytes({
      entity: order,
      files: [{ name: "a.pdf", bytes: pdf(1) }],
    });
    const document = (outcome as { document: AttachmentDocument }).document;
    const preview = api.preview.bind(api);
    vi.spyOn(api, "preview").mockImplementationOnce(async (ref) => ({
      ...(await preview(ref)),
      thumbnail: "data:image/jpeg;base64,AAAA",
    }));
    const view = render(
      <AttachmentViewer
        api={api}
        documents={[document]}
        documentId={document.id}
        onClose={() => undefined}
      />
    );
    await flush();
    expect(
      view.container.ownerDocument.querySelector(
        ".hd-attachment-viewer__thumbnail"
      )
    ).not.toBeNull();
    fireEvent.click(
      within(screen.getByTestId("attachment-viewer")).getByRole("button", {
        name: V.newVersion,
      })
    );
    await flush();
    view.unmount();
    // Answers that come after the viewer closed are dropped.
    let answer: () => void = () => undefined;
    vi.spyOn(api, "preview").mockImplementationOnce(
      async (ref) =>
        new Promise((resolve) => {
          answer = () => void preview(ref).then(resolve);
        })
    );
    const versions = api.versions.bind(api);
    let answerVersions: () => void = () => undefined;
    vi.spyOn(api, "versions").mockImplementationOnce(
      async (id) =>
        new Promise((resolve) => {
          answerVersions = () => void versions(id).then(resolve);
        })
    );
    const late = render(
      <AttachmentViewer
        api={api}
        documents={[document]}
        documentId={document.id}
        onClose={() => undefined}
      />
    );
    late.unmount();
    answer();
    answerVersions();
    await flush();
  });
});
