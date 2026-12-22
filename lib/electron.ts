// Main's Electron half, without importing Electron: the program passes `dialog`, `shell` and
// `nativeImage` in. The OS file dialogs, the image codec over `nativeImage` and the page service
// the attachment panel calls through @handijitcom/data's service bridge; and all of it as one
// extension of app-kit's `startProgram`.
export { createAttachmentExtension } from "./electron/extension";
export type {
  AttachmentExtension,
  AttachmentExtensionContext,
  AttachmentExtensionOptions,
} from "./electron/extension";
export {
  chooseFolder,
  chooseSavePath,
  pickFiles,
} from "./electron/file-dialogs";
export type { DialogModule, DialogOptions } from "./electron/file-dialogs";
export { createNativeImageCodec } from "./electron/native-image-codec";
export type {
  NativeImageCodecOptions,
  NativeImageLike,
  NativeImageModule,
} from "./electron/native-image-codec";
export { createAttachmentPageService } from "./electron/page-service";
export type {
  AttachmentPageServiceOptions,
  AttachmentServiceLike,
  ScanInboxLike,
  ShellModule,
} from "./electron/page-service";
