import { ReadOnlyProvider } from "@handijitcom/app-kit/react";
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

import type { AttachmentApi, AttachmentDocument } from "../../lib/index";
import {
  AttachmentPanel,
  AttachmentTextsProvider,
  ATTACHMENT_PANEL_TEXTS,
} from "../../lib/react";
import { createMemoryAttachmentApi } from "../../lib/testing";
import type { MemoryAttachmentApi } from "../../lib/testing";
import { violationsInBothThemes } from "../support/dom";
import { jpeg, pdf, text } from "../support/files";
import { entity } from "../support/ids";

const T = ATTACHMENT_PANEL_TEXTS.panel;
const order = entity(1);

const fileOf = (name: string, bytes: Uint8Array): File =>
  new File([Uint8Array.from(bytes)], name);

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let round = 0; round < 5; round += 1) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const seed = async (
  api: MemoryAttachmentApi
): Promise<AttachmentDocument[]> => {
  const outcomes = await api.attachBytes({
    entity: order,
    files: [
      { name: "Ruhsat.pdf", bytes: pdf(1) },
      { name: "On.jpg", bytes: jpeg(2) },
    ],
  });
  return outcomes.map(
    (outcome) => (outcome as { document: AttachmentDocument }).document
  );
};

const openMenu = (title: string): void => {
  fireEvent.click(
    screen.getAllByRole("button", { name: T.actions(title) })[0] as HTMLElement
  );
};

const choose = (label: string): void => {
  fireEvent.click(screen.getByRole("menuitem", { name: label }));
};

