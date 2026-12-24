import { formatBytes, formatDay, todayIso } from "@handijitcom/app-kit";
import { useReadOnly, WriteButton } from "@handijitcom/app-kit/react";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  IconButton,
  Menu,
  SkeletonRows,
  Spinner,
  UIVariant,
} from "@handijitcom/ui";
import type { MenuItem } from "@handijitcom/ui";
import { useMemo, useState } from "react";
import type {
  ClipboardEvent,
  DragEvent,
  KeyboardEvent,
  ReactElement,
} from "react";

import { hasFile } from "@handijitcom/domain-attachment";
import type {
  BytesFile,
  AttachmentApi,
  AttachmentDocument,
  EntityRef,
} from "@handijitcom/domain-attachment";

import { AttachmentViewer } from "./AttachmentViewer";
import { byDay, dayOfDocument } from "./document-day";
import { DocumentEditDialog } from "./DocumentEditDialog";
import type { DocumentCategory } from "./DocumentEditDialog";
import { useAttachmentTexts } from "./AttachmentTextsProvider";
import { KindIcon, LockIcon, MoreIcon, PaperclipIcon, ScanIcon } from "./icons";
import { ScanInboxDialog } from "./ScanInboxDialog";
import { useAttachments } from "./useAttachments";

type AttachmentPanelProps = {
  /** The module as the page sees it (`createAttachmentClient`, or the memory API in tests). */
  api: AttachmentApi;
  /** The record whose documents are shown. */
  entity: EntityRef;
  /** The program's document types, for the edit dialog and the cards. */
  categories?: readonly DocumentCategory[];
  /** The type given to files added here (a "Faturalar" panel under an expense). */
  defaultCategory?: string;
  /** The heading; default "Belgeler". */
  title?: string;
  /** The company's IANA time zone, in which days are shown; default `Europe/Istanbul`. */
  timeZone?: string;
  /** Today, `YYYY-MM-DD`, for expired documents; default today in `timeZone`. */
  today?: string;
  /** Called with the documents after every load (to refresh a count elsewhere). */
  onChange?: (documents: AttachmentDocument[]) => void;
  /** Whether the card of a file that is not an image has an "Aç" button. Default false: the menu's. */
  hasOpenButton?: boolean;
  /**
   * Whether "Dosya ekle" is the view's primary button. Default true; false inside a page that has a primary
   * action of its own (a view has one).
   */
  isAddPrimary?: boolean;
  /**
   * Whether a document whose file is not there yet can be written down ("Dosyasız ekle"): its type,
   * number and days are kept and its file added later. Default true; false in a panel of pictures.
   */
  canAddWithoutFile?: boolean;
  /** A sentence under a picture in the viewer (a clinic's "Görüntüleme içindir."). Default none. */
  viewerNote?: string;
  testId?: string;
};

const readDropped = async (files: readonly File[]): Promise<BytesFile[]> =>
  Promise.all(
    files.map(async (file) => ({
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
    }))
  );

/**
 * A record's documents: cards with thumbnails, adding by dialog, drag and drop, paste and the
 * scan inbox, the viewer, editing, new versions, locking, saving a copy and undoable removal.
 * While the program is read-only (`@handijitcom/app-kit`'s `ReadOnlyProvider`) everything that
 * writes is greyed with the reason; viewing, opening and saving copies stay open.
 */
