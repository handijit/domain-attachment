import { useCallback, useEffect, useRef, useState } from "react";

import { isServiceError } from "@handijitcom/data";
import { hasFile } from "@handijitcom/domain-attachment";
import type {
  AttachOutcome,
  AttachmentApi,
  AttachmentDocument,
  EntityRef,
} from "@handijitcom/domain-attachment";

/** What the panel tells the user after an action. */
type AttachmentNotice =
  | {
      kind: "result";
      added: number;
      /** Titles of documents the record already had. */
      existing: string[];
      rejected: { fileName: string; message: string }[];
    }
  /** The document as the bin holds it (its version is the one `undoRemove` restores). */
  | { kind: "removed"; document: AttachmentDocument }
  | { kind: "error"; message: string };

type UseAttachmentsOptions = {
  api: AttachmentApi;
  entity: EntityRef;
  /** Called with the documents after every load (to refresh a count elsewhere). */
  onChange?: (documents: AttachmentDocument[]) => void;
  /** The sentence for a failure that carries none of the module's (a broken bridge). */
  fallbackError: string;
};

/** The attachments of a record and the actions on them, as the panel uses them. */
type Attachments = {
  /** Null until the first load answers. */
  documents: AttachmentDocument[] | null;
  /** Why the last load failed, or null. */
  loadError: string | null;
  /** Thumbnails by content hash (`data:` URLs); a hash without one maps to null. */
  thumbnails: Readonly<Record<string, string | null>>;
  /** True while files are being attached. */
  busy: boolean;
  notice: AttachmentNotice | null;
  dismissNotice: () => void;
  refresh: () => Promise<void>;
  /** Runs an attach call and turns its outcomes into a notice. */
  attach: (task: () => Promise<AttachOutcome[]>) => Promise<void>;
  /** Runs any other change, then loads again; a failure becomes a notice. */
  mutate: (task: () => Promise<unknown>) => Promise<boolean>;
  /** Moves a document to the bin, with an undo in the notice. */
  remove: (document: AttachmentDocument) => Promise<void>;
  /** Takes back the last removal. */
  undoRemove: () => Promise<void>;
};

const HAS_THUMBNAIL = new Set(["image", "pdf"]);

