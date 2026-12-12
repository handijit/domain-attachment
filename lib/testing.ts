// Stand-ins for a program's and a package's tests: an image codec that needs no platform and an
// in-memory `AttachmentApi` for the panel without main or a database.
export { createFakeImageCodec } from "./testing/fake-image-codec";
export type { FakeImage, FakeImageCodec } from "./testing/fake-image-codec";
export { createMemoryAttachmentApi } from "./testing/memory-attachment-api";
export type {
  MemoryAttachmentApi,
  MemoryAttachmentApiOptions,
} from "./testing/memory-attachment-api";
