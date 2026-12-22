import type { ReactElement } from "react";

import type { FileKind } from "@handijitcom/domain-attachment";

// Small line icons drawn in the text colour, so the package needs no icon set of its own.

const Svg = ({
  children,
  size = "1em",
}: {
  children: ReactElement | ReactElement[];
  size?: string;
}): ReactElement => (
  <svg
    className="hd-attachment-icon"
    viewBox="0 0 16 16"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
);

const PaperclipIcon = (): ReactElement => (
  <Svg>
    <path d="M13 7.5l-5.3 5.3a3 3 0 0 1-4.2-4.2l5.6-5.6a2 2 0 0 1 2.8 2.8L6.4 11.3a1 1 0 0 1-1.4-1.4l5-5" />
  </Svg>
);

const ScanIcon = (): ReactElement => (
  <Svg>
    <path d="M2 9h12M4 9V3h8v6M3 9v4h10V9" />
  </Svg>
);

const MoreIcon = (): ReactElement => (
  <Svg>
    <circle cx="3.5" cy="8" r="0.6" />
    <circle cx="8" cy="8" r="0.6" />
    <circle cx="12.5" cy="8" r="0.6" />
  </Svg>
);

const LockIcon = (): ReactElement => (
  <Svg>
    <rect x="3.5" y="7" width="9" height="6.5" rx="1" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
  </Svg>
);

const ChevronLeftIcon = (): ReactElement => (
  <Svg>
    <path d="M10 3L5 8l5 5" />
  </Svg>
);

const ChevronRightIcon = (): ReactElement => (
  <Svg>
    <path d="M6 3l5 5-5 5" />
  </Svg>
);

const MinusIcon = (): ReactElement => (
  <Svg>
    <path d="M3.5 8h9" />
  </Svg>
);

const PlusIcon = (): ReactElement => (
  <Svg>
    <path d="M3.5 8h9M8 3.5v9" />
  </Svg>
);

const RotateIcon = (): ReactElement => (
  <Svg>
    <path d="M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3" />
  </Svg>
);

const ExternalIcon = (): ReactElement => (
  <Svg>
    <path d="M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5" />
  </Svg>
);

const SaveIcon = (): ReactElement => (
  <Svg>
    <path d="M8 2v8M5 7l3 3 3-3M3 13h10" />
  </Svg>
);

const KIND_PATHS: Record<FileKind, string> = {
  image: "M3 3h10v10H3zM3 11l3-3 2 2 2-2 3 3M10.5 5.5h.01",
  pdf: "M4 2h5l3 3v9H4zM9 2v3h3M6 9h4M6 11.5h4",
  document: "M4 2h5l3 3v9H4zM9 2v3h3M6 8h4M6 10h4M6 12h2",
  spreadsheet: "M3 3h10v10H3zM3 6.5h10M3 10h10M7 3v10",
  presentation: "M2 3h12v8H2zM8 11v3M5.5 14h5",
  text: "M4 2h5l3 3v9H4zM9 2v3h3M6 8h4M6 10.5h4",
  data: "M4 4c0-1 8-1 8 0v8c0 1-8 1-8 0zM4 8c0 1 8 1 8 0",
  email: "M2 4h12v8H2zM2 4l6 5 6-5",
  archive: "M3 3h10v3H3zM4 6v7h8V6M7 8.5h2",
  media: "M3 3h10v10H3zM7 6v4l3-2z",
};

/** The icon of a file kind, drawn large on a card or in the viewer. */
const KindIcon = ({
  kind,
  size,
}: {
  kind: FileKind;
  size?: string;
}): ReactElement => (
  <Svg {...(size === undefined ? {} : { size })}>
    <path d={KIND_PATHS[kind]} />
  </Svg>
);

export {
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalIcon,
  KindIcon,
  LockIcon,
  MinusIcon,
  MoreIcon,
  PaperclipIcon,
  PlusIcon,
  RotateIcon,
  SaveIcon,
  ScanIcon,
};
