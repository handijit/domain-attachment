import { Button, IconButton, UIVariant } from "@handijitcom/ui";
import { useState } from "react";
import type { ReactElement } from "react";

import { useAttachmentTexts } from "./AttachmentTextsProvider";
import { MinusIcon, PlusIcon, RotateIcon } from "./icons";

/** A picture as it is, in per cent; the look moves by a step between the two ends. */
const PLAIN = 100;
const STEP = 10;
const LEAST = 50;
const MOST = 200;

type LookProps = {
  readonly name: string;
  readonly less: string;
  readonly more: string;
  readonly value: number;
  readonly onChange: (value: number) => void;
};

/** One side of the look: its name and value between a step down and a step up. */
const Look = ({
  name,
  less,
  more,
  value,
  onChange,
}: LookProps): ReactElement => {
  const { percent } = useAttachmentTexts().viewer;
  return (
    <div role="group" aria-label={name} className="hd-attachment-look">
      <IconButton
        icon={<MinusIcon />}
        label={less}
        disabled={value === LEAST}
        onClick={() => {
          onChange(value - STEP);
        }}
      />
      <span className="hd-attachment-look__value" aria-live="polite">
        {`${name} ${percent(value)}`}
      </span>
      <IconButton
        icon={<PlusIcon />}
        label={more}
        disabled={value === MOST}
        onClick={() => {
          onChange(value + STEP);
        }}
      />
    </div>
  );
};

/**
 * A picture with what changes how it is seen: its size, a turn, brightness and contrast. The file
 * is never touched and nothing is kept: the next picture is shown as it is.
 */
const ImageStage = ({
  image,
  title,
  heading,
}: {
  readonly image: string;
  readonly title: string;
  /** Over the picture, when two stand side by side. */
  readonly heading?: string | undefined;
}): ReactElement => {
  const words = useAttachmentTexts().viewer;
  const [actual, setActual] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [brightness, setBrightness] = useState(PLAIN);
  const [contrast, setContrast] = useState(PLAIN);
  const isPlain = brightness === PLAIN && contrast === PLAIN;
  return (
    <div className="hd-attachment-viewer__picture">
      {heading !== undefined && (
        <h3 className="hd-attachment-viewer__heading">{heading}</h3>
      )}
      <div className="hd-attachment-viewer__tools">
        <Look
          name={words.brightness}
          less={words.darker}
          more={words.brighter}
          value={brightness}
          onChange={setBrightness}
        />
        <Look
          name={words.contrast}
          less={words.lessContrast}
          more={words.moreContrast}
          value={contrast}
          onChange={setContrast}
        />
        <Button
          type="button"
          variant={UIVariant.GHOST}
          disabled={isPlain}
          onClick={() => {
            setBrightness(PLAIN);
            setContrast(PLAIN);
          }}
        >
          {words.resetLook}
        </Button>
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
      <div
        className={`hd-attachment-viewer__stage${actual ? " hd-attachment-viewer__stage--actual" : ""}`}
      >
        <img
          className="hd-attachment-viewer__image"
          src={image}
          alt={title}
          data-rotation={rotation}
          {...(isPlain
            ? {}
            : {
                style: {
                  filter: `brightness(${String(brightness)}%) contrast(${String(contrast)}%)`,
                },
              })}
        />
      </div>
    </div>
  );
};

export { ImageStage };