describe("AttachmentPanel", () => {
  test("should show the record's documents as cards, empty and failing states, and pass axe", async () => {
    const api = createMemoryAttachmentApi({
      now: () => Date.UTC(2026, 10, 12, 7),
    });
    const onChange = vi.fn();
    const view = render(
      <AttachmentPanel
        api={api}
        entity={order}
        onChange={onChange}
        today="2026-11-14"
      />
    );
    await flush();
    expect(screen.getByText(T.emptyTitle)).toBeTruthy();
    expect(await violationsInBothThemes()).toEqual([]);
    const [ruhsat] = await seed(api);
    const dated = await api.update({
      documentId: (ruhsat as AttachmentDocument).id,
      version: (ruhsat as AttachmentDocument).version,
      patch: { expiresOn: "2026-11-01", category: "ruhsat" },
    });
    await api.setLocked({
      documentId: dated.id,
      version: dated.version,
      locked: true,
    });
    view.rerender(
      <AttachmentPanel
        api={api}
        entity={{ ...order }}
        onChange={onChange}
        today="2026-11-14"
        categories={[{ value: "ruhsat", label: "Araç ruhsatı" }]}
        timeZone="Europe/Istanbul"
        title="Ekler"
      />
    );
    // The same record in a new object loads nothing again; a refresh shows the change.
    fireEvent.click(screen.getByRole("button", { name: T.add }));
    await flush();
    expect(view.container.querySelector("h2")?.textContent).toBe(
      "Ekler · 2 belge"
    );
    expect(screen.getByText(/Araç ruhsatı/)).toBeTruthy();
    expect(screen.getByText(T.locked)).toBeTruthy();
    expect(screen.getByText(T.expired)).toBeTruthy();
    expect(view.container.querySelector("img")).not.toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(
      expect.arrayContaining([expect.objectContaining({ title: "Ruhsat" })])
    );
    expect(await violationsInBothThemes()).toEqual([]);
  });

  test("should open a file that is not an image from its card, and mark one whose file is gone", async () => {
    const api = createMemoryAttachmentApi();
    const [ruhsat] = await seed(api);
    const id = (ruhsat as AttachmentDocument).id;
    const view = render(<AttachmentPanel api={api} entity={order} />);
    await flush();
    // Only the menu opens it unless the program asks for the button.
    expect(screen.queryByRole("button", { name: /^Aç/ })).toBeNull();
    view.rerender(<AttachmentPanel api={api} entity={order} hasOpenButton />);
    const open = screen.getAllByRole("button", { name: /^Aç/ });
    expect(open.map((each) => each.getAttribute("aria-label"))).toEqual([
      T.openNamed("Ruhsat"),
    ]);
    fireEvent.click(open[0] as HTMLElement);
    await flush();
    expect(api.opened).toEqual([id]);
    expect(await violationsInBothThemes()).toEqual([]);
    view.unmount();

    const list = api.list;
    vi.spyOn(api, "list").mockImplementation(async (of) =>
      (await list(of)).map((document) =>
        document.id === id
          ? { ...document, fileProblem: "Dosya bulunamadı." }
          : document
      )
    );
    render(<AttachmentPanel api={api} entity={order} hasOpenButton />);
    await flush();
    expect(screen.getByText(T.fileMissing)).toBeTruthy();
    expect(screen.getByText("Dosya bulunamadı.")).toBeTruthy();
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: T.openNamed("Ruhsat"),
      }).disabled
    ).toBe(true);
    expect(await violationsInBothThemes()).toEqual([]);
  });

  test("should leave the primary button to a page that has its own", async () => {
    const api = createMemoryAttachmentApi();
    const view = render(<AttachmentPanel api={api} entity={order} />);
    await flush();
    const look = (): string =>
      screen.getByRole("button", { name: T.add }).className;
    const primary = look();
    view.rerender(
      <AttachmentPanel api={api} entity={order} isAddPrimary={false} />
    );
    expect(look()).not.toBe(primary);
    expect(look()).toMatch(/secondary/i);
  });

  test("should say the program's sentence under a picture in the viewer", async () => {
    const api = createMemoryAttachmentApi();
    await api.attachBytes({
      entity: order,
      files: [{ name: "on.jpg", bytes: jpeg(1) }],
    });
    render(
      <AttachmentPanel
        api={api}
        entity={order}
        viewerNote="Görüntüleme içindir."
      />
    );
    await flush();
    fireEvent.click(
      screen.getAllByTestId(/^attachment-card-/)[0] as HTMLElement
    );
    await flush();
    expect(screen.getByText("Görüntüleme içindir.")).toBeTruthy();
  });

  test("should mark the buttons that open a window of the operating system", async () => {
    const api = createMemoryAttachmentApi();
    await seed(api);
    render(<AttachmentPanel api={api} entity={order} hasOpenButton />);
    await flush();
    const native = (): string[] =>
      [...document.querySelectorAll("button[data-qa-native]")].map(
        (each) => each.getAttribute("aria-label") ?? each.textContent ?? ""
      );
    expect(native()).toEqual([T.add, T.openNamed("Ruhsat")]);
    fireEvent.click(
      screen.getAllByTestId(/^attachment-card-/)[0] as HTMLElement
    );
    await flush();
    expect(native()).toEqual(
      expect.arrayContaining([
        T.saveAs,
        T.openExternal,
        ATTACHMENT_PANEL_TEXTS.viewer.newVersion,
      ])
    );
  });

  test("should offer to retry a list that failed to load, in the program's words", async () => {
    const api = createMemoryAttachmentApi();
    const list = vi
      .spyOn(api, "list")
      .mockRejectedValueOnce(
        new DataError("Veri süreci yanıt vermedi.", "NOT_FOUND")
      )
      .mockRejectedValueOnce(new Error("bilinmez"));
    render(
      <AttachmentTextsProvider texts={{ panel: { retry: "Tekrar" } }}>
        <AttachmentPanel api={api} entity={order} />
      </AttachmentTextsProvider>
    );
    await flush();
    expect(screen.getByText("Veri süreci yanıt vermedi.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tekrar" }));
    await flush();
    expect(screen.getByText(T.unexpected)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tekrar" }));
    await flush();
    expect(screen.getByText(T.emptyTitle)).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(3);
  });

  test("should add by dialog, drop and paste, telling what was added, reused and refused", async () => {
    let picks = [{ name: "a.pdf", bytes: pdf(1) }];
    const api = createMemoryAttachmentApi({ picks: () => picks });
    const view = render(
      <AttachmentPanel api={api} entity={order} defaultCategory="fatura" />
    );
    await flush();
    fireEvent.click(screen.getByRole("button", { name: T.add }));
    await flush();
    expect(await screen.findByText(T.added(1))).toBeTruthy();
    expect(api.calls.find(([name]) => name === "pick")?.[1]).toMatchObject({
      category: "fatura",
    });
    // The same file again: reused, told so.
    fireEvent.click(screen.getByRole("button", { name: T.add }));
    await flush();
    expect(await screen.findByText(T.existing("a"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: T.dismiss }));
    // A dialog closed with nothing picked says nothing.
    picks = [];
    fireEvent.click(screen.getByRole("button", { name: T.add }));
    await flush();
    expect(screen.queryByRole("alert")).toBeNull();
    const panel = screen.getByTestId("attachment-panel");
    // The drop hint is drawn for the eye only (aria-hidden).
    const hint = (): string | undefined =>
      panel.querySelector(".hd-attachment-panel__drop")?.textContent;
    fireEvent.dragOver(panel);
    expect(hint()).toBe(T.dropHint);
    // Moving onto a child is no leaving (jsdom has no DragEvent: a mouse event carries it).
    fireEvent(
      panel,
      new MouseEvent("dragleave", {
        bubbles: true,
        relatedTarget: panel.firstChild,
      })
    );
    expect(hint()).toBe(T.dropHint);
    fireEvent.dragLeave(panel, { relatedTarget: null });
    expect(hint()).toBeUndefined();
    fireEvent.drop(panel, {
      dataTransfer: {
        files: [
          fileOf("b.jpg", jpeg(2)),
          fileOf("x.exe", pdf(3)),
          fileOf("bos.pdf", new Uint8Array()),
        ],
      },
    });
    await flush();
    expect(await screen.findByText(T.rejected(2))).toBeTruthy();
    expect(await screen.findByText(T.added(1))).toBeTruthy();
    fireEvent.drop(panel, {
      dataTransfer: { files: [fileOf("y.exe", pdf(4))] },
    });
    await flush();
    expect(await screen.findByText(T.rejected(1))).toBeTruthy();
    // Paste: files only; text is left to the page.
    fireEvent.paste(panel, { clipboardData: { files: [] } });
    fireEvent.paste(panel, {
      clipboardData: { files: [fileOf("c.txt", text("not"))] },
    });
    await flush();
    expect(await screen.findByText(T.added(1))).toBeTruthy();
    // Nothing dropped is nothing to do.
    fireEvent.drop(panel, { dataTransfer: { files: [] } });
    expect(view.container.querySelectorAll(".hd-attachment-card")).toHaveLength(
      3
    );
    // A failure of the bridge is a notice.
    vi.spyOn(api, "attachBytes").mockRejectedValueOnce(new Error("köprü"));
    fireEvent.drop(panel, {
      dataTransfer: { files: [fileOf("d.pdf", pdf(5))] },
    });
    await flush();
    expect(screen.getByText(T.unexpected)).toBeTruthy();
  });

  test("should refuse to add while read-only and keep viewing open", async () => {
    const api = createMemoryAttachmentApi();
    const [ruhsat] = await seed(api);
    render(
      <ReadOnlyProvider
        notice={{
          message: "Lisansın süresi doldu; kayıtlarınız yerinde.",
          tooltip: "Program şu an yalnız okunur",
        }}
      >
        <AttachmentPanel api={api} entity={order} />
      </ReadOnlyProvider>
    );
    await flush();
    fireEvent.drop(screen.getByTestId("attachment-panel"), {
      dataTransfer: { files: [fileOf("b.pdf", pdf(9))] },
    });
    expect(screen.getByText(T.readOnlyDrop)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: T.dismiss }));
    expect(screen.queryByText(T.readOnlyDrop)).toBeNull();
    openMenu("Ruhsat");
    expect(
      screen.getByRole("menuitem", { name: T.edit }).hasAttribute("disabled")
    ).toBe(true);
    expect(
      screen.getByRole("menuitem", { name: T.lock }).hasAttribute("disabled")
    ).toBe(true);
    choose(T.openExternal);
    await flush();
    expect(api.opened).toEqual([(ruhsat as AttachmentDocument).id]);
    // Delete does nothing while read-only.
    fireEvent.keyDown(
      screen.getByTestId(
        `attachment-card-${(ruhsat as AttachmentDocument).id}`
      ),
      { key: "Delete" }
    );
    await flush();
    expect(await api.list(order)).toHaveLength(2);
  });

  test("should run each card's actions: save, edit, new version, lock, remove and undo", async () => {
    let picks = [{ name: "v2.pdf", bytes: pdf(7) }];
    const api = createMemoryAttachmentApi({ picks: () => picks });
    const [ruhsat] = await seed(api);
    const id = (ruhsat as AttachmentDocument).id;
    render(
      <AttachmentPanel
        api={api}
        entity={order}
        categories={[{ value: "ruhsat", label: "Ruhsat" }]}
      />
    );
    await flush();
    openMenu("Ruhsat");
    choose(T.saveAs);
    await flush();
    expect(api.saved).toEqual([id]);
    openMenu("Ruhsat");
    choose(T.edit);
    const dialog = screen.getByTestId("attachment-edit");
    fireEvent.change(within(dialog).getByLabelText(/Ad/), {
      target: { value: "Araç ruhsatı" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await flush();
    expect(screen.queryByTestId("attachment-edit")).toBeNull();
    expect(screen.getByText("Araç ruhsatı")).toBeTruthy();
    openMenu("Araç ruhsatı");
    choose(T.newVersion);
    await flush();
    expect(await screen.findByText(T.version(2))).toBeTruthy();
    // A dialog closed without a file adds nothing.
    picks = [];
    openMenu("Araç ruhsatı");
    choose(T.newVersion);
    await flush();
    openMenu("Araç ruhsatı");
    choose(T.lock);
    await flush();
    expect(screen.getByText(T.locked)).toBeTruthy();
    // A locked card is not removed by Delete.
    fireEvent.keyDown(screen.getByTestId(`attachment-card-${id}`), {
      key: "Delete",
    });
    await flush();
    expect(screen.queryByText(T.removed("Araç ruhsatı"))).toBeNull();
    openMenu("Araç ruhsatı");
    choose(T.unlock);
    await flush();
    // Another key does nothing; Delete removes, the notice brings it back.
    fireEvent.keyDown(screen.getByTestId(`attachment-card-${id}`), {
      key: "Enter",
    });
    fireEvent.keyDown(screen.getByTestId(`attachment-card-${id}`), {
      key: "Delete",
    });
    await flush();
    expect(await screen.findByText(T.removed("Araç ruhsatı"))).toBeTruthy();
    expect(screen.queryByTestId(`attachment-card-${id}`)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: T.undo }));
    await flush();
    expect(screen.getByTestId(`attachment-card-${id}`)).toBeTruthy();
    // Removed from the menu; a refusal is a notice.
    openMenu("On");
    choose(T.remove);
    await flush();
    expect(await screen.findByText(T.removed("On"))).toBeTruthy();
    vi.spyOn(api, "setLocked").mockRejectedValueOnce(
      new DataError("Kayıt değişti.", "VERSION_CONFLICT")
    );
    openMenu("Araç ruhsatı");
    choose(T.lock);
    await flush();
    expect(screen.getByText("Kayıt değişti.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: T.dismiss }));
    expect(screen.queryByText("Kayıt değişti.")).toBeNull();
  });

  test("should attach from the scan inbox", async () => {
    const api = createMemoryAttachmentApi({
      scans: [
        { name: "tarama1.pdf", bytes: pdf(1) },
        { name: "tarama2.jpg", bytes: jpeg(2) },
      ],
    });
    render(
      <AttachmentPanel
        api={api}
        entity={order}
        defaultCategory="tarama"
        timeZone="Europe/Istanbul"
      />
    );
    await flush();
    fireEvent.click(screen.getByRole("button", { name: T.addScan }));
    await flush();
    const dialog = screen.getByTestId("attachment-scans");
    fireEvent.click(within(dialog).getByLabelText("tarama1.pdf"));
    fireEvent.click(
      within(dialog).getByRole("button", { name: "1 belgeyi ekle" })
    );
    await flush();
    expect(screen.queryByTestId("attachment-scans")).toBeNull();
    expect(await screen.findByText(T.added(1))).toBeTruthy();
    expect(
      api.calls.find(([name]) => name === "scans.attach")?.[1]
    ).toMatchObject({ ids: ["tarama1.pdf"], category: "tarama" });
    fireEvent.click(screen.getByRole("button", { name: T.addScan }));
    await flush();
    fireEvent.click(
      within(screen.getByTestId("attachment-scans")).getByRole("button", {
        name: "Vazgeç",
      })
    );
    expect(screen.queryByTestId("attachment-scans")).toBeNull();
  });

  test("should load another record's documents when the record changes, and keep a slow answer out", async () => {
    const api = createMemoryAttachmentApi();
    await seed(api);
    let release: () => void = () => undefined;
    const list = api.list.bind(api);
    vi.spyOn(api, "list").mockImplementation(
      async (asked) =>
        new Promise((resolve, reject) => {
          if (asked.id === order.id)
            release = () => void list(asked).then(resolve, reject);
          else void list(asked).then(resolve, reject);
        })
    );
    const failing = vi
      .spyOn(api, "thumbnails")
      .mockRejectedValue(new Error("yok"));
    const view = render(<AttachmentPanel api={api} entity={order} />);
    view.rerender(<AttachmentPanel api={api} entity={entity(2)} />);
    await flush();
    expect(screen.getByText(T.emptyTitle)).toBeTruthy();
    release();
    await flush();
    expect(screen.getByText(T.emptyTitle)).toBeTruthy();
    view.rerender(<AttachmentPanel api={api} entity={order} />);
    release();
    await flush();
    await waitFor(() => {
      expect(screen.getAllByText(/Ruhsat|On/).length).toBeGreaterThan(0);
    });
    expect(failing).toHaveBeenCalled();
    expect(view.container.querySelector(".hd-attachment-card img")).toBeNull();
  });

  test("should keep a load failure of another record out, and the documents when a refresh fails", async () => {
    const api = createMemoryAttachmentApi();
    await seed(api);
    let fail: (error: unknown) => void = () => undefined;
    const list = api.list.bind(api);
    let first = true;
    vi.spyOn(api, "list").mockImplementation(async (asked) => {
      if (first && asked.id === order.id) {
        first = false;
        return new Promise((_resolve, reject) => {
          fail = reject;
        });
      }
      return list(asked);
    });
    const view = render(<AttachmentPanel api={api} entity={order} />);
    view.rerender(<AttachmentPanel api={api} entity={entity(3)} />);
    await flush();
    fail(new Error("geç"));
    await flush();
    expect(screen.getByText(T.emptyTitle)).toBeTruthy();
    view.rerender(<AttachmentPanel api={api} entity={order} />);
    await flush();
    expect(screen.getByText("Ruhsat")).toBeTruthy();
    vi.spyOn(api, "list").mockRejectedValueOnce(new Error("yenilenmedi"));
    openMenu("Ruhsat");
    choose(T.saveAs);
    await flush();
    expect(screen.getByText(T.loadFailed)).toBeTruthy();
  });

  test("should open the viewer from a card", async () => {
    const api = createMemoryAttachmentApi();
    await seed(api);
    render(<AttachmentPanel api={api} entity={order} />);
    await flush();
    openMenu("Ruhsat");
    choose(T.view);
    await flush();
    expect(screen.getByTestId("attachment-viewer")).toBeTruthy();
    fireEvent.click(
      within(screen.getByTestId("attachment-viewer")).getAllByRole("button", {
        name: "Kapat",
      })[0] as HTMLElement
    );
    expect(screen.queryByTestId("attachment-viewer")).toBeNull();
    fireEvent.click(screen.getByText("On"));
    await flush();
    expect(screen.getByTestId("attachment-viewer")).toBeTruthy();
  });

  test("should write down a document without its file and take the file on its card", async () => {
    const api = createMemoryAttachmentApi({
      now: () => Date.UTC(2026, 10, 12, 7),
    });
    render(<AttachmentPanel api={api} entity={order} today="2026-11-14" />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: T.addWithoutFile }));
    const dialog = within(screen.getByTestId("attachment-edit"));
    fireEvent.change(dialog.getByLabelText(/^Ad/), {
      target: { value: "Ruhsat" },
    });
    fireEvent.change(
      dialog.getByLabelText(ATTACHMENT_PANEL_TEXTS.edit.number),
      { target: { value: "AB 12" } }
    );
    fireEvent.click(
      dialog.getByRole("button", { name: ATTACHMENT_PANEL_TEXTS.edit.save })
    );
    await flush();
    expect(screen.getByText(T.noFile)).toBeTruthy();
    expect(screen.getByText(/AB 12/)).toBeTruthy();
    expect(await violationsInBothThemes()).toEqual([]);
    // Its card opens what is known of it, for the file is not there to see.
    fireEvent.click(screen.getByText("Ruhsat"));
    const known = within(screen.getByTestId("attachment-edit"));
    fireEvent.click(
      known.getByRole("button", { name: ATTACHMENT_PANEL_TEXTS.edit.cancel })
    );
    await flush();
    openMenu("Ruhsat");
    expect(screen.queryByRole("menuitem", { name: T.view })).toBeNull();
    const pickVersion = vi.spyOn(api, "pickVersion");
    choose(T.addFile);
    await flush();
    expect(pickVersion).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: T.addFileNamed("Ruhsat") })
    );
    await flush();
    expect(pickVersion).toHaveBeenCalledTimes(2);
  });

  test("should offer the panel's types to a document without its file", async () => {
    const api = createMemoryAttachmentApi();
    render(
      <AttachmentPanel
        api={api}
        entity={order}
        categories={[{ value: "src", label: "SRC belgesi" }]}
        defaultCategory="src"
      />
    );
    await flush();
    fireEvent.click(screen.getByRole("button", { name: T.addWithoutFile }));
    fireEvent.click(
      within(screen.getByTestId("attachment-edit")).getByRole("button", {
        name: ATTACHMENT_PANEL_TEXTS.edit.save,
      })
    );
    await flush();
    expect(await api.list(order)).toMatchObject([
      { title: "SRC belgesi", category: "src", current: null },
    ]);
  });

  test("should not offer it in a panel of pictures", async () => {
    render(
      <AttachmentPanel
        api={createMemoryAttachmentApi()}
        entity={order}
        canAddWithoutFile={false}
      />
    );
    await flush();
    expect(screen.queryByRole("button", { name: T.addWithoutFile })).toBeNull();
  });
});

// The API type stays the page's.
const _api: AttachmentApi | undefined = undefined;
void _api;
