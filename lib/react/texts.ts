import { ATTACHMENT_TEXTS } from "@handijitcom/domain-attachment";
import type { AttachmentTexts } from "@handijitcom/domain-attachment";

/** Every sentence of the panel and the viewer. Turkish by default; replace through the provider. */
type AttachmentPanelTexts = {
  /** The names of file kinds (the pure entry's, by default). */
  files: Pick<AttachmentTexts, "kinds">;
  panel: {
    title: string;
    count: (count: number) => string;
    add: string;
    addWithoutFile: string;
    /** Adds the file of a document written down without one. */
    addFile: string;
    addFileNamed: (title: string) => string;
    noFile: string;
    addScan: string;
    dropHint: string;
    emptyTitle: string;
    emptyText: string;
    loading: string;
    loadFailed: string;
    retry: string;
    actions: (title: string) => string;
    view: string;
    openExternal: string;
    open: string;
    openNamed: (title: string) => string;
    fileMissing: string;
    saveAs: string;
    edit: string;
    newVersion: string;
    lock: string;
    unlock: string;
    remove: string;
    removed: (title: string) => string;
    undo: string;
    rejected: (count: number) => string;
    existing: (title: string) => string;
    added: (count: number) => string;
    dismiss: string;
    locked: string;
    version: (no: number) => string;
    expires: (day: string) => string;
    expired: string;
    readOnlyDrop: string;
    busy: string;
    failed: string;
    unexpected: string;
  };
  viewer: {
    close: string;
    previous: string;
    next: string;
    position: (index: number, total: number) => string;
    zoomFit: string;
    zoomActual: string;
    rotate: string;
    brightness: string;
    darker: string;
    brighter: string;
    contrast: string;
    lessContrast: string;
    moreContrast: string;
    percent: (value: number) => string;
    resetLook: string;
    compare: string;
    compareNone: string;
    /** A picture's name in the list to compare with. */
    compareWith: (title: string, day: string) => string;
    /** The heading over each of the two pictures: its title and its day. */
    compared: (title: string, day: string) => string;
    noPreview: string;
    loading: string;
    details: string;
    fileName: string;
    type: string;
    size: string;
    pixels: string;
    addedAt: string;
    /** The day a picture was taken, written by a person or else by its camera. */
    takenOn: string;
    note: string;
    versions: string;
    current: string;
    makeCurrent: string;
    deleteVersion: (no: number) => string;
    newVersion: string;
  };
  edit: {
    title: string;
    /** The window of a document whose file comes later. */
    newTitle: string;
    nameHint: string;
    name: string;
    category: string;
    categoryNone: string;
    note: string;
    number: string;
    issuedOn: string;
    /** A picture's. */
    takenOn: string;
    expiresOn: string;
    expiresHint: string;
    save: string;
    cancel: string;
    nameRequired: string;
  };
  scans: {
    title: string;
    description: string;
    empty: string;
    attach: (count: number) => string;
    dismiss: (name: string) => string;
    refresh: string;
    cancel: string;
  };
};

