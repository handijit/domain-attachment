#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, loads every entry by its
# published name as an ES module and as CommonJS, and runs a file name, a store on node:sqlite,
# the files folder and the panel's words through them. Run it after `npm run build`. Network
# access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" @handijitcom/app-kit@^2.0.0 "@handijitcom/electron@^1.6.2" "@handijitcom/program-identity@^2.0.1" "@handijitcom/subscription@^1.2.1" @handijitcom/data@^2.0.0 \
  @handijitcom/date@^1.0.0 @handijitcom/decimal@^1.0.0 @handijitcom/tr@^1.1.0 \
  @handijitcom/tr-codes@^1.0.0 @handijitcom/ui@^4.0.0 @handijitcom/utils@^1.0.0 \
  react@^19.0.0 react-dom@^19.0.0 react-bootstrap-icons@^1.11.0

test -f node_modules/@handijitcom/domain-attachment/build/styles.css

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { safeFileName, REFUSAL_CODES } from "@handijitcom/domain-attachment";
import { createAttachmentStore, migrateAttachmentSchema } from "@handijitcom/domain-attachment/sqlite";
import { createAttachmentService, createFileStore } from "@handijitcom/domain-attachment/node";
import { createNativeImageCodec } from "@handijitcom/domain-attachment/electron";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import { createMemoryAttachmentApi } from "@handijitcom/domain-attachment/testing";

if (safeFileName("../con.txt") !== "belge.txt") throw new Error("ESM: the pure entry is broken");
if (REFUSAL_CODES.tooMany !== "LIMIT_REACHED") throw new Error("ESM: the refusals are broken");
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateAttachmentSchema(db);
const records = createAttachmentStore(createDataContext(db));
const root = mkdtempSync(join(tmpdir(), "attachment-smoke-"));
const service = createAttachmentService({
  records,
  files: createFileStore({ directory: join(root, "files") }),
  openDirectory: join(root, "open"),
});
const [outcome] = await service.attachBytes({
  entity: { type: "workorder.work_order", id: "0193a3c4-7e21-7a3b-9c4d-000000000001" },
  files: [{ name: "Fatura.pdf", bytes: new TextEncoder().encode("%PDF-1.7 smoke") }],
  tag: "intake",
});
if (outcome.status !== "added" || outcome.document.tag !== "intake")
  throw new Error("ESM: the sqlite and node entries are broken");
if (typeof createNativeImageCodec !== "function" || typeof AttachmentPanel !== "function")
  throw new Error("ESM: the electron or react entry is broken");
if (createMemoryAttachmentApi().scans !== undefined) throw new Error("ESM: the testing entry is broken");
console.log("@handijitcom/domain-attachment, /sqlite, /node, /electron, /react, /testing: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { ATTACHMENT_TEXTS } = require("@handijitcom/domain-attachment");
const { ATTACHMENT_SCHEMA_VERSION } = require("@handijitcom/domain-attachment/sqlite");
const { backupAttachments } = require("@handijitcom/domain-attachment/node");
const { pickFiles } = require("@handijitcom/domain-attachment/electron");
const { ATTACHMENT_PANEL_TEXTS } = require("@handijitcom/domain-attachment/react");
const { createFakeImageCodec } = require("@handijitcom/domain-attachment/testing");

if (ATTACHMENT_TEXTS.tags.intake !== "Kabul") throw new Error("CJS: the pure entry is broken");
if (ATTACHMENT_SCHEMA_VERSION !== 1) throw new Error("CJS: the sqlite entry is broken");
if (!backupAttachments({ directory: "files" }).isSafe("a".repeat(64) + ".pdf"))
  throw new Error("CJS: the node entry is broken");
if (typeof pickFiles !== "function" || ATTACHMENT_PANEL_TEXTS.panel.add !== "Dosya ekle")
  throw new Error("CJS: the electron or react entry is broken");
if (createFakeImageCodec().inspect(new Uint8Array()) !== null) throw new Error("CJS: the testing entry is broken");
console.log("@handijitcom/domain-attachment, /sqlite, /node, /electron, /react, /testing: CJS OK");
JS

node esm.mjs
node cjs.cjs
