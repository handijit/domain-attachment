import { isServiceError } from "@handijitcom/data";
import { useEffect, useState } from "react";

import type {
  AttachmentApi,
  AttachmentPreview,
} from "@handijitcom/domain-attachment";

type Shown =
  | { state: "loading" }
  | { state: "ready"; preview: AttachmentPreview }
  | { state: "failed"; message: string };

/** What was loaded, and for which document, version and change of the list. */
type Loaded = { key: string; shown: Shown };

/**
 * A document's preview, read again when `key` changes; null for no document. The preview of another
 * document or version than the one asked reads as still loading.
 */
const usePreview = (
  api: AttachmentApi,
  asked: {
    readonly documentId: string;
    readonly no?: number | undefined;
    readonly key: string;
  } | null,
  unexpected: string
): Shown | null => {
  const [loaded, setLoaded] = useState<Loaded>({
    key: "",
    shown: { state: "loading" },
  });
  const documentId = asked?.documentId;
  const no = asked?.no;
  const key = asked?.key ?? "";
  useEffect(() => {
    if (documentId === undefined) return undefined;
    let live = true;
    const show = (shown: Shown): void => {
      if (live) setLoaded({ key, shown });
    };
    api.preview(no === undefined ? { documentId } : { documentId, no }).then(
      (preview) => {
        show({ state: "ready", preview });
      },
      (error: unknown) => {
        show({
          state: "failed",
          message: isServiceError(error) ? error.message : unexpected,
        });
      }
    );
    return () => {
      live = false;
    };
  }, [api, documentId, no, key, unexpected]);
  if (documentId === undefined) return null;
  return loaded.key === key ? loaded.shown : { state: "loading" };
};

export type { Shown };
export { usePreview };
