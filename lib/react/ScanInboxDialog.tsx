import { formatBytes, formatDateTime } from "@handijitcom/app-kit";
import {
  Button,
  Checkbox,
  EmptyState,
  IconButton,
  Modal,
  Spinner,
  UIVariant,
} from "@handijitcom/ui";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";

import type { AttachmentApi, ScanFile } from "@handijitcom/domain-attachment";

import { useAttachmentTexts } from "./AttachmentTextsProvider";
import { KindIcon } from "./icons";

type ScanInboxDialogProps = {
  /** The inbox (the page API's `scans`). */
  scans: NonNullable<AttachmentApi["scans"]>;
  /** Attaches the chosen scans; the dialog closes after. */
  onAttach: (ids: string[]) => void;
  onClose: () => void;
  /** The company's IANA time zone, in which times are shown; default `Europe/Istanbul`. */
  timeZone?: string;
};

/** The scans waiting in the scanner's folder: pick some to attach, or set one aside. */
const ScanInboxDialog = ({
  scans,
  onAttach,
  onClose,
  timeZone,
}: ScanInboxDialogProps): ReactElement => {
  const zone = timeZone === undefined ? {} : { timeZone };
  const texts = useAttachmentTexts();
  const words = texts.scans;
  const [round, setRound] = useState(0);
  const [listed, setListed] = useState<{
    round: number;
    files: ScanFile[];
  } | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  // A listing of an earlier round reads as still loading.
  const files = listed?.round === round ? listed.files : null;

  useEffect(() => {
    let live = true;
    scans.list().then(
      (found) => {
        if (live) setListed({ round, files: found });
      },
      () => {
        if (live) setListed({ round, files: [] });
      }
    );
    return () => {
      live = false;
    };
  }, [scans, round]);

  const load = (): void => {
    setRound((before) => before + 1);
  };

  const toggle = (id: string): void => {
    setChosen((before) => {
      const next = new Set(before);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const dismiss = async (id: string): Promise<void> => {
    await scans.dismiss(id);
    setChosen((before) => new Set([...before].filter((name) => name !== id)));
    load();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={words.title}
      closeLabel={texts.viewer.close}
      description={words.description}
      size="lg"
      testId="attachment-scans"
      footer={
        <>
          <Button type="button" variant={UIVariant.GHOST} onClick={load}>
            {words.refresh}
          </Button>
          <Button type="button" variant={UIVariant.SECONDARY} onClick={onClose}>
            {words.cancel}
          </Button>
          <Button
            type="button"
            variant={UIVariant.PRIMARY}
            disabled={chosen.size === 0}
            onClick={() => {
              onAttach([...chosen]);
            }}
          >
            {words.attach(chosen.size)}
          </Button>
        </>
      }
    >
      {files === null ? (
        <Spinner label={texts.viewer.loading} />
      ) : files.length === 0 ? (
        <EmptyState title={words.title} description={words.empty} size="sm" />
      ) : (
        <ul className="hd-attachment-scans">
          {files.map((file) => (
            <li key={file.id} className="hd-attachment-scans__row">
              <KindIcon kind={file.kind} />
              <Checkbox
                className="hd-attachment-scans__check"
                label={file.id}
                hint={`${texts.files.kinds[file.kind]} · ${formatBytes(file.size)} · ${formatDateTime(file.modifiedAt, zone)}`}
                checked={chosen.has(file.id)}
                onChange={() => {
                  toggle(file.id);
                }}
              />
              <IconButton
                icon={<span aria-hidden="true">×</span>}
                label={words.dismiss(file.id)}
                size="sm"
                onClick={() => void dismiss(file.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
};

export type { ScanInboxDialogProps };
export { ScanInboxDialog };
