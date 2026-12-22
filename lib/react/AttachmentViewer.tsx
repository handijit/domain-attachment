import { formatBytes, formatDateTime } from "@handijitcom/app-kit";
import { WriteButton } from "@handijitcom/app-kit/react";
import { isServiceError } from "@handijitcom/data";
import {
  Alert,
  Badge,
  Button,
  IconButton,
  Modal,
  Spinner,
  UIVariant,
} from "@handijitcom/ui";
import { useCallback, useEffect, useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";

import type {
  AttachOutcome,
  AttachmentApi,
  AttachmentDocument,
  AttachmentPreview,
  AttachmentVersion,
} from "@handijitcom/domain-attachment";

import { useAttachmentTexts } from "./AttachmentTextsProvider";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalIcon,
  KindIcon,
  RotateIcon,
  SaveIcon,
} from "./icons";

type AttachmentViewerProps = {
  api: AttachmentApi;
  /** The documents the viewer steps through (the panel's list). */
  documents: readonly AttachmentDocument[];
  /** The document shown first. */
  documentId: string;
  /** The company's IANA time zone, in which times are shown; default `Europe/Istanbul`. */
  timeZone?: string;
  onClose: () => void;
  /** Called after a version was added, chosen or deleted, so the list loads again. */
  onChanged?: () => void;
  /** Called with the outcome of a new version (to show a refusal). */
  onVersionAdded?: (outcome: AttachOutcome) => void;
};

type Shown =
  | { state: "loading" }
  | { state: "ready"; preview: AttachmentPreview }
  | { state: "failed"; message: string };

/** What was loaded, and for which document, version and change of the list. */
type Loaded = { key: string; shown: Shown };

/**
 * A document's preview in a window: the image fitted or at full size, turned in steps of 90°,
 * or the thumbnail and the file's details for what a page cannot draw; its versions; and
 * stepping through the record's documents with ← and →.
 */
