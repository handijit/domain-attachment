# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.0.0] - 2026-12-24

### Changed

- **Breaking:** `AttachmentDocument.current` is null while a document has no file. `hasFile(document)` tells the
  two apart (`DocumentWithFile`). No schema step: the documents of an earlier version all have theirs.
- **Breaking:** `AttachmentPageService` and `AttachmentApi` have `create`; the bridge carries it.

### Added

- A document whose file is not there yet is written down with its type, number and days ("Dosyasız ekle"): its
  expiry day is watched, and its file is added later as its first version
  ("Dosyasını ekle"). `createDocument` takes no `file`, the service and the page have `create`, and opening
  such a document is refused with `noFile`. `AttachmentPanel canAddWithoutFile={false}` leaves it out where only
  pictures are kept.
- A required type asks for the file itself, as before. One followed by its number and days (a licence, a health
  report, a policy) is marked `{ category, withoutFile: true }` in `requiredDocuments` and
  `requiredDocumentsStatus`: a document without its file then meets it. `isHeldFor` answers it for one document.

## [1.12.0] - 2026-12-23

### Added

- A picture has a "Çekim tarihi" (`takenOn`, schema step 2: a column that may be empty): the edit window shows the
  day its camera wrote or the day it was added until somebody corrects it. The cards, the viewer and the picture
  beside show it, and the panel lists the newest first by it. "Veriliş tarihi" stays a field of its own: a
  photographed certificate has both.

### Fixed

- A card's "…" button is seen over a picture of any colour, and the type list in the edit window has its name over it.

## [1.11.0] - 2026-12-22

### Added

- The viewer shows a picture brighter, darker or with another contrast, in steps, and "Sıfırla" shows it as it
  is. Only what is seen changes: the file is not touched and nothing is kept.
- "Karşılaştır" shows another of the record's pictures beside the open one, each with its title, its day (when
  it was taken, else when it was added) and its own size, turn, brightness and contrast.
- `AttachmentPanel viewerNote` and `AttachmentViewer note`: a sentence of the program's under a picture.

## [1.10.0] - 2026-12-22

### Added

- The document's window asks for its number ("Belge no") and the day it was issued ("Veriliş tarihi"): the record
  kept both and no screen wrote them. New texts `edit.number` and `edit.issuedOn`.

## [1.9.3] - 2026-12-22

### Fixed

- `AttachmentPanel` with documents in it: the list stands a full step (16 px) under the header, and a
  document is a tile without a frame of its own, so its picture, words and buttons line up with the
  page's card instead of touching the edge of a card inside it.

## [1.9.2] - 2026-12-22

### Fixed