const AttachmentPanel = ({
  api,
  entity,
  categories,
  defaultCategory,
  title,
  timeZone,
  today = todayIso(undefined, timeZone),
  onChange,
  hasOpenButton = false,
  isAddPrimary = true,
  canAddWithoutFile = true,
  viewerNote,
  testId = "attachment-panel",
}: AttachmentPanelProps): ReactElement => {
  const texts = useAttachmentTexts();
  const words = texts.panel;
  const readOnly = useReadOnly();
  const attachments = useAttachments({
    api,
    entity,
    ...(onChange === undefined ? {} : { onChange }),
    fallbackError: words.unexpected,
  });
  const { notice } = attachments;
  const documents = useMemo(
    () =>
      attachments.documents === null
        ? null
        : byDay(attachments.documents, timeZone),
    [attachments.documents, timeZone]
  );
  const [dragging, setDragging] = useState(false);
  const zone = timeZone === undefined ? {} : { timeZone };
  const [viewing, setViewing] = useState<string | null>(null);
  const [editing, setEditing] = useState<AttachmentDocument | null>(null);
  const [isWriting, setIsWriting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [refused, setRefused] = useState(false);
  const extras =
    defaultCategory === undefined ? {} : { category: defaultCategory };
  const labelOf = (category: string): string =>
    categories?.find((option) => option.value === category)?.label ?? category;

  const addBytes = (files: readonly File[]): void => {
    if (files.length === 0) return;
    if (readOnly !== null) {
      setRefused(true);
      return;
    }
    void attachments.attach(async () =>
      api.attachBytes({ entity, files: await readDropped(files), ...extras })
    );
  };

  const onDrop = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
    setDragging(false);
    addBytes([...event.dataTransfer.files]);
  };

  const onPaste = (event: ClipboardEvent<HTMLElement>): void => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) return;
    event.preventDefault();
    addBytes(files);
  };

  const isWritable = (document: AttachmentDocument): boolean =>
    readOnly === null && !document.locked;

  /** Another version; the first one of a document written down without its file. */
  const addVersion = (document: AttachmentDocument): void =>
    void attachments.attach(async () => {
      const outcome = await api.pickVersion({
        documentId: document.id,
        version: document.version,
      });
      return outcome === null ? [] : [outcome];
    });

  const menuOf = (document: AttachmentDocument): MenuItem[] => {
    const writable = isWritable(document);
    const ofFile: MenuItem[] = [
      {
        id: "view",
        label: words.view,
        onSelect: () => {
          setViewing(document.id);
        },
      },
      {
        id: "open",
        label: words.openExternal,
        isDisabled: document.fileProblem !== undefined,
        onSelect: () => {
          openFile(document);
        },
      },
      {
        id: "save",
        label: words.saveAs,
        isDisabled: document.fileProblem !== undefined,
        onSelect: () =>
          void attachments.mutate(() =>
            api.saveAs({ documentId: document.id })
          ),
      },
    ];
    return [
      ...(hasFile(document) ? ofFile : []),
      {
        id: "edit",
        label: words.edit,
        isDisabled: !writable,
        onSelect: () => {
          setEditing(document);
        },
      },
      {
        id: "version",
        label: hasFile(document) ? words.newVersion : words.addFile,
        isDisabled: !writable,
        onSelect: () => {
          addVersion(document);
        },
      },
      {
        id: "lock",
        label: document.locked ? words.unlock : words.lock,
        isDisabled: readOnly !== null,
        onSelect: () =>
          void attachments.mutate(() =>
            api.setLocked({
              documentId: document.id,
              version: document.version,
              locked: !document.locked,
            })
          ),
      },
      {
        id: "remove",
        label: words.remove,
        isDanger: true,
        isDisabled: !writable,
        onSelect: () => void attachments.remove(document),
      },
    ];
  };

  const openFile = (document: AttachmentDocument): void =>
    void attachments.mutate(() => api.open({ documentId: document.id }));

  const onCardKey = (
    event: KeyboardEvent<HTMLElement>,
    document: AttachmentDocument
  ): void => {
    if (event.key !== "Delete" || readOnly !== null || document.locked) return;
    event.preventDefault();
    void attachments.remove(document);
  };

  const noticeView = (): ReactElement | null => {
    if (refused)
      return (
        <Alert
          tone="warning"
          action={
            <Button
              type="button"
              variant={UIVariant.GHOST}
              onClick={() => setRefused(false)}
            >
              {words.dismiss}
            </Button>
          }
        >
          {words.readOnlyDrop}
        </Alert>
      );
    if (notice === null) return null;
    const close = (
      <Button
        type="button"
        variant={UIVariant.GHOST}
        onClick={attachments.dismissNotice}
      >
        {words.dismiss}
      </Button>
    );
    if (notice.kind === "removed")
      return (
        <Alert
          tone="info"
          action={
            <Button
              type="button"
              variant={UIVariant.GHOST}
              onClick={() => void attachments.undoRemove()}
            >
              {words.undo}
            </Button>
          }
        >
          {words.removed(notice.document.title)}
        </Alert>
      );
    if (notice.kind === "error")
      return (
        <Alert tone="danger" title={words.failed} action={close}>
          {notice.message}
        </Alert>
      );
    if (notice.rejected.length > 0)
      return (
        <Alert
          tone="danger"
          title={words.rejected(notice.rejected.length)}
          action={close}
        >
          <ul className="hd-attachment-notice">
            {notice.rejected.map((item, index) => (
              <li key={`${item.fileName}-${String(index)}`}>{item.message}</li>
            ))}
            {notice.added > 0 && <li>{words.added(notice.added)}</li>}
          </ul>
        </Alert>
      );
    return (
      <Alert
        tone={notice.existing.length > 0 ? "info" : "success"}
        action={close}
      >
        {[
          ...(notice.added > 0 ? [words.added(notice.added)] : []),
          ...notice.existing.map((name) => words.existing(name)),
        ].join(" ")}
      </Alert>
    );
  };

  const content = (): ReactElement => {
    if (attachments.loadError !== null)
      return (
        <EmptyState
          tone="error"
          size="sm"
          title={words.loadFailed}
          description={attachments.loadError}
          action={
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => void attachments.refresh()}
            >
              {words.retry}
            </Button>
          }
        />
      );
    if (documents === null) return <SkeletonRows count={3} />;
    if (documents.length === 0)
      return (
        <EmptyState
          size="sm"
          icon={<PaperclipIcon />}
          title={words.emptyTitle}
          description={words.emptyText}
        />
      );
    return (
      <ul className="hd-attachment-cards">
        {documents.map((document) => {
          const thumbnail =
            document.current === null
              ? null
              : (attachments.thumbnails[document.current.hash] ?? null);
          const expired =
            document.expiresOn !== null && document.expiresOn < today;
          return (
            <li key={document.id} className="hd-attachment-card">
              <button
                type="button"
                className="hd-attachment-card__open"
                data-testid={`attachment-card-${String(document.id)}`}
                disabled={!hasFile(document) && !isWritable(document)}
                onClick={() => {
                  if (hasFile(document)) setViewing(document.id);
                  else setEditing(document);
                }}
                onKeyDown={(event) => {
                  onCardKey(event, document);
                }}
              >
                <span className="hd-attachment-card__thumb">
                  {document.current === null ? (
                    <PaperclipIcon />
                  ) : thumbnail === null ? (
                    <KindIcon kind={document.current.kind} size="2em" />
                  ) : (
                    <img src={thumbnail} alt="" />
                  )}
                </span>
                <span className="hd-attachment-card__title">
                  {document.title}
                </span>
                <span className="hd-attachment-card__meta">
                  {[
                    document.category === "" && document.current !== null
                      ? texts.files.kinds[document.current.kind]
                      : labelOf(document.category),
                    document.current === null
                      ? document.number
                      : formatBytes(document.current.size),
                    formatDay(dayOfDocument(document, timeZone)),
                  ]
                    .filter((part) => part !== "")
                    .join(" · ")}
                </span>
              </button>
              <span className="hd-attachment-card__badges">
                {document.current === null && (
                  <Badge tone="warning">{words.noFile}</Badge>
                )}
                {document.fileProblem !== undefined && (
                  <Badge tone="danger">{words.fileMissing}</Badge>
                )}
                {document.locked && (
                  <Badge tone="neutral" icon={<LockIcon />}>
                    {words.locked}
                  </Badge>
                )}
                {document.current !== null && document.versionCount > 1 && (
                  <Badge tone="info">
                    {words.version(document.current.no)}
                  </Badge>
                )}
                {document.expiresOn !== null && (
                  <Badge tone={expired ? "danger" : "neutral"}>
                    {expired
                      ? words.expired
                      : words.expires(formatDay(document.expiresOn))}
                  </Badge>
                )}
              </span>
              {document.fileProblem !== undefined && (
                <p className="hd-attachment-card__problem">
                  {document.fileProblem}
                </p>
              )}
              {document.current === null && (
                <span className="hd-attachment-card__action">
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    aria-label={words.addFileNamed(document.title)}
                    disabled={document.locked || attachments.busy}
                    data-qa-native=""
                    onClick={() => {
                      addVersion(document);
                    }}
                  >
                    {words.addFile}
                  </WriteButton>
                </span>
              )}
              {hasOpenButton &&
                document.current !== null &&
                document.current.kind !== "image" && (
                  <span className="hd-attachment-card__action">
                    <Button
                      type="button"
                      variant={UIVariant.SECONDARY}
                      aria-label={words.openNamed(document.title)}
                      disabled={document.fileProblem !== undefined}
                      data-qa-native=""
                      onClick={() => {
                        openFile(document);
                      }}
                    >
                      {words.open}
                    </Button>
                  </span>
                )}
              <Menu
                label={words.actions(document.title)}
                items={menuOf(document)}
                align="end"
                trigger={
                  <IconButton
                    icon={<MoreIcon />}
                    label={words.actions(document.title)}
                    size="sm"
                  />
                }
              />
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <section
      className={`hd-attachment-panel${dragging ? " hd-attachment-panel--dragging" : ""}`}
      aria-label={title ?? words.title}
      data-testid={testId}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDragging(false);
      }}
      onDrop={onDrop}
      onPaste={onPaste}
    >
      <header className="hd-attachment-panel__header">
        <h2 className="hd-attachment-panel__title">
          {title ?? words.title}
          {documents !== null && documents.length > 0 && (
            <span className="hd-attachment-muted">
              {" "}
              · {words.count(documents.length)}
            </span>
          )}
        </h2>
        {attachments.busy && <Spinner size="sm" label={words.busy} />}
        {api.scans !== undefined && (
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            startIcon={<ScanIcon />}
            onClick={() => {
              setScanning(true);
            }}
          >
            {words.addScan}
          </WriteButton>
        )}
        {canAddWithoutFile && (
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => {
              setIsWriting(true);
            }}
          >
            {words.addWithoutFile}
          </WriteButton>
        )}
        <WriteButton
          type="button"
          variant={isAddPrimary ? UIVariant.PRIMARY : UIVariant.SECONDARY}
          startIcon={<PaperclipIcon />}
          disabled={attachments.busy}
          data-qa-native=""
          onClick={() =>
            void attachments.attach(() => api.pick({ entity, ...extras }))
          }
        >
          {words.add}
        </WriteButton>
      </header>
      {noticeView()}
      {content()}
      {dragging && (
        <div className="hd-attachment-panel__drop" aria-hidden="true">
          {words.dropHint}
        </div>
      )}
      {viewing !== null && documents !== null && (
        <AttachmentViewer
          api={api}
          documents={documents}
          documentId={viewing}
          {...zone}
          {...(viewerNote === undefined ? {} : { note: viewerNote })}
          onClose={() => {
            setViewing(null);
          }}
          onChanged={() => void attachments.refresh()}
          onVersionAdded={(outcome) =>
            void attachments.attach(async () => [outcome])
          }
        />
      )}
      {editing !== null && (
        <DocumentEditDialog
          document={editing}
          {...zone}
          {...(categories === undefined ? {} : { categories })}
          onSave={(patch) =>
            attachments.mutate(() =>
              api.update({
                documentId: editing.id,
                version: editing.version,
                patch,
              })
            )
          }
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
      {isWriting && (
        <DocumentEditDialog
          document={null}
          {...zone}
          {...(categories === undefined ? {} : { categories })}
          {...(defaultCategory === undefined ? {} : { defaultCategory })}
          onSave={(details) =>
            attachments.mutate(() => api.create({ entity, ...details }))
          }
          onClose={() => {
            setIsWriting(false);
          }}
        />
      )}
      {scanning && api.scans !== undefined && (
        <ScanInboxDialog
          scans={api.scans}
          {...zone}
          onClose={() => {
            setScanning(false);
          }}
          onAttach={(ids) => {
            setScanning(false);
            const scans = api.scans as NonNullable<AttachmentApi["scans"]>;
            void attachments.attach(() =>
              scans.attach({ entity, ids, ...extras })
            );
          }}
        />
      )}
    </section>
  );
};

export type { AttachmentPanelProps };
export { AttachmentPanel };