/** The documents of `entity` through `api`: loading, thumbnails, attaching, undoable removal. */
const useAttachments = ({
  api,
  entity,
  onChange,
  fallbackError,
}: UseAttachmentsOptions): Attachments => {
  const key = `${entity.type}\u0000${String(entity.id)}`;
  const current = useRef(key);
  const changed = useRef(onChange);
  useEffect(() => {
    current.current = key;
    changed.current = onChange;
  });
  // State belongs to the record it was loaded for: another record reads as not loaded yet.
  const [loaded, setLoaded] = useState<{
    key: string;
    documents: AttachmentDocument[] | null;
    error: string | null;
  }>({ key, documents: null, error: null });
  const [told, setTold] = useState<{
    key: string;
    notice: AttachmentNotice;
  } | null>(null);
  const [thumbnails, setThumbnails] = useState<Record<string, string | null>>(
    {}
  );
  const [busy, setBusy] = useState(false);
  const requested = useRef(new Set<string>());
  const documents = loaded.key === key ? loaded.documents : null;
  const loadError = loaded.key === key ? loaded.error : null;
  const notice = told?.key === key ? told.notice : null;

  const setNotice = useCallback(
    (next: AttachmentNotice | null): void => {
      setTold(next === null ? null : { key, notice: next });
    },
    [key]
  );

  const messageOf = useCallback(
    (error: unknown): string =>
      isServiceError(error) ? error.message : fallbackError,
    [fallbackError]
  );

  const applyList = useCallback(
    (asked: string, list: AttachmentDocument[]): void => {
      if (current.current !== asked) return;
      setLoaded({ key: asked, documents: list, error: null });
      changed.current?.(list);
    },
    []
  );

  const applyError = useCallback(
    (asked: string, error: unknown): void => {
      if (current.current !== asked) return;
      const message = messageOf(error);
      setLoaded((before) => ({
        key: asked,
        documents: before.key === asked ? before.documents : null,
        error: message,
      }));
    },
    [messageOf]
  );

  // The entity is read through `key`: a new object for the same record loads nothing again.
  /* eslint-disable react-hooks/exhaustive-deps */
  const refresh = useCallback(async (): Promise<void> => {
    try {
      applyList(key, await api.list(entity));
    } catch (error) {
      applyError(key, error);
    }
  }, [api, key, applyList, applyError]);

  useEffect(() => {
    api.list(entity).then(
      (list) => {
        applyList(key, list);
      },
      (error: unknown) => {
        applyError(key, error);
      }
    );
  }, [api, key, applyList, applyError]);
  /* eslint-enable react-hooks/exhaustive-deps */

  useEffect(() => {
    if (documents === null) return;
    const wanted = [
      ...new Set(
        documents
          .filter(hasFile)
          .filter(({ current: file }) => HAS_THUMBNAIL.has(file.kind))
          .map(({ current: file }) => file.hash)
          .filter((hash) => !requested.current.has(hash))
      ),
    ];
    if (wanted.length === 0) return;
    for (const hash of wanted) requested.current.add(hash);
    api.thumbnails(wanted).then(
      (found) => {
        setThumbnails((before) => ({ ...before, ...found }));
      },
      () => {
        // No thumbnails: the cards show the file kind's icon instead.
        setThumbnails((before) => ({
          ...before,
          ...Object.fromEntries(wanted.map((hash) => [hash, null])),
        }));
      }
    );
  }, [api, documents]);

  const attach = useCallback(
    async (task: () => Promise<AttachOutcome[]>): Promise<void> => {
      setBusy(true);
      try {
        const outcomes = await task();
        if (outcomes.length > 0) {
          setNotice({
            kind: "result",
            added: outcomes.filter((outcome) => outcome.status === "added")
              .length,
            existing: outcomes.flatMap((outcome) =>
              outcome.status === "existing" ? [outcome.document.title] : []
            ),
            rejected: outcomes.flatMap((outcome) =>
              outcome.status === "rejected"
                ? [{ fileName: outcome.fileName, message: outcome.message }]
                : []
            ),
          });
        }
        await refresh();
      } catch (error) {
        setNotice({ kind: "error", message: messageOf(error) });
      } finally {
        setBusy(false);
      }
    },
    [messageOf, refresh, setNotice]
  );

  const mutate = useCallback(
    async (task: () => Promise<unknown>): Promise<boolean> => {
      try {
        await task();
        await refresh();
        return true;
      } catch (error) {
        setNotice({ kind: "error", message: messageOf(error) });
        return false;
      }
    },
    [messageOf, refresh, setNotice]
  );

  const remove = useCallback(
    async (document: AttachmentDocument): Promise<void> => {
      let removed = document;
      if (
        await mutate(async () => {
          removed = await api.remove({
            documentId: document.id,
            version: document.version,
          });
        })
      )
        setNotice({ kind: "removed", document: removed });
    },
    [api, mutate, setNotice]
  );

  const undoRemove = useCallback(async (): Promise<void> => {
    if (notice?.kind !== "removed") return;
    const { document } = notice;
    setNotice(null);
    await mutate(() =>
      api.restore({ documentId: document.id, version: document.version })
    );
  }, [api, mutate, notice, setNotice]);

  return {
    documents,
    loadError,
    thumbnails,
    busy,
    notice,
    dismissNotice: useCallback(() => {
      setTold(null);
    }, []),
    refresh,
    attach,
    mutate,
    remove,
    undoRemove,
  };
};

export type { AttachmentNotice, Attachments, UseAttachmentsOptions };
export { useAttachments };
