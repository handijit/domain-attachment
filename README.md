# @handijitcom/domain-attachment

> Formerly `@handijit/domain-attachment` 0.3.3 (unpublished); see [Migrating](#migrating-from-handijitdomain-attachment).

[![npm version](https://img.shields.io/npm/v/@handijitcom/domain-attachment.svg)](https://www.npmjs.com/package/@handijitcom/domain-attachment)
[![npm downloads](https://img.shields.io/npm/dm/@handijitcom/domain-attachment.svg)](https://www.npmjs.com/package/@handijitcom/domain-attachment)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-attachment.svg)](./LICENSE)

Attachments and photos for any record of Han Dijit's desktop programs (the service engine's
`attachments` module): files **stored once by SHA-256** in a files folder beside the database,
**tagged and angled photos** (intake, delivery, before, after, survey, diagnosis …) with
**before/after pairs by angle**, **thumbnails** and shrinking of large photos, **versions**,
**locks**, the **bin** with undo, size, type and count **limits**, safe file names, a **scan
inbox** (the folder a scanner's own software saves into), **full-text search** over extracted
text and names, **required and expiring documents**, a **correspondence registry**, the local
**e-document archive**, cleanup of unused files, backup hooks for `@handijitcom/data`, OS file
dialogs, and a React **panel and viewer** built from `@handijitcom/ui`.

- **On the data contract.** `attachment_file` (content, keyed by its hash), `attachment_document`
  (main: UUIDv7, `version` as the optimistic lock, ISO 8601 times, the bin) and
  `attachment_version` (ledger: never changed or deleted) are declared with `defineTable` and
  written through data's record store and journal. A document's owner is a polymorphic
  reference `<short name>.<entity>` (`workorder.work_order`, `party.account`, `asset.asset`).
  Adding, choosing or taking out a version moves the document's `version`. Two schema steps. No
  sensitive column, no encryption (ORTAK §9).
- **Refusals by the contract (§10).** `AttachmentError` is data's `ServiceError`: its `code` is
  `INVALID`, `NOT_FOUND`, `WRONG_STATUS`, `BLOCKED`, `LIMIT_REACHED` or `CONFLICT`, its
  `details.reason` names the refusal (`tooLarge`, `locked`, `registryNoTaken` …); a stale
  version is data's `VERSION_CONFLICT`. A malformed input is a `TypeError`.
- **No dependencies.** Peers: `@handijitcom/app-kit`, `@handijitcom/data`, `@handijitcom/date`,
  `@handijitcom/tr`; `@handijitcom/ui` and `react` only for the `/react` entry.
- **Six entries by process**, each built alone (ESM + CJS + types), each within a gzip budget.
- **206 tests, 100 % statements, branches, functions and lines.**

## Contents

- [Requirements](#requirements) · [Installation](#installation) · [Quick start](#quick-start)
- [When to use it](#when-to-use-it) · [Entries](#entries)
- [API reference](#api-reference) · [Refusals](#refusals) · [Tables](#tables)
- [Semantics](#semantics) · [An encrypted store](#an-encrypted-store) · [Bundle size](#bundle-size) · [TypeScript](#typescript)
- [Merged cards](#merged-cards) · [Migrating](#migrating-from-handijitdomain-attachment) · [Contributing](#contributing) ·
  [Releasing](#releasing) · [License](#license)

## Requirements

Node 24 or later (`node:sqlite`); Electron's main, utility and renderer processes. The `/react`
entry needs React 19 and `@handijitcom/ui` 3.20 or later.

## Installation

```sh
npm install @handijitcom/domain-attachment @handijitcom/app-kit @handijitcom/data \
  @handijitcom/date @handijitcom/tr
# the panel:
npm install @handijitcom/ui react react-dom
```

Import the stylesheet after ui's: `import "@handijitcom/domain-attachment/styles.css";`.

## Quick start

The data process keeps the records, main keeps the files folder and the dialogs, the page shows
the panel. `__tests__/readme.dom.test.tsx` runs this end to end.

```ts
// --- the data process (createDataHost from @handijitcom/data/node) ---
const host = createDataHost({
  databaseFile: "program.db",
  migrations: [
    { version: 1, name: "data", up: (db) => migrateDataTables(db) },
    { version: 2, name: "attachment", up: (db) => migrateAttachmentSchema(db) },
  ],
  createEngine: ({ db, now, actor }) => ({
    ops: {
      ...programOps(),
      ...attachmentOps(
        createAttachmentStore(
          createDataContext(db.raw, { transaction: db.transaction, now, actor })
        )
      ),
    },
  }),
  attachments: (db) => attachmentFiles(db.raw),
  isSafeAttachment: isAttachmentFileName,
  summarize: () => ({}),
  emptySummary: {},
});

// --- main ---
const attachment = createAttachmentService({
  records: createRecordsOverData({
    request: (request) => data.request(request),
    actorId: () => session.userId,
  }),
  files: createFileStore({ directory: join(dataDirectory, "files") }),
  codec: createNativeImageCodec(nativeImage, { platform: process.platform }),
  openDirectory: join(app.getPath("userData"), "acilan-belgeler"),
  timeZone: "Europe/Istanbul",
});
await attachment.clearOpenCopies();
const page = createAttachmentPageService({
  service: attachment,
  dialog,
  shell,
  window: () => BrowserWindow.getFocusedWindow(),
  scans: createScanInbox({ directory: settings.scanFolder }),
});
serveServiceOverIpc({
  ipcMain,
  channel: "attachment",
  dispatch: createAttachmentDispatcher(page, { readOnly: () => license.readOnly }),
  allow: () => true,
});

// --- the page ---
const client = createAttachmentClient(ipcInvoke(ipcRenderer, "attachment"), { scans: true });
<AttachmentPanel
  api={client}
  entity={{ type: "workorder.work_order", id: workOrder.id }}
  categories={[{ value: "servis-formu", label: "Servis formu" }]}
/>;
```

For an engine's migration chain, `ATTACHMENT_MODULE` (same entry) declares the module as
`@handijitcom/engine-kit`'s `defineEngineModule` takes it: `attachment`, layer `domain`, its tables
and steps, nothing before it but `data` and `enginekit`.

## When to use it

Use it for every file a record carries: a work order's intake and delivery photos, an invoice's
appendices, a contract's signed copy, a licence with an expiry day, a scanned letter in the
correspondence registry. Do not use it for a program's own images that are not documents (a
logo: data's `isSafeAttachmentName`) or for printed output (the `outputs` module and
`@handijitcom/doc-template` lay out what `attachmentRows` and `printables` answer).

## Entries

| Entry                            | Runs in                             | Holds                                                                                                                                                                                                                                            | Peers it needs          |
| -------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| `@handijitcom/domain-attachment` | every process                       | types, texts, `AttachmentError`, file types, safe and stored names, limits, input checks, tags and pairs, required documents, snippets, EXIF dates, the records over the data process, the page's client and main's dispatcher, `attachmentRows` | app-kit, data, date, tr |
| `/sqlite`                        | the data process                    | `ATTACHMENT_TABLES`, `ATTACHMENT_SCHEMA_SQL`, `migrateAttachmentSchema`, `createAttachmentStore`, `attachmentFiles`, `attachmentFileNames`                                                                                                       | data                    |
| `/node`                          | main                                | `createFileStore`, `createAttachmentService`, `createScanInbox`, `copyStoredFiles`, `relocateFilesFolder`, `backupAttachments`                                                                                                                   | data                    |
| `/electron`                      | main (Electron's modules passed in) | `pickFiles`, `chooseSavePath`, `chooseFolder`, `createNativeImageCodec`, `createAttachmentPageService`, `createAttachmentExtension`                                                                                                              | —                       |
| `/react`                         | the renderer                        | `AttachmentPanel`, `AttachmentViewer`, `DocumentEditDialog`, `ScanInboxDialog`, `useAttachments`, `AttachmentTextsProvider`, `ATTACHMENT_PANEL_TEXTS`                                                                                            | ui, react               |
| `/testing`                       | tests                               | `createMemoryAttachmentApi` (the page API in memory), `createFakeImageCodec`                                                                                                                                                                     | —                       |

No entry imports Electron: the program passes `dialog`, `shell` and `nativeImage` in.

## API reference

### The store (`/sqlite`): `createAttachmentStore(context, { texts? })`

`AttachmentRecords` answered synchronously over a data context, after `migrateDataTables` and
`migrateAttachmentSchema`. Every change names the version it read (`{ documentId, version }`).

| Call                                                                                                                                                                                 | Does                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `putFile(file)`, `findFile(hash)`, `setThumbnail({ hash, thumbnail })`                                                                                                               | record a stored content (once, journaled for the sync); this computer's size, thumbnail and intake time are local columns |
| `createDocument({ entity, file?, title?, category?, note?, expiresOn?, tag?, angle?, number?, issuedOn?, takenOn?, registry?, maxDocuments? })`                                      | a document with its first version; `registry` numbers it (`<year>/0001`) in the same write                                |
| `addVersion`, `setCurrentVersion`, `deleteVersion`                                                                                                                                   | versions; a taken-out version's row stays and its number is never given again                                             |
| `updateDocument({ …ref, patch })`, `setLocked`, `removeDocument`, `restoreDocument`                                                                                                  | edit, lock, the bin and back                                                                                              |
| `getDocument`, `listDocuments({ entity, includeDeleted?, tag? })`, `listVersions`, `findByContent`, `countDocuments`, `search`, `pageDocuments`, `listExpiring`, `documentsWithFile` | reads                                                                                                                     |
| `copyDocuments({ from, to })`                                                                                                                                                        | an offer's documents onto the invoice made from it; nothing stored twice                                                  |
| `setExtractedText`, `extractedText`, `searchText({ text, entityTypes?, limit? })`, `rebuildTextIndex()`                                                                              | the local OCR text and the full-text index (FTS5) with snippets                                                           |
| `requiredDocuments({ entities, requirements?, today })`                                                                                                                              | each record's missing and expired required types; a type is its name, or `{ category, withoutFile }`                      |
| `listRegistry`, `nextRegistryNo`, `cancelRegistry`                                                                                                                                   | the correspondence registry                                                                                               |
| `disposeDocument({ documentId, reason })`                                                                                                                                            | destruction a disposal list approved (tombstones, a redacted journal); the bin is never emptied otherwise                 |
| `pruneFiles({ olderThan?, keep? })`, `fileNames()`                                                                                                                                   | forget unreferenced contents; every stored name the records use                                                           |

### The service (`/node`): `createAttachmentService(options)`

| Option          | Type                        | Default           |                                                                                                             |
| --------------- | --------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------- |
| `records`       | `AttachmentRecordsLike`     | —                 | the store, or `createRecordsOverData` in main                                                               |
| `files`         | `FileStore`                 | —                 | `createFileStore({ directory })`                                                                            |
| `codec`         | `ImageCodec`                | none              | thumbnails, shrinking, pixel sizes                                                                          |
| `limits`        | `Partial<AttachmentLimits>` | `DEFAULT_LIMITS`  | 50 MB, 200 documents per record, 2560 px photos, 256 px thumbnails (the service engine passes 1920 and 320) |
| `openDirectory` | `string`                    | —                 | where read-only copies for the OS's program go                                                              |
| `timeZone`      | `string`                    | `Europe/Istanbul` | an EXIF time without an offset is read in it                                                                |
| `now`           | `() => number`              | `Date.now`        |                                                                                                             |
| `texts`         | `AttachmentTextsOverrides`  | Turkish           |                                                                                                             |

Calls: `create` (a document whose file comes later), `attachFiles`, `attachBytes`, `attachStored`, `intake`, `addVersionFromFile`,
`addVersionFromBytes` (each file's refusal is a `rejected` outcome with `code`, `reason` and a
sentence; a malformed option is a `TypeError` before anything is stored); `list`, `versions`,
`get`, `update`, `setLocked`, `setCurrentVersion`, `deleteVersion`, `remove`, `restore`, `copy`;
`thumbnails`, `preview`, `openCopy`, `clearOpenCopies`, `saveCopy`, `suggestedName`, `exportTo`;
`archiveEntries` (zip entries `ekler/<type>/<id>/<title>.<ext>`), `printables` (images shrunk for
a printed document); `archiveEDocument` (an e-document's XML and PDF, locked); `issueOutgoing`
(a letter rendered with its registry number); `cleanup`, `verify`, `mirrorFiles`.

### The page (`/react`)

`<AttachmentPanel api entity categories? defaultCategory? title? timeZone? today? onChange? hasOpenButton? isAddPrimary? canAddWithoutFile? viewerNote? />`:
cards with thumbnails, add by dialog, drag and drop, paste and the scan inbox, the viewer (zoom,
turn, brightness and contrast that change only what is seen, two pictures side by side, ← →, versions), editing, new versions, locking, saving a copy, Delete with undo. "Dosyasız ekle" writes
down a document whose file is not there yet; its card says so and takes the file ("Dosyasını ekle").
A panel of pictures passes `canAddWithoutFile={false}`. Inside
app-kit's `ReadOnlyProvider` every write is greyed with the reason; viewing stays open. Words:
`ATTACHMENT_PANEL_TEXTS`, replaced with `<AttachmentTextsProvider texts={…}>`.

### Pure helpers

`safeFileName`, `uniqueFileNames` (names apart as NTFS and APFS compare them), `resolveFileType`
(bytes first, executables refused), `readExifDate`, `pairByAngle`, `daysRemaining`,
`requiredDocumentsStatus`, `isHeldFor`, `textSnippet`, `attachmentRows`, `parseEttn`, `looksLikeXml`,
`looksLikePdf`, and the input checks `parse*`.

## Refusals

| `details.reason`                                                       | `code`          | When                                                                               |
| ---------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------- |
| `tooLarge`, `emptyFile`, `typeNotAllowed`, `blockedType`, `unreadable` | `INVALID`       | a file the limits, the type rules or the disk refuse                               |
| `tooMany`                                                              | `LIMIT_REACHED` | the record holds `maxDocumentsPerEntity` documents                                 |
| `notFound`, `fileMissing`, `openFailed`, `noScanInbox`                 | `NOT_FOUND`     | no such document, its stored file is gone, no program opens it, no scan folder set |
| `noFile`                                                               | `NOT_FOUND`     | a document written down without its file is opened, shown or saved                 |
| `openBlocked`                                                          | `BLOCKED`       | the file's type runs code: it is never opened from the program                     |
| `locked`, `deleted`                                                    | `WRONG_STATUS`  | a locked document, or one in the bin                                               |
| `currentVersion`                                                       | `BLOCKED`       | the version in use cannot be taken out                                             |
| `registryNoTaken`                                                      | `CONFLICT`      | the announced registry number was given meanwhile (`details.expectedNo`, `nextNo`) |

Data's `VERSION_CONFLICT` and `NOT_FOUND` pass through as they are; across a process the error
keeps its class, code and details (`ATTACHMENT_ERROR_REVIVERS`).

## Tables

| Table                                               | Class     | Keyed by | Notes                                                                                                               |
| --------------------------------------------------- | --------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| `attachment_file`                                   | content   | SHA-256  | local: `width`, `height`, `thumbnail`, `extracted_text`, `intake_at`                                                |
| `attachment_document`                               | main      | UUIDv7   | `entity_type`/`entity_id`, tag, angle, number, issue and expiry days, registry, `removed_versions`, folded `search` |
| `attachment_version`                                | ledger    | UUIDv7   | unique `(document_id, no)`                                                                                          |
| `attachment_file_search_row`, `attachment_file_fts` | derived   | rowid    | the full-text index, rebuilt, never synced                                                                          |
| `attachment_schema`                                 | auxiliary | —        | `migrateModule`'s version row (1)                                                                                   |

## Semantics

| Input                                                   | Result                                                                                                                                                                            |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the same content twice on one record                    | `existing` (unless `duplicates: "allow"`); on another record, stored once (`deduplicated`)                                                                                        |
| a document without its file                             | `current` is null, `versionCount` 0; its expiry day is listed; it meets a required type only when that is marked `{ category, withoutFile: true }`; its first version is number 1 |
| `fatura.pdf.exe`, a `.bat`, a macro-enabled Office file | `blockedType`, whatever the bytes                                                                                                                                                 |
| a JPEG photo larger than `imageMaxSide`                 | re-encoded down when that makes it smaller; a scan is kept whole                                                                                                                  |
| EXIF `DateTimeOriginal` without an offset               | read in `timeZone`; with `OffsetTimeOriginal` at that offset; an impossible date is null                                                                                          |
| `İ`, `ı`, `ş` in a search                               | folded as data's `searchText` (`ışık` finds `IŞIK`)                                                                                                                               |
| a document in the bin                                   | kept with its versions and files until `disposeDocument`                                                                                                                          |
| a removed version's number                              | never given again                                                                                                                                                                 |

## In a Han Dijit program

App-kit's `startProgram` takes all of main's half as one extension: the files folder (encrypted when the
program is), the dialogs, the cleaning at the start and the opened copies cleared at the quit.

```ts
import { app, nativeImage, shell } from "electron";

const attachments = createAttachmentExtension({
  channel: "shop:attachments", // named in the program's `writeChannels` too
  electron: { app, nativeImage, shell },
});
startProgram({ extension: attachments, writeChannels: ["shop:attachments"], ... });
```

- The page names a document by its id, never a path; a type that runs (`.exe`, a macro-enabled file) is not opened.
- While the license is read-only the writing methods are refused, the reading ones answer.
- `limits` and `texts` go to the service. `service()` answers the opened service, for a channel the
  engine adds beside this one: `(await attachments.service()).cleanup({ graceMs: 0 })`.

It needs `zod` (every Electron program of Han Dijit has it). A program with parts of its own builds on
`createAttachmentPageService` as before.

## An encrypted store

A program whose data file is encrypted (app-kit's `startProgram({ encryption })`) gives the same key to
the files (`createAttachmentExtension` does all of this by itself):

```ts
const files = createFileStore({ directory: folders.attachments, dataKey });
const service = createAttachmentService({
  files,
  records,
  codec,
  openDirectory,
});
await service.clearOpenCopies(); // at the start: what a crash left
void files.sealPlain(); // files of a version before the encryption
// and in the extension's `atQuit`: service.clearOpenCopies()
```

- Nothing plain is written while attaching, previewing or printing. `openCopy` is the one plain copy:
  another program has to read it. It goes at the quit and at the next start.
- Thumbnails are drawn in memory: the operating system's thumbnailer keeps plain pictures in a cache
  of its own. A PDF therefore has no thumbnail.
- A file is held whole in memory while it is encrypted (up to `maxFileBytes`), and `archiveData` holds
  every file of the archive.
- `saveCopy` and `exportTo` write plain files where the user asked for them.

## Bundle size

| Entry (ESM)    | gzip    | budget  |
| -------------- | ------- | ------- |
| `index.mjs`    | 15.2 kB | 17.5 kB |
| `sqlite.mjs`   | 13.2 kB | 15.2 kB |
| `node.mjs`     | 12.0 kB | 13.9 kB |
| `electron.mjs` | 5.3 kB  | 6.0 kB  |
| `react.mjs`    | 12.0 kB | 13.8 kB |
| `testing.mjs`  | 4.4 kB  | 5.1 kB  |

Every entry ships as ESM (`.mjs`), CommonJS (`.cjs`) and types (`.d.ts`, `.d.mts`); no
`<script>` build.

## TypeScript

Ids are branded: `DocumentId` is `Id<"attachment.document">`, `VersionId`
`Id<"attachment.version">`. `AttachmentRecordsLike` takes the store or its promise-answering
form over the data process.

## Migrating from `@handijit/domain-attachment`

| 0.3.3                                                                                                                 | 1.0.0                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `@handijit/domain-attachment`                                                                                         | `@handijitcom/domain-attachment`                                                                                                  |
| `Dokuman*` names (`DokumanError`, `DokumanDocument`, `createDokumanStore`, `createDokumanService`, `DOKUMAN_TEXTS` …) | `Attachment*` (`AttachmentError`, `AttachmentDocument`, `createAttachmentStore`, `createAttachmentService`, `ATTACHMENT_TEXTS` …) |
| `isDokumanFileName`, `dokumanOps`, `dokumanFileNames`, `dokumanBackupAttachments`                                     | `isAttachmentFileName`, `attachmentOps`, `attachmentFileNames`, `backupAttachments`                                               |
| tables `dokuman_*`, module `dokuman`, channel `dokuman-records`                                                       | `attachment_*`, `attachment`, `attachment-records`                                                                                |
| `DOKUMAN_SCHEMA_V1_SQL` … `V3_SQL`, version 3                                                                         | `ATTACHMENT_SCHEMA_SQL`, `ATTACHMENT_SCHEMA_STEPS`, version 1                                                                     |
| codes `TOO_LARGE`, `TOO_MANY`, `LOCKED`, `CURRENT_VERSION`, `REGISTRY_NO_TAKEN` …                                     | the contract's codes with `details.reason` ([Refusals](#refusals)); a rejected outcome carries `reason`                           |
| `exportFolders`, `DOKUMAN_TEXTS.folder` (customer document folder)                                                    | removed (not in the engines' scope)                                                                                               |
| `@handijit/ui` 2                                                                                                      | `@handijitcom/ui` 3                                                                                                               |

## Merged cards

When two cards become one, `moveSubject(type, fromId, toId, reason?)` moves the documents attached
to the card. Call it from domain-party's hooks, inside the merge's transaction; a merge refused
later takes everything back.

```ts
const party = createPartyStore(data, {
  onContactMerge: (from, to) => {
    store.moveSubject("party.contact", from, to);
  },
  onAccountMerge: (from, to) => {
    store.moveSubject("party.account", from, to);
  },
});
```

It answers `{ moved, merged }`; each moved row is journaled and keeps its version.

## Contributing

```sh
npm install
npm run verify   # lint, architecture, typecheck, 161 tests at 100 %, build, build checks, size, publint, attw, smoke
```

## Releasing

Write the version's section in `CHANGELOG.md`, raise `version`, push to `master`: the publish
workflow verifies, publishes with provenance, tags `v<version>` and creates the GitHub Release.

## License

MIT