- Taking a file's words out of the search index could leave the connection's last rowid past 2^53; on
  Node 26 indexing a file again, a cleanup and a rebuild then failed ("Value is too large to be
  represented as a JavaScript number"). The deletes go through data's `deleteFromSearchIndex`.

### Changed

- Requires @handijitcom/data ^2.15.0.

## [1.9.1] - 2026-12-22

### Changed

- `@handijitcom/app-kit` 8 is accepted beside 7: nothing this package uses changed in it.

## [1.9.0] - 2026-12-22

### Added

- `/electron`: `createAttachmentExtension({ channel, electron: { app, nativeImage, shell } })`, main's half of
  the attachments as app-kit's `startProgram({ extension })` takes it. It opens the company's files folder
  (sealed in an encrypted program), refuses writes while the license is read-only, clears the copies opened
  outside at the quit and at the next start, and tries again after a start whose data did not open. The
  engines' own copies of this code go. Needs `zod`, an optional peer.

## [1.8.1] - 2026-12-22

### Fixed

- No button of the package sends the form it stands in by itself: each says its type, and lint
  (`handijit/button-has-type`, `@handijitcom/config` 1.6) refuses one that does not.

## [1.8.0] - 2026-12-22

### Added

- `AttachmentPanel`'s `isAddPrimary`: false draws "Dosya ekle" as a secondary button, for a page that has a
  primary action of its own. Default true, as before.

## [1.7.1] - 2026-12-22

### Fixed

- The buttons whose effect is the operating system's (add a file, open, save a copy, a new version) carry ui's
  `data-qa-native` mark, so `@handijitcom/qa` does not press them and wait on a native window.

## [1.7.0] - 2026-12-22

### Added

- `ATTACHMENT_MODULE` names its files itself (`files`, engine-kit 2.5): an engine that declares the module has
  its attachments in every backup without passing `attachments`. Each file carries the name the user added it by,
  so a backup without it says which one is missing; a thumbnail is derived and never counts as missing.
- `attachmentFiles(db)`: the same list for a data host without engine-kit.

### Changed

- `@handijitcom/data` 2.11 or later.

## [1.6.0] - 2026-12-22

### Added

- `AttachmentService.list` says which documents cannot be opened: `AttachmentDocument.fileProblem`, main's
  sentence, when the current version's file is not in the files folder. The panel marks such a card
  ("Dosyası yok"), shows the sentence and greys opening and saving it.
- `AttachmentPanel`'s `hasOpenButton`: an "Aç" button on the card of every file that is not an image.
  Default false: the menu opens it, as before.

### Fixed

- `openCopy` refuses a type that runs code (`openBlocked`), not only when it is attached: a record may
  come from a restored backup.
- The panel's read-only sentence spoke of a subscription; it now says to contact Han Dijit.

## [1.5.0] - 2026-12-22

### Added

- `createFileStore({ dataKey })`: files, thumbnails and partial files are encrypted on the disk with the key of
  an encrypted data file. Records, hashes and sizes stay those of the content. `sealPlain()` encrypts
  what an earlier version left plain. Without `dataKey` nothing changes.
- `FileStore.isEncrypted`, `copyTo`, `mirrorTo`; `dataKey` on `copyStoredFiles` and `relocateFilesFolder`.
- `AttachmentService.archiveData()`: a zip's files with their contents; `archiveEntries` refuses an
  encrypted store, whose files on the disk are not the content.

### Changed

- `@handijitcom/data` 2.10 or later.

## [1.4.0] - 2026-12-22

### Added

- `moveSubject(type, fromId, toId, reason?)`: when two cards become one, moves the documents
  attached to the card inside the merge's transaction (`SubjectMover`, `SubjectMove`).

## [1.3.4] - 2026-12-19

### Changed

- Works with `@handijitcom/app-kit` 7 (peer `|| ^7.0.0`): the license-key model (D43) changes only
  a program's start, frame and settings, nothing this package uses.
- Doc comments name the license (not the trial or the subscription) as what makes the program read-only.

## [1.3.3] - 2026-12-18

### Changed

- Works with `@handijitcom/app-kit` 6 (peer `|| ^6.0.0`): Back is now the shell's (owner, 18 Dec 2026, S1).

## [1.3.2] - 2026-12-16

### Changed

- Accepts `@handijitcom/app-kit` 5 (peer `^1.0.0 || ^2.0.0 || ^3.0.0 || ^4.0.0 || ^5.0.0`): 5 changes only the program frame
  (D41: Eklentiler in the menu, the sign-in gate), nothing this package uses.

## [1.3.1] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 4 (peer `^1.0.0 || ^2.0.0 || ^3.0.0 || ^4.0.0`): 4.0 removed only the feature
  switches and the menu limit, which this package never used.

## [1.3.0] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 3 (peer `^1.0.0 || ^2.0.0 || ^3.0.0`); tests run
  against it. The smoke test installs the peers at the lockfile's versions
  (`@handijitcom/config`'s `handijit-smoke-install`).

## [1.2.0] - 2026-12-15

### Changed

- Accepts the new majors; tests and the smoke test run against ui 4 and app-kit 2. Peers:
  `@handijitcom/ui` `^3.20.0 || ^4.0.0` and `@handijitcom/app-kit` `^1.0.0 || ^2.0.0`.

## [1.1.1] - 2026-12-14

### Fixed

- **Every attachment call through the data process ended the process** (oto-servis audit D01:
  photos, signatures and every printout with images failed with "An object could not be
  cloned"). `attachmentOps` answered with `@handijitcom/data`'s async `createServiceDispatcher`,
  so the data host posted a promise. It now uses `createSyncServiceDispatcher` (data 2.3.0) and
  answers the `ServiceReply` itself. The tests reach the ops as the data process's port does
  (at once, through structured clone), and a test checks that every call's answer is neither a
  promise nor anything the port cannot copy.

### Changed

- Peer `@handijitcom/data` is now `^2.3.0`.

## [1.1.0] - 2026-12-13

### Added

- `ATTACHMENT_MODULE` from `/sqlite`: the module (`attachment`) for `@handijitcom/engine-kit`'s migration
  chain, so an engine declares it without an adapter.

## [1.0.0] - 2026-12-12

First release under the `@handijitcom` scope: previously `@handijit/domain-attachment` 0.3.3,
unpublished and used by no program, so the owner's decisions of 12 December 2026 are taken here
instead of in a later major: English names, the `attachment_` prefix, the data contract's
refusal codes, one schema step, `@handijitcom/ui` 3, and the service engine's revised
`attachments` module (its Ek A leaves the customer document folder for a later version). The six
entries are the same. An archive build (with its archive peers) and this one were run side by
side on 105,578 calls: random calls of the pure functions and 300 random scenarios of 40 store
calls on SQLite (ids mapped); they differ only in `readExifDate` for years whose local mean time
offset has seconds (year 50 and the like), where `@handijitcom/date` now reads the wall clock
exactly. [The README's migration table](./README.md#migrating-from-handijitdomain-attachment)
lists each rename.

### Changed

- **Renamed** to `@handijitcom/domain-attachment`; `Dokuman*` names are `Attachment*`
  (`AttachmentError`, `AttachmentDocument`, `createAttachmentStore`, `createAttachmentService`,
  `ATTACHMENT_TEXTS` …), `isDokumanFileName` is `isAttachmentFileName`, `dokumanOps`
  `attachmentOps`, `dokumanBackupAttachments` `backupAttachments`.
- **Tables** `attachment_file`, `attachment_document`, `attachment_version`,
  `attachment_file_search_row`, `attachment_file_fts`, `attachment_schema`; module id
  `attachment`; the records' operation `attachment-records`; ids `Id<"attachment.document">`,
  `Id<"attachment.version">`.
- **One schema step** (`ATTACHMENT_SCHEMA_VERSION` 1, was 3): `ATTACHMENT_SCHEMA_SQL` and
  `ATTACHMENT_SCHEMA_STEPS` replace `DOKUMAN_SCHEMA_V1_SQL` … `V3_SQL`; no file was made before.
- **Refusals carry the data contract's codes** (§10) with the refusal in `details.reason`:
  `INVALID` (`tooLarge`, `emptyFile`, `typeNotAllowed`, `blockedType`, `unreadable`),
  `LIMIT_REACHED` (`tooMany`), `NOT_FOUND` (`notFound`, `fileMissing`, `openFailed`,
  `noScanInbox`), `WRONG_STATUS` (`locked`, `deleted`), `BLOCKED` (`currentVersion`),
  `CONFLICT` (`registryNoTaken`). A rejected attach outcome carries `reason` beside `code`.
  `attachmentError`, `REFUSAL_CODES` and `refusalOf` are exported.
- Peers: `@handijitcom/app-kit` ^1.0.0, `@handijitcom/data` ^2.0.0, `@handijitcom/date` ^1.0.0
  (`readExifDate`'s wall clock), `@handijitcom/tr` ^1.1.0 (`foldTurkish`, as data's search
  folds), and for `/react` `@handijitcom/ui` ^3.20.0 and React 19.

### Removed

- The customer document folder (`exportFolders`, its index pages and
  `DOKUMAN_TEXTS.folder`): the service engine's Ek A.
- The `program-tools` contract step, the Electron smoke test (`test:electron`) and the leftover
  files of earlier versions that no build shipped (the old IPC handlers, the 1.x file import).

### Fixed

- **A disposal left the destroyed versions' file names in the full-text index** of a content no
  other version used, until the next cleanup: personal data in a name outlived its
  destruction. The index is rebuilt for every content of the destroyed document at once.
- **A malformed tag, angle, category, source or duplicates rule of an attach call** stored the
  file first and then failed for each file: a `TypeError` thrown from the store in main, a
  refusal per file over the data process. It is now one `TypeError` for the call, before
  anything is stored.
- `requiredDocuments({ requirements: null })` was read as no requirements; it is a `TypeError`,
  as any other value that is not a map is.