const ATTACHMENT_PANEL_TEXTS: AttachmentPanelTexts = {
  files: { kinds: ATTACHMENT_TEXTS.kinds },
  panel: {
    title: "Belgeler",
    count: (count) => `${String(count)} belge`,
    add: "Dosya ekle",
    addWithoutFile: "Dosyasız ekle",
    addFile: "Dosyasını ekle",
    addFileNamed: (title) => `Dosyasını ekle: ${title}`,
    noFile: "Dosyası eklenmedi",
    addScan: "Tarayıcıdan ekle",
    dropHint: "Dosyaları eklemek için bırakın",
    emptyTitle: "Henüz belge eklenmedi",
    emptyText:
      "Fotoğraf, PDF ya da taranmış belgeyi buraya sürükleyin, yapıştırın ya da “Dosya ekle” ile seçin.",
    loading: "Belgeler yükleniyor…",
    loadFailed: "Belgeler yüklenemedi",
    retry: "Yeniden dene",
    actions: (title) => `“${title}” için işlemler`,
    view: "Görüntüle",
    openExternal: "Varsayılan programda aç",
    open: "Aç",
    openNamed: (title) => `Aç: ${title}`,
    fileMissing: "Dosyası yok",
    saveAs: "Farklı kaydet",
    edit: "Düzenle",
    newVersion: "Yeni sürüm yükle",
    lock: "Kilitle",
    unlock: "Kilidi aç",
    remove: "Sil",
    removed: (title) => `“${title}” silindi.`,
    undo: "Geri al",
    rejected: (count) =>
      count === 1
        ? "Bir dosya eklenemedi"
        : `${String(count)} dosya eklenemedi`,
    existing: (title) => `“${title}” bu kayıtta zaten var; yeniden eklenmedi.`,
    added: (count) => `${String(count)} belge eklendi.`,
    dismiss: "Kapat",
    locked: "Kilitli",
    version: (no) => `${String(no)}. sürüm`,
    expires: (day) => `Son geçerlilik ${day}`,
    expired: "Süresi doldu",
    readOnlyDrop:
      "Program salt okunur kipte; belge eklemek için Han Dijit ile iletişime geçin.",
    busy: "Ekleniyor…",
    failed: "İşlem tamamlanamadı",
    unexpected:
      "Beklenmeyen bir sorun oluştu. Programı yeniden başlatıp tekrar deneyin; sürerse tanılama paketini destek ekibine gönderin.",
  },
  viewer: {
    close: "Kapat",
    previous: "Önceki belge",
    next: "Sonraki belge",
    position: (index, total) => `${String(index)} / ${String(total)}`,
    zoomFit: "Sığdır",
    zoomActual: "Gerçek boyut",
    rotate: "Döndür",
    brightness: "Parlaklık",
    darker: "Parlaklığı azalt",
    brighter: "Parlaklığı artır",
    contrast: "Karşıtlık",
    lessContrast: "Karşıtlığı azalt",
    moreContrast: "Karşıtlığı artır",
    percent: (value) => `%${String(value)}`,
    resetLook: "Sıfırla",
    compare: "Karşılaştır",
    compareNone: "Tek görüntü",
    compareWith: (title, day) => `${day} · ${title}`,
    compared: (title, day) => `${title} · ${day}`,
    noPreview:
      "Bu dosya burada gösterilemiyor. Varsayılan programda açabilir ya da bir klasöre kaydedebilirsiniz.",
    loading: "Yükleniyor…",
    details: "Ayrıntılar",
    fileName: "Dosya",
    type: "Tür",
    size: "Boyut",
    pixels: "Çözünürlük",
    addedAt: "Eklenme",
    takenOn: "Çekim tarihi",
    note: "Not",
    versions: "Sürümler",
    current: "Kullanılan",
    makeCurrent: "Bunu kullan",
    deleteVersion: (no) => `${String(no)}. sürümü sil`,
    newVersion: "Yeni sürüm yükle",
  },
  edit: {
    title: "Belgeyi düzenle",
    newTitle: "Dosyası sonra eklenecek belge",
    nameHint: "Boş bırakılırsa türün adı yazılır.",
    name: "Ad",
    category: "Tür",
    categoryNone: "Türü yok",
    note: "Not",
    number: "Belge no",
    issuedOn: "Veriliş tarihi",
    takenOn: "Çekim tarihi",
    expiresOn: "Son geçerlilik tarihi",
    expiresHint:
      "Ruhsat, sertifika gibi süreli belgeler için; boş bırakılabilir.",
    save: "Kaydet",
    cancel: "Vazgeç",
    nameRequired: "Belgeye bir ad verin ya da türünü seçin.",
  },
  scans: {
    title: "Tarayıcı klasörü",
    description:
      "Tarayıcınızın programının kaydettiği belgeler. Eklenenler klasörde “islenenler” altına taşınır.",
    empty:
      "Klasörde bekleyen tarama yok. Tarayıcınızın programında kayıt yeri olarak ayarlarda seçtiğiniz klasörü gösterin.",
    attach: (count) => (count > 0 ? `${String(count)} belgeyi ekle` : "Ekle"),
    dismiss: (name) => `“${name}” dosyasını yoksay`,
    refresh: "Yenile",
    cancel: "Vazgeç",
  },
};

export type { AttachmentPanelTexts };
export { ATTACHMENT_PANEL_TEXTS };
