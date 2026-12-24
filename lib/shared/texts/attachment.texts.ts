import type { TextOverrides } from "@handijitcom/app-kit";

import type { FileKind } from "../../types/document";
import type { AttachmentTag } from "../rules/tags";

/**
 * Every sentence of the module a user may read outside the React panel: the reasons a file was
 * refused, the OS dialogs' words and the names of file kinds. Turkish by default; each factory
 * takes `texts` (`@handijitcom/app-kit`'s `TextOverrides`) and lays them over these with app-kit's
 * `mergeTexts`, the one text pattern of every package.
 */
type AttachmentTexts = {
  errors: {
    tooLarge: (fileName: string, limit: string) => string;
    emptyFile: (fileName: string) => string;
    typeNotAllowed: (fileName: string) => string;
    blockedType: (fileName: string) => string;
    tooMany: (limit: number) => string;
    notFound: string;
    locked: string;
    deleted: string;
    currentVersion: string;
    unreadable: (fileName: string) => string;
    fileMissing: string;
    /** Opening or saving a document whose file was not added yet. */
    noFile: string;
    openFailed: string;
    openBlocked: (fileName: string) => string;
    noScanInbox: string;
    /** The number announced for a new registry entry was given to another one meanwhile. */
    registryNoTaken: (no: string) => string;
  };
  dialogs: {
    pickFile: string;
    pickScan: string;
    pickPhoto: string;
    pickVersion: string;
    pickButton: string;
    saveAs: string;
    exportFolder: string;
    exportButton: string;
    supportedFiles: string;
    allFiles: string;
  };
  kinds: Record<FileKind, string>;
  /** The names of `ATTACHMENT_TAGS`. */
  tags: Record<AttachmentTag, string>;
};

const ATTACHMENT_TEXTS: AttachmentTexts = {
  errors: {
    tooLarge: (fileName, limit) =>
      `“${fileName}” eklenemedi: dosya ${limit} sınırını aşıyor. Daha küçük bir dosya seçin ya da belgeyi daha düşük çözünürlükte tarayın.`,
    emptyFile: (fileName) =>
      `“${fileName}” boş bir dosya, eklenmedi. Dosyayı kaydeden programda yeniden kaydedip tekrar deneyin.`,
    typeNotAllowed: (fileName) =>
      `“${fileName}” bu türde olduğu için buraya eklenemiyor. Fotoğraf, PDF, Office belgesi ya da metin dosyası ekleyebilirsiniz.`,
    blockedType: (fileName) =>
      `“${fileName}” çalıştırılabilir bir dosya; güvenliğiniz için eklenmez.`,
    tooMany: (limit) =>
      `Bu kayda en çok ${String(limit)} belge eklenebilir. Gerekmeyen belgeleri silip yeniden deneyin.`,
    notFound:
      "Belge bulunamadı; başka bir pencereden silinmiş olabilir. Listeyi yenileyin.",
    locked: "Belge kilitli. Değiştirmek için önce kilidini açın.",
    deleted: "Belge silinmiş. Değiştirmek için önce geri alın.",
    currentVersion:
      "Kullanılan sürüm silinemez. Önce başka bir sürümü kullanılan sürüm yapın.",
    unreadable: (fileName) =>
      `“${fileName}” okunamadı. Dosya taşınmış ya da başka bir programda açık olabilir; kapatıp yeniden deneyin.`,
    fileMissing:
      "Belgenin dosyası belgeler klasöründe bulunamadı. Son yedeği geri yükleyerek kurtarabilirsiniz.",
    noFile: "Bu belgenin dosyası henüz eklenmedi. Önce dosyasını ekleyin.",
    openFailed:
      "Belge açılamadı; bu türü açacak bir program bulunamadı. “Farklı kaydet” ile bir klasöre kaydedip oradan açabilirsiniz.",
    openBlocked: (fileName) =>
      `“${fileName}” çalıştırılabilir bir dosya; güvenliğiniz için programdan açılmaz.`,
    noScanInbox:
      "Tarayıcı klasörü ayarlanmamış. Ayarlar'dan tarayıcınızın kaydettiği klasörü seçin.",
    registryNoTaken: (no) =>
      `${no} sayısı bu arada başka bir evraka verildi. Yazıyı yeni sayıyla yeniden oluşturun.`,
  },
  dialogs: {
    pickFile: "Eklenecek dosyaları seçin",
    pickScan: "Taranmış belgeyi seçin",
    pickPhoto: "Eklenecek fotoğrafları seçin",
    pickVersion: "Yeni sürümün dosyasını seçin",
    pickButton: "Ekle",
    saveAs: "Belgenin kopyasını kaydedin",
    exportFolder: "Belgelerin kaydedileceği klasörü seçin",
    exportButton: "Buraya kaydet",
    supportedFiles: "Desteklenen dosyalar",
    allFiles: "Tüm dosyalar",
  },
  kinds: {
    image: "Görsel",
    pdf: "PDF",
    document: "Belge",
    spreadsheet: "Tablo",
    presentation: "Sunum",
    text: "Metin",
    data: "Veri dosyası",
    email: "E-posta",
    archive: "Arşiv",
    media: "Ses ve video",
  },
  tags: {
    intake: "Kabul",
    delivery: "Teslim",
    before: "Öncesi",
    after: "Sonrası",
    survey: "Keşif",
    incident: "Olay",
    diagnosis: "Teşhis",
  },
};

/** A program's words for any of `ATTACHMENT_TEXTS`, at any depth (app-kit's `mergeTexts`). */
type AttachmentTextsOverrides = TextOverrides<AttachmentTexts>;

export type { AttachmentTexts, AttachmentTextsOverrides };
export { ATTACHMENT_TEXTS };
