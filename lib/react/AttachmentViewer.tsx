import { formatBytes, formatDateTime, formatDay } from "@handijitcom/app-kit";
import { WriteButton } from "@handijitcom/app-kit/react";
import { isServiceError } from "@handijitcom/data";
import {
  Alert,
  Badge,
  Button,
  IconButton,
  Modal,
  Select,
  Spinner,
  UIVariant,
} from "@handijitcom/ui";
import { useCallback, useEffect, useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";

import { hasFile } from "@handijitcom/domain-attachment";
import type {
  AttachOutcome,
  AttachmentApi,
  AttachmentDocument,
  AttachmentVersion,
} from "@handijitcom/domain-attachment";

import { useAttachmentTexts } from "./AttachmentTextsProvider";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalIcon,
  KindIcon,
  SaveIcon,
} from "./icons";
import { ImageStage } from "./ImageStage";
import { dayOfDocument } from "./document-day";
import { usePreview } from "./usePreview";
import type { Shown } from "./usePreview";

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
  /** A sentence under the picture (a clinic's "Görüntüleme içindir."). Default none. */
  note?: string;
  /** Called with the outcome of a new version (to show a refusal). */
  onVersionAdded?: (outcome: AttachOutcome) => void;
};

/**
 * A document's preview in a window: the image fitted or at full size, turned in steps of 90°,
 * brighter or with more contrast (seen only: the file is never changed), beside another of the
 * record's images when one is chosen; or the thumbnail and the file's details for what a page
 * cannot draw; its versions; and stepping through the record's documents with ← and →.
 */
const AttachmentViewer = ({
  api,
  documents: listed,
  documentId,
  timeZone,
  note,
  onClose,
  onChanged = () => undefined,
  onVersionAdded = () => undefined,
}: AttachmentViewerProps): ReactElement | null => {
  const texts = useAttachmentTexts();
  const words = texts.viewer;
  const zone = timeZone === undefined ? {} : { timeZone };
  const [shownId, setShownId] = useState(documentId);
  const [no, setNo] = useState<number | undefined>(undefined);
  const [besideId, setBesideId] = useState("");
  const [versions, setVersions] = useState<AttachmentVersion[]>([]);
  const [failure, setFailure] = useState<string | null>(null);

  // One written down before its file is there has nothing to see.
  const documents = listed.filter(hasFile);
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
  const shown = usePreview(
    api,
    { documentId: shownId, no, key: previewKey },
    texts.panel.unexpected
  ) as Shown;
  // The image it is seen beside; none when it is itself, or went from the list.
  const beside = documents.find(
    ({ id }) => id === besideId && besideId !== shownId
  );
  const besideShown = usePreview(
    api,
    beside === undefined
      ? null
      : {
          documentId: beside.id,
          key: `${beside.id}:${String(beside.current.no)}`,
        },
    texts.panel.unexpected
  );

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

  const dayOf = (of: AttachmentDocument): string =>
    formatDay(dayOfDocument(of, timeZone));
  const others =
    document.current.kind === "image"
      ? documents.filter(
          ({ id, current }) => id !== document.id && current.kind === "image"
        )
      : [];

  const pictureOf = (
    of: AttachmentDocument,
    seen: Shown,
    key: string
  ): ReactElement => {
    if (seen.state === "loading") return <Spinner label={words.loading} />;
    if (seen.state === "failed")
      return (
        <Alert tone="danger" title={texts.panel.failed}>
          {seen.message}
        </Alert>
      );
    const { preview } = seen;
    if (preview.image !== null)
      return (
        <ImageStage
          key={key}
          image={preview.image}
          title={of.title}
          heading={
            beside === undefined
              ? undefined
              : words.compared(of.title, dayOf(of))
          }
        />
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
      <div
        className={`hd-attachment-viewer${beside === undefined ? "" : " hd-attachment-viewer--beside"}`}
        onKeyDown={onKeyDown}
      >
        <div className="hd-attachment-viewer__main">
          {others.length > 0 && (
            <div className="hd-attachment-viewer__compare">
              <span aria-hidden="true">{words.compare}</span>
              <Select<string>
                label={words.compare}
                options={[
                  { value: "", label: words.compareNone },
                  ...others.map((each) => ({
                    value: each.id,
                    label: words.compareWith(each.title, dayOf(each)),
                  })),
                ]}
                value={beside?.id ?? ""}
                onChange={setBesideId}
              />
            </div>
          )}
          {failure !== null && (
            <Alert tone="danger" title={texts.panel.failed}>
              {failure}
            </Alert>
          )}
          <div className="hd-attachment-viewer__pictures">
            {pictureOf(document, shown, previewKey)}
            {beside !== undefined &&
              besideShown !== null &&
              pictureOf(beside, besideShown, beside.id)}
          </div>
          {note !== undefined && document.current.kind === "image" && (
            <p className="hd-attachment-muted">{note}</p>
          )}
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
            {version.kind === "image" && (
              <>
                <dt>{words.takenOn}</dt>
                <dd>{dayOf(document)}</dd>
              </>
            )}
            <dt>{words.addedAt}</dt>
            <dd>{formatDateTime(version.createdAt, zone)}</dd>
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
