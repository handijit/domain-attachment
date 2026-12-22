import {
  Button,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Modal,
  Select,
  Textarea,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FormEvent, ReactElement } from "react";

import {
  MAX_CATEGORY,
  MAX_NOTE,
  MAX_NUMBER,
  MAX_TITLE,
} from "@handijitcom/domain-attachment";
import type {
  DocumentPatch,
  AttachmentDocument,
} from "@handijitcom/domain-attachment";

import { useAttachmentTexts } from "./AttachmentTextsProvider";

/** A document type the program offers (`{ value: "fatura", label: "Fatura" }`). */
type DocumentCategory = { value: string; label: string };

type DocumentEditDialogProps = {
  document: AttachmentDocument;
  /** The program's document types; without them the type is free text. */
  categories?: readonly DocumentCategory[];
  /** Saves the patch; resolves true when it was saved (the dialog then closes itself). */
  onSave: (patch: DocumentPatch) => Promise<boolean>;
  onClose: () => void;
};

const NONE = "\u0000";

/** The dialog that edits a document's name, type, number, issue and expiry days and note. */
const DocumentEditDialog = ({
  document,
  categories,
  onSave,
  onClose,
}: DocumentEditDialogProps): ReactElement => {
  const allTexts = useAttachmentTexts();
  const texts = allTexts.edit;
  const [title, setTitle] = useState(document.title);
  const [category, setCategory] = useState(document.category);
  const [note, setNote] = useState(document.note);
  const [number, setNumber] = useState(document.number);
  const [issuedOn, setIssuedOn] = useState(document.issuedOn ?? "");
  const [expiresOn, setExpiresOn] = useState(document.expiresOn ?? "");
  const [error, setError] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (title.trim() === "") {
      setError(texts.nameRequired);
      return;
    }
    setSaving(true);
    const saved = await onSave({
      title: title.trim(),
      category: category.trim(),
      note: note.trim(),
      number: number.trim(),
      issuedOn: issuedOn === "" ? null : issuedOn,
      expiresOn: expiresOn === "" ? null : expiresOn,
    });
    setSaving(false);
    if (saved) onClose();
  };

  const options = [
    { value: NONE, label: texts.categoryNone },
    ...(categories ?? []).map((option) => ({
      value: option.value,
      label: option.label,
    })),
    // A type the document has but the program no longer offers stays selectable.
    ...(category !== "" &&
    !(categories ?? []).some((option) => option.value === category)
      ? [{ value: category, label: category }]
      : []),
  ];

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={texts.title}
      closeLabel={allTexts.viewer.close}
      testId="attachment-edit"
      footer={
        <>
          <Button type="button" variant={UIVariant.SECONDARY} onClick={onClose}>
            {texts.cancel}
          </Button>
          <Button
            variant={UIVariant.PRIMARY}
            type="submit"
            form="attachment-edit-form"
            isLoading={saving}
          >
            {texts.save}
          </Button>
        </>
      }
    >
      <form
        id="attachment-edit-form"
        className="hd-attachment-form"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <Field
          label={texts.name}
          isRequired
          {...(error === undefined ? {} : { error })}
        >
          {(props) => (
            <Input
              {...props}
              value={title}
              maxLength={MAX_TITLE}
              data-ui-autofocus=""
              onChange={(event) => {
                setTitle(event.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
        {categories === undefined ? (
          <Field label={texts.category}>
            {(props) => (
              <Input
                {...props}
                value={category}
                maxLength={MAX_CATEGORY}
                onChange={(event) => {
                  setCategory(event.target.value);
                }}
              />
            )}
          </Field>
        ) : (
          <Select
            label={texts.category}
            options={options}
            value={category === "" ? NONE : category}
            onChange={(value) => {
              setCategory(value === NONE ? "" : value);
            }}
          />
        )}
        <Field label={texts.number}>
          {(props) => (
            <Input
              {...props}
              value={number}
              maxLength={MAX_NUMBER}
              onChange={(event) => {
                setNumber(event.target.value);
              }}
            />
          )}
        </Field>
        <FormGrid>
          <FormGridItem span={6}>
            <Field label={texts.issuedOn}>
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  value={issuedOn}
                  onChange={(event) => {
                    setIssuedOn(event.target.value);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label={texts.expiresOn} hint={texts.expiresHint}>
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  value={expiresOn}
                  onChange={(event) => {
                    setExpiresOn(event.target.value);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        </FormGrid>
        <Field label={texts.note}>
          {(props) => (
            <Textarea
              {...props}
              value={note}
              maxLength={MAX_NOTE}
              rows={3}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          )}
        </Field>
      </form>
    </Modal>
  );
};

export type { DocumentCategory, DocumentEditDialogProps };
export { DocumentEditDialog };