const AttachmentViewer = ({
  api,
  documents,
  documentId,
  timeZone,
  onClose,
  onChanged = () => undefined,
  onVersionAdded = () => undefined,
}: AttachmentViewerProps): ReactElement | null => {
  const texts = useAttachmentTexts();
  const words = texts.viewer;
  const zone = timeZone === undefined ? {} : { timeZone };
  const [shownId, setShownId] = useState(documentId);
  const [no, setNo] = useState<number | undefined>(undefined);
  const [loaded, setLoaded] = useState<Loaded>({
    key: "",
    shown: { state: "loading" },
  });
  const [versions, setVersions] = useState<AttachmentVersion[]>([]);
  const [actual, setActual] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);

  const index = documents.findIndex((document) => document.id === shownId);
  const document = documents[index];
  const versionKey =
    document === undefined
      ? ""
      : `${document.id}:${String(document.current.no)}:${String(document.versionCount)}`;

  const fail = useCallback(
    (error: unknown): void => {
      setFailure(
        isServiceError(error) ? error.message : texts.panel.unexpected
      );
    },
    [texts.panel.unexpected]
  );

  const previewKey = `${versionKey}/${shownId}/${String(no)}`;
  // A preview of another document or version than the one asked reads as still loading.
  const shown: Shown =
    loaded.key === previewKey ? loaded.shown : { state: "loading" };

  useEffect(() => {
    let live = true;
    api
      .preview(
        no === undefined ? { documentId: shownId } : { documentId: shownId, no }
      )
      .then(
        (preview) => {
          if (live)
            setLoaded({ key: previewKey, shown: { state: "ready", preview } });
        },
        (error: unknown) => {
          if (live)
            setLoaded({
              key: previewKey,
              shown: {
                state: "failed",
                message: isServiceError(error)
                  ? error.message
                  : texts.panel.unexpected,
              },
            });
        }
      );
    return () => {
      live = false;
    };
  }, [api, shownId, no, previewKey, texts.panel.unexpected]);

  useEffect(() => {
    let live = true;
    api.versions(shownId).then(
      (list) => {
        if (live) setVersions(list);
      },
      () => {
        if (live) setVersions([]);
      }
    );
    return () => {
      live = false;
    };
  }, [api, shownId, versionKey]);

  if (document === undefined) return null;

  const go = (step: number): void => {
    const next = documents[index + step];
    if (next === undefined) return;
    setShownId(next.id);
    setNo(undefined);
    setActual(false);
    setRotation(0);
    setFailure(null);
  };

  const run = async (
    task: () => Promise<unknown>,
    changes: boolean
  ): Promise<void> => {
    setFailure(null);
    try {
      await task();
      if (changes) {
        setNo(undefined);
        onChanged();
      }
    } catch (error) {
      fail(error);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "ArrowLeft") go(-1);
    else if (event.key === "ArrowRight") go(1);
    else return;
    event.preventDefault();
  };

  const showing = no ?? document.current.no;
  const writable = !document.locked && document.deletedAt === null;

  const body = (): ReactElement => {
    if (shown.state === "loading") return <Spinner label={words.loading} />;
    if (shown.state === "failed")
      return (
        <Alert tone="danger" title={texts.panel.failed}>
          {shown.message}
        </Alert>
      );
    const { preview } = shown;
    if (preview.image !== null)
      return (
        <div
          className={`hd-attachment-viewer__stage${actual ? " hd-attachment-viewer__stage--actual" : ""}`}
        >
          <img
            className="hd-attachment-viewer__image"
            src={preview.image}
            alt={document.title}
            data-rotation={rotation}
          />
        </div>
      );
    return (
      <div className="hd-attachment-viewer__stage hd-attachment-viewer__stage--file">
        {preview.thumbnail === null ? (
          <KindIcon kind={preview.kind} size="4em" />
        ) : (
          <img
            className="hd-attachment-viewer__thumbnail"
            src={preview.thumbnail}
            alt=""
          />
        )}
        <p className="hd-attachment-muted">{words.noPreview}</p>
      </div>
    );
  };

  const version =
    versions.find((candidate) => candidate.no === showing) ?? document.current;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={document.title}
      description={words.position(index + 1, documents.length)}
      closeLabel={words.close}
      size="xl"
      testId="attachment-viewer"
      footer={
        <>
          <IconButton
            icon={<ChevronLeftIcon />}
            label={words.previous}
            disabled={index === 0}
            onClick={() => {
              go(-1);
            }}
          />
          <IconButton
            icon={<ChevronRightIcon />}
            label={words.next}
            disabled={index === documents.length - 1}
            onClick={() => {
              go(1);
            }}
          />
          <span className="hd-attachment-spacer" />
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            startIcon={<SaveIcon />}
            data-qa-native=""
            onClick={() =>
              void run(
                () => api.saveAs({ documentId: document.id, no: showing }),
                false
              )
            }
          >
            {texts.panel.saveAs}
          </Button>
          <Button
            type="button"
            variant={UIVariant.PRIMARY}
            startIcon={<ExternalIcon />}
            data-qa-native=""
            onClick={() =>
              void run(
                () => api.open({ documentId: document.id, no: showing }),
                false
              )
            }
          >
            {texts.panel.openExternal}
          </Button>
        </>
      }
    >
      <div className="hd-attachment-viewer" onKeyDown={onKeyDown}>
        <div className="hd-attachment-viewer__main">
          {shown.state === "ready" && shown.preview.image !== null && (
            <div className="hd-attachment-viewer__tools">
              <Button
                type="button"
                variant={UIVariant.GHOST}
                aria-pressed={actual}
                onClick={() => {
                  setActual(!actual);
                }}
              >
                {actual ? words.zoomFit : words.zoomActual}
              </Button>
              <IconButton
                icon={<RotateIcon />}
                label={words.rotate}
                onClick={() => {
                  setRotation((rotation + 90) % 360);
                }}
              />
            </div>
          )}
          {failure !== null && (
            <Alert tone="danger" title={texts.panel.failed}>
              {failure}
            </Alert>
          )}
          {body()}
        </div>
        <aside
          className="hd-attachment-viewer__side"
          aria-label={words.details}
        >
          <dl className="hd-attachment-details">
            <dt>{words.fileName}</dt>
            <dd>{version.fileName}</dd>
            <dt>{words.type}</dt>
            <dd>
              {document.category === ""
                ? texts.files.kinds[version.kind]
                : document.category}
            </dd>
            <dt>{words.size}</dt>
            <dd>{formatBytes(version.size)}</dd>
            {version.width !== null && version.height !== null && (
              <>
                <dt>{words.pixels}</dt>
                <dd>{`${String(version.width)} × ${String(version.height)}`}</dd>
              </>
            )}
            <dt>{words.addedAt}</dt>
            <dd>{formatDateTime(version.createdAt, zone)}</dd>
            {version.capturedAt !== null && (
              <>
                <dt>{words.capturedAt}</dt>
                <dd>{formatDateTime(version.capturedAt, zone)}</dd>
              </>
            )}
            {document.note !== "" && (
              <>
                <dt>{words.note}</dt>
                <dd>{document.note}</dd>
              </>
            )}
          </dl>
          <h3 className="hd-attachment-viewer__heading">{words.versions}</h3>
          <ol className="hd-attachment-versions">
            {versions.map((item) => (
              <li
                key={item.no}
                className="hd-attachment-versions__item"
                aria-current={item.no === showing ? "true" : undefined}
              >
                <button
                  type="button"
                  className="hd-attachment-versions__open"
                  onClick={() => {
                    setNo(
                      item.no === document.current.no ? undefined : item.no
                    );
                  }}
                >
                  <span>{texts.panel.version(item.no)}</span>
                  <span className="hd-attachment-muted">
                    {formatDateTime(item.createdAt, zone)}
                  </span>
                </button>
                {item.no === document.current.no ? (
                  <Badge tone="info">{words.current}</Badge>
                ) : (
                  <span className="hd-attachment-versions__actions">
                    <WriteButton
                      type="button"
                      variant={UIVariant.GHOST}
                      disabled={!writable}
                      onClick={() =>
                        void run(
                          () =>
                            api.setCurrentVersion({
                              documentId: document.id,
                              version: document.version,
                              no: item.no,
                            }),
                          true
                        )
                      }
                    >
                      {words.makeCurrent}
                    </WriteButton>
                    <WriteButton
                      type="button"
                      variant={UIVariant.GHOST}
                      disabled={!writable}
                      aria-label={words.deleteVersion(item.no)}
                      onClick={() =>
                        void run(
                          () =>
                            api.deleteVersion({
                              documentId: document.id,
                              version: document.version,
                              no: item.no,
                            }),
                          true
                        )
                      }
                    >
                      ×
                    </WriteButton>
                  </span>
                )}
              </li>
            ))}
          </ol>
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            disabled={!writable}
            data-qa-native=""
            onClick={() =>
              void run(async () => {
                const outcome = await api.pickVersion({
                  documentId: document.id,
                  version: document.version,
                });
                if (outcome !== null) onVersionAdded(outcome);
              }, true)
            }
          >
            {words.newVersion}
          </WriteButton>
        </aside>
      </div>
    </Modal>
  );
};

export type { AttachmentViewerProps };
export { AttachmentViewer };
