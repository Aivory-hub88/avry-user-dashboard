/**
 * What the Deep Diagnostic tells the user before it reads anything, and the
 * version of that wording. Bump CONSENT_VERSION whenever the facts below
 * change (what is read, where it goes, how long it stays): everyone is then
 * asked again, and the stored consent row records which wording they saw.
 *
 * Keep every line true to the code: answers and the optional website/document
 * go to the AI provider via the VPS bridge (backend/vps-bridge diagnosticQueue,
 * OpenRouter); the document text is capped (lib/documentContext.ts) and the file
 * itself is not kept; the queued job result is removed after an hour
 * (removeOnComplete age 3600); the saved result lives in dashboard.* per user.
 */
export const CONSENT_VERSION = '2026-12-06'

export type ConsentScopes = { website: boolean; document: boolean }

export type ConsentLocale = 'en' | 'id'

export interface ConsentCopy {
  title: string
  lead: string
  items: { heading: string; body: string }[]
  check: string
  accept: string
  busy: string
  errorSave: string
  errorLoad: string
  retry: string
  loading: string
}

export const CONSENT_COPY: Record<ConsentLocale, ConsentCopy> = {
  en: {
    title: 'Before we start: how your data is used',
    lead: 'The Deep Diagnostic reads what you give it and nothing else. It does not connect to your email, chats, accounts or files.',
    items: [
      {
        heading: 'What is read',
        body: 'Your answers. If you add them: the public pages of the website you enter, and the text of one document you attach (PDF, DOCX, TXT or MD, up to 5 MB; only the first part of the text is used, and the file itself is not kept). The website and the document are optional and you can skip both.',
      },
      {
        heading: 'Who processes it',
        body: 'Aivory runs the analysis and sends your answers, a short profile of your website and an excerpt of your document to an AI model provider (OpenRouter) to write the narrative. That provider may process data outside Indonesia. Your score is calculated by fixed rules in Aivory, not by the AI.',
      },
      {
        heading: 'How long it stays',
        body: 'The finished result is saved to your account until you ask for it to be deleted. While it is being produced, the job result sits in a queue for about one hour and is then removed. Your draft answers stay in this browser until you finish or start over.',
      },
      {
        heading: 'What to avoid',
        body: 'Do not attach documents with other people\'s personal data (for example payroll or customer lists) unless you are allowed to share it. The diagnostic only needs a company profile or similar.',
      },
      {
        heading: 'Your choices',
        body: 'You can skip the website and the document, and you can ask us to delete your diagnostic data or withdraw this consent at any time by writing to hello@aivory.id.',
      },
    ],
    check: 'I have read this and agree that Aivory processes the information I enter in this diagnostic as described.',
    accept: 'Agree and continue',
    busy: 'Saving…',
    errorSave: 'We could not record your agreement. Please try again.',
    errorLoad: 'We could not check your agreement. Please try again.',
    retry: 'Try again',
    loading: 'Loading…',
  },
  id: {
    title: 'Sebelum mulai: bagaimana data Anda dipakai',
    lead: 'Deep Diagnostic hanya membaca apa yang Anda berikan. Ia tidak terhubung ke email, chat, akun, atau file Anda.',
    items: [
      {
        heading: 'Apa yang dibaca',
        body: 'Jawaban Anda. Bila Anda menambahkannya: halaman publik website yang Anda isi, dan teks satu dokumen yang Anda lampirkan (PDF, DOCX, TXT atau MD, maks 5 MB; hanya bagian awal teksnya yang dipakai, dan filenya tidak disimpan). Website dan dokumen bersifat opsional, keduanya boleh dilewati.',
      },
      {
        heading: 'Siapa yang memprosesnya',
        body: 'Aivory menjalankan analisis dan mengirim jawaban Anda, profil singkat website, serta kutipan dokumen ke penyedia model AI (OpenRouter) untuk menulis narasinya. Penyedia itu dapat memproses data di luar Indonesia. Skor Anda dihitung dengan aturan tetap di Aivory, bukan oleh AI.',
      },
      {
        heading: 'Berapa lama disimpan',
        body: 'Hasil akhir disimpan di akun Anda sampai Anda meminta penghapusan. Selama diproses, hasil pekerjaan berada di antrean sekitar satu jam lalu dihapus. Draf jawaban Anda tetap di browser ini sampai Anda selesai atau mulai ulang.',
      },
      {
        heading: 'Yang sebaiknya dihindari',
        body: 'Jangan melampirkan dokumen berisi data pribadi orang lain (misalnya daftar gaji atau daftar pelanggan) kecuali Anda berhak membagikannya. Diagnostik hanya butuh profil perusahaan atau dokumen sejenis.',
      },
      {
        heading: 'Pilihan Anda',
        body: 'Anda boleh melewati website dan dokumen, dan kapan saja dapat meminta kami menghapus data diagnostik atau mencabut persetujuan ini lewat hello@aivory.id.',
      },
    ],
    check: 'Saya sudah membaca ini dan setuju Aivory memproses informasi yang saya isi di diagnostik ini sebagaimana dijelaskan.',
    accept: 'Setuju dan lanjut',
    busy: 'Menyimpan…',
    errorSave: 'Persetujuan Anda belum bisa kami catat. Silakan coba lagi.',
    errorLoad: 'Kami belum bisa memeriksa persetujuan Anda. Silakan coba lagi.',
    retry: 'Coba lagi',
    loading: 'Memuat…',
  },
}
