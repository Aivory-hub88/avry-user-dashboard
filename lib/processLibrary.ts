/**
 * The business processes the Deep Diagnostic can recommend automating (ADR-027).
 *
 * This is a closed list: matching (local keywords now, a model later) may only pick an id from here, so a report can
 * never name a process nobody has described. Effort, setup hours, weeks and `consequence` are starting ASSUMPTIONS,
 * not measurements; calibrate them against real projects before trusting them to the hour.
 *
 * `agentType` is set only where the live description of that agent (messages/*.json, agents page) covers the process.
 * null means Aivory has no agent that claims to do it.
 *
 * Signal syntax: a plain string must appear in the clause; "a+b" means both must appear, in any order. Words of four
 * letters or fewer match whole words only.
 */
import type { AgentType } from '@/lib/agentRoster'

export type ProcessArea = 'finance' | 'sales_marketing' | 'customer_service' | 'operations' | 'hr' | 'product' | 'cross'

export const PROCESS_IDS = [
  'fin_invoicing',
  'fin_payables',
  'fin_reconciliation',
  'fin_expense',
  'fin_tax_docs',
  'sales_lead_followup',
  'sales_quotation',
  'mkt_content',
  'cs_ticket_triage',
  'cs_order_status',
  'ops_order_entry',
  'ops_inventory',
  'ops_purchasing',
  'ops_dispatch',
  'ops_production_planning',
  'hr_recruiting',
  'hr_attendance_payroll',
  'hr_onboarding',
  'prod_feedback',
  'prod_project_tracking',
  'x_reporting',
  'x_data_entry',
  'x_approvals',
  'x_email_triage',
  'x_scheduling',
  'x_contracts',
] as const

export type ProcessId = (typeof PROCESS_IDS)[number]

export interface ProcessTemplate {
  id: ProcessId
  area: ProcessArea
  title: { en: string; id: string }
  /** One or two sentences: what the automation does, and what stays with a person. */
  automates: { en: string; id: string }
  signals: { en: string[]; id: string[] }
  /** Context that cancels a match in the same clause ("supplier" for customer invoicing). */
  antiSignals: string[]
  /** 1 when it touches cash or customers directly, 0.5 when internal. */
  consequence: 1 | 0.5
  /** 1-10 */
  baseEffort: number
  /** Hours of the client's own team to set it up. */
  setupHours: number
  timeToValueWeeks: number
  /** Which readiness score decides whether it can start now. */
  readinessFrom: 'data' | 'process'
  agentType: AgentType | null
}

export const PROCESS_LIBRARY: readonly ProcessTemplate[] = [
  {
    id: 'fin_invoicing',
    area: 'finance',
    title: { en: 'Customer invoicing and collection', id: 'Penagihan dan invoice pelanggan' },
    automates: {
      en: 'Creates invoices, sends due-date reminders and shows which ones are still unpaid.',
      id: 'Membuat invoice, mengirim pengingat jatuh tempo, dan menunjukkan mana yang belum dibayar.',
    },
    signals: {
      en: ['invoice', 'invoicing', 'unpaid', 'overdue', 'late payment', 'accounts receivable', 'chasing payment', 'collect payment', 'billing', 'payment reminder', 'payment reminders', 'customers+pay late', 'debtors', 'outstanding payment'],
      id: ['invoice', 'penagihan', 'menagih', 'nagih', 'tagihan', 'piutang', 'jatuh tempo', 'telat bayar', 'telat dibayar', 'belum bayar', 'nunggak', 'tunggakan', 'faktur penjualan', 'uang sewa', 'iuran', 'cicilan', 'angsuran', 'spp', 'utang pelanggan', 'hutang pelanggan', 'utang+langganan', 'kasbon pelanggan', 'belum lunas', 'belum dibayar', 'bayar+molor', 'sewa+molor', 'ingatkan+bayar', 'kirim invoice', 'bikin nota', 'pelunasan', 'tempo'],
    },
    antiSignals: ['supplier', 'vendor', 'pemasok', 'bills', 'faktur pajak', 'faktur supplier', 'distributor'],
    consequence: 1,
    baseEffort: 4,
    setupHours: 40,
    timeToValueWeeks: 4,
    readinessFrom: 'data',
    agentType: 'finance_invoice_ops',
  },
  {
    id: 'fin_payables',
    area: 'finance',
    title: { en: 'Supplier bills and payments', id: 'Tagihan dan pembayaran supplier' },
    automates: {
      en: 'Records supplier bills, routes them for approval and lists what is due.',
      id: 'Mencatat tagihan supplier, meneruskannya untuk disetujui, dan menunjukkan apa yang harus dibayar.',
    },
    signals: {
      en: ['accounts payable', 'supplier bill', 'supplier+invoice', 'vendor bill', 'vendor+invoice', 'supplier payment', 'vendor payment', 'pay+supplier', 'pay+vendor', 'pay+vendors', 'supplier statement'],
      id: ['tagihan+supplier', 'tagihan+vendor', 'tagihan+pemasok', 'bayar+supplier', 'bayar+vendor', 'bayar+pemasok', 'invoice+supplier', 'invoice+vendor', 'invoice+pemasok', 'hutang usaha', 'utang usaha', 'utang dagang', 'bayar distributor', 'tagihan distributor', 'tagihan+masuk', 'jatuh tempo+supplier'],
    },
    antiSignals: [],
    consequence: 1,
    baseEffort: 5,
    setupHours: 50,
    timeToValueWeeks: 6,
    readinessFrom: 'data',
    agentType: 'finance_invoice_ops',
  },
  {
    id: 'fin_reconciliation',
    area: 'finance',
    title: { en: 'Payment and bank reconciliation', id: 'Pencocokan pembayaran dan mutasi bank' },
    automates: {
      en: 'Matches incoming payments to invoices or orders and flags the ones that do not match.',
      id: 'Mencocokkan uang masuk dengan invoice atau pesanan, lalu menandai yang tidak cocok.',
    },
    signals: {
      en: ['reconcil', 'bank statement', 'match+payment', 'matching+payment', 'check+transfer', 'bank+match', 'bank transactions', 'cash+difference', 'who has paid', 'who paid'],
      id: ['rekonsiliasi', 'mutasi', 'cocok+bayar', 'cocok+transfer', 'cek+transfer', 'bukti transfer', 'selisih kas', 'siapa+transfer', 'sudah transfer', 'm-banking', 'rekening koran', 'uang masuk', 'setoran+selisih', 'selisih+kasir', 'kas+selisih', 'cocokin', 'settlement'],
    },
    antiSignals: [],
    consequence: 1,
    baseEffort: 5,
    setupHours: 60,
    timeToValueWeeks: 6,
    readinessFrom: 'data',
    agentType: null,
  },
  {
    id: 'fin_expense',
    area: 'finance',
    title: { en: 'Expense claims and petty cash', id: 'Reimburse dan kas kecil' },
    automates: {
      en: 'Collects receipts, fills in the claim and routes it for approval.',
      id: 'Mengumpulkan nota, mengisi klaim, dan meneruskannya untuk disetujui.',
    },
    signals: {
      en: ['expense claim', 'expense report', 'reimburse', 'petty cash', 'receipts+staff', 'claims+staff', 'travel claim'],
      id: ['reimburse', 'reimbursement', 'kas kecil', 'klaim biaya', 'klaim pengeluaran', 'uang jalan', 'nota+bensin', 'nota+karyawan', 'uang makan', 'kasbon karyawan', 'dinas+nota', 'bon bensin', 'uang operasional'],
    },
    antiSignals: [],
    consequence: 0.5,
    baseEffort: 3,
    setupHours: 25,
    timeToValueWeeks: 3,
    readinessFrom: 'process',
    agentType: null,
  },
  {
    id: 'fin_tax_docs',
    area: 'finance',
    title: { en: 'Tax invoices and filings', id: 'Faktur dan dokumen pajak' },
    automates: {
      en: 'Prepares tax documents from transaction data for a person to check before filing.',
      id: 'Menyiapkan dokumen pajak dari data transaksi untuk diperiksa sebelum dilaporkan.',
    },
    signals: {
      en: ['tax invoice', 'tax filing', 'tax return', 'vat return', 'withholding tax', 'vat', 'gst', 'tax'],
      id: ['faktur pajak', 'lapor pajak', 'pelaporan pajak', 'e-faktur', 'efaktur', 'coretax', 'bukti potong', 'spt', 'pajak', 'ppn', 'pph', 'npwp'],
    },
    antiSignals: [],
    consequence: 1,
    baseEffort: 6,
    setupHours: 60,
    timeToValueWeeks: 8,
    readinessFrom: 'data',
    agentType: null,
  },
  {
    id: 'sales_lead_followup',
    area: 'sales_marketing',
    title: { en: 'Lead follow-up', id: 'Tindak lanjut calon pelanggan' },
    automates: {
      en: 'Replies to new enquiries, qualifies them and reminds sales when a lead goes quiet.',
      id: 'Membalas calon pelanggan baru, menyaringnya, dan mengingatkan tim saat ada yang belum ditindaklanjuti.',
    },
    signals: {
      en: ['lead', 'leads', 'prospect', 'sales follow-up', 'sales follow up', 'sales pipeline', 'enquiries+follow', 'potential customers', 'inquiries', 'enquiries', 'cold+customers'],
      id: ['lead', 'leads', 'prospek', 'calon pelanggan', 'calon pembeli', 'calon klien', 'calon murid', 'calon siswa', 'calon pasien', 'calon customer', 'follow up+pelanggan', 'follow up+customer', 'follow up+klien', 'pipeline penjualan', 'orang+tanya+hilang', 'peminat', 'yang minat', 'calon penyewa', 'calon mitra', 'calon nasabah', 'calon peserta', 'closing', 'follow up', 'difollow up', 'follow-up'],
    },
    antiSignals: ['closing bulanan'],
    consequence: 1,
    baseEffort: 4,
    setupHours: 40,
    timeToValueWeeks: 4,
    readinessFrom: 'data',
    agentType: 'leads_qualifier',
  },
  {
    id: 'sales_quotation',
    area: 'sales_marketing',
    title: { en: 'Quotes and proposals', id: 'Penawaran harga dan proposal' },
    automates: {
      en: 'Fills in a quote or proposal from your price list and a template, ready for a person to review.',
      id: 'Mengisi penawaran atau proposal dari daftar harga dan template, siap diperiksa tim.',
    },
    signals: {
      en: ['quotation', 'quote', 'quotes', 'quoting', 'proposal', 'price estimate', 'pricing+manual', 'estimate+client', 'estimates+client', 'bids', 'tender'],
      id: ['proposal', 'penawaran', 'quotation', 'hitung harga', 'dapat harga', 'estimasi harga', 'bikin rab', 'rab', 'surat penawaran', 'tender', 'kasih harga', 'minta harga', 'hitung biaya proyek', 'kalkulasi harga', 'penawaran harga'],
    },
    antiSignals: ['proposal hibah'],
    consequence: 1,
    baseEffort: 4,
    setupHours: 40,
    timeToValueWeeks: 4,
    readinessFrom: 'data',
    agentType: null,
  },
  {
    id: 'mkt_content',
    area: 'sales_marketing',
    title: { en: 'Marketing content', id: 'Produksi konten pemasaran' },
    automates: {
      en: 'Drafts posts and a content calendar from a short brief. A person approves before anything is published.',
      id: 'Membuat draf konten dan kalender dari brief singkat. Tim menyetujui sebelum tayang.',
    },
    signals: {
      en: ['social media', 'content calendar', 'marketing content', 'captions', 'newsletter', 'content', 'posts', 'promotional'],
      id: ['konten', 'caption', 'media sosial', 'medsos', 'sosmed', 'posting+instagram', 'kalender konten', 'materi promosi', 'bikin promosi', 'desain promo', 'instagram+jadwal', 'tiktok', 'copywriting', 'brosur', 'katalog produk'],
    },
    antiSignals: [],
    consequence: 0.5,
    baseEffort: 3,
    setupHours: 25,
    timeToValueWeeks: 3,
    readinessFrom: 'process',
    agentType: 'marketing_content',
  },
  {
    id: 'cs_ticket_triage',
    area: 'customer_service',
    title: { en: 'Customer questions and complaints', id: 'Pertanyaan dan keluhan pelanggan' },
    automates: {
      en: 'Answers common questions, sorts the rest by urgency and hands them to the right person.',
      id: 'Menjawab pertanyaan umum, mengurutkan sisanya menurut urgensi, dan meneruskannya ke orang yang tepat.',
    },
    signals: {
      en: ['support ticket', 'tickets', 'customer support', 'customer service', 'customer question', 'customer complaint', 'complaint', 'answering+customer', 'slow+repl', 'customers+ask', 'customers+asking', 'same questions', 'customer messages', 'customer emails', 'replying+customers', 'reviews+reply'],
      id: ['tiket', 'keluhan pelanggan', 'komplain', 'layanan pelanggan', 'customer service', 'balas+chat', 'balas+wa', 'balas+whatsapp', 'balas+pelanggan', 'chat+numpuk', 'pertanyaan pelanggan', 'pertanyaan+berulang', 'pelanggan+tanya', 'nanya', 'tanya+terus', 'tanya+berulang', 'pertanyaan+sama', 'chat pelanggan', 'chat masuk', 'telat dibalas', 'telat dijawab', 'lama dibalas', 'slow respon', 'slow response', 'garansi', 'retur', 'refund'],
    },
    antiSignals: ['resi', 'status pengiriman', 'status pesanan', 'order status', 'tracking number'],
    consequence: 1,
    baseEffort: 5,
    setupHours: 60,
    timeToValueWeeks: 6,
    readinessFrom: 'data',
    agentType: 'customer_service',
  },
  {
    id: 'cs_order_status',
    area: 'customer_service',
    title: { en: 'Order and delivery status updates', id: 'Info status pesanan dan resi' },
    automates: {
      en: 'Tells customers where their order is without anyone looking it up.',
      id: 'Memberi tahu pelanggan posisi pesanannya tanpa tim harus mengecek satu per satu.',
    },
    signals: {
      en: ['order status', 'where is my order', 'tracking number', 'delivery status', 'shipment status', 'where+order', 'parcel'],
      id: ['resi', 'status pesanan', 'status pengiriman', 'status paket', 'status order', 'paket sampai mana', 'barang sampai mana', 'pesanan sampai mana', 'tanya+pengiriman', 'tanya+paket', 'lacak+paket', 'lacak+kiriman'],
    },
    antiSignals: [],
    consequence: 1,
    baseEffort: 4,
    setupHours: 40,
    timeToValueWeeks: 4,
    readinessFrom: 'data',
    agentType: 'customer_service',
  },
  {
    id: 'ops_order_entry',
    area: 'operations',
    title: { en: 'Order entry from several channels', id: 'Input pesanan dari banyak kanal' },
    automates: {
      en: 'Collects orders from every channel into one list, without retyping.',
      id: 'Mengumpulkan pesanan dari semua kanal ke satu daftar tanpa diketik ulang.',
    },
    signals: {
      en: ['order entry', 'entering orders', 'orders+spreadsheet', 'orders+manual', 'orders+whatsapp', 'retype+order', 're-key+order', 'orders+phone', 'orders+copy', 'orders+email', 'incoming orders'],
      id: ['input+pesanan', 'input+order', 'pesanan+ulang', 'pesanan+excel', 'pesanan+spreadsheet', 'pesanan+marketplace', 'order+marketplace', 'catat+pesanan', 'pesanan+whatsapp', 'pesanan+wa', 'rekap+pesanan', 'orderan', 'order masuk', 'pesenan', 'pesanan masuk', 'pesanan+telepon', 'pesanan+salah', 'pesanan+buku', 'terima pesanan'],
    },
    antiSignals: ['purchase order'],
    consequence: 1,
    baseEffort: 5,
    setupHours: 60,
    timeToValueWeeks: 6,
    readinessFrom: 'data',
    agentType: null,
  },
  {
    id: 'ops_inventory',
    area: 'operations',
    title: { en: 'Stock checks and reordering', id: 'Pantauan stok dan pemesanan ulang' },
    automates: {
      en: 'Checks stock every day and suggests what to reorder before it runs out.',
      id: 'Mengecek stok setiap hari dan menyarankan apa yang perlu dipesan sebelum habis.',
    },
    signals: {
      en: ['inventory', 'stockout', 'out of stock', 'stock level', 'stock count', 'stock-take', 'stocktake', 'warehouse+count', 'stock', 'spare parts', 'expired+goods', 'overstock'],
      id: ['stok', 'stock', 'persediaan', 'opname', 'bahan baku+habis', 'kehabisan+barang', 'barang+gudang', 'sparepart', 'suku cadang', 'barang+kosong', 'barang+habis', 'bahan+habis', 'obat+habis', 'kedaluwarsa', 'kadaluarsa', 'expired', 'barang+hilang', 'sisa barang'],
    },
    antiSignals: ['stock photo'],
    consequence: 1,
    baseEffort: 5,
    setupHours: 60,
    timeToValueWeeks: 6,
    readinessFrom: 'data',
    agentType: 'operations_inventory',
  },
  {
    id: 'ops_purchasing',
    area: 'operations',
    title: { en: 'Purchase requests and orders', id: 'Permintaan pembelian dan PO' },
    automates: {
      en: 'Turns a purchase request into a draft purchase order for approval.',
      id: 'Mengubah permintaan pembelian menjadi draf PO untuk disetujui.',
    },
    signals: {
      en: ['purchase order', 'purchase request', 'purchasing', 'procurement', 'buying+materials', 'ordering+materials'],
      id: ['po', 'purchase order', 'permintaan pembelian', 'pembelian bahan', 'pembelian barang', 'pengadaan', 'belanja bahan', 'order bahan', 'beli bahan', 'pesan bahan', 'order ke supplier', 'pesan ke supplier', 'bandingin+supplier', 'bandingkan+supplier'],
    },
    antiSignals: [],
    consequence: 0.5,
    baseEffort: 5,
    setupHours: 50,
    timeToValueWeeks: 6,
    readinessFrom: 'process',
    agentType: 'operations_inventory',
  },
  {
    id: 'ops_dispatch',
    area: 'operations',
    title: { en: 'Delivery, routes and proof of delivery', id: 'Pengiriman, rute, dan bukti kirim' },
    automates: {
      en: 'Assigns deliveries, shares the route and collects proof of delivery digitally.',
      id: 'Membagi pengiriman, membagikan rute, dan mengumpulkan bukti kirim secara digital.',
    },
    signals: {
      en: ['dispatch', 'delivery route', 'route planning', 'proof of delivery', 'driver+schedule', 'drivers+assign', 'deliveries', 'delivery+late', 'drivers', 'fleet', 'routes'],
      id: ['rute', 'sopir', 'supir', 'dispatcher', 'kurir', 'bukti kirim', 'surat jalan', 'armada', 'jadwal pengiriman', 'jadwal kirim', 'kirim barang', 'pengantaran', 'antar barang', 'driver', 'pengiriman+telat', 'pengiriman+terlambat', 'muatan', 'truk'],
    },
    antiSignals: [],
    consequence: 1,
    baseEffort: 6,
    setupHours: 80,
    timeToValueWeeks: 8,
    readinessFrom: 'process',
    agentType: null,
  },
  {
    id: 'ops_production_planning',
    area: 'operations',
    title: { en: 'Production scheduling', id: 'Jadwal produksi' },
    automates: {
      en: 'Keeps one production schedule up to date and tells everyone affected when it changes.',
      id: 'Menjaga satu jadwal produksi tetap terbaru dan memberi tahu semua yang terdampak saat berubah.',
    },
    signals: {
      en: ['production schedule', 'production plan', 'production planning', 'machine schedule', 'production line', 'work order', 'work orders', 'bottleneck+production'],
      id: ['jadwal produksi', 'rencana produksi', 'perencanaan produksi', 'antrean produksi', 'antrian produksi', 'urutan kerja', 'line+nganggur', 'mesin+nganggur', 'jadwal mesin', 'surat perintah kerja', 'spk', 'target produksi', 'produksi+telat', 'produksi+molor'],
    },
    antiSignals: [],
    consequence: 1,
    baseEffort: 7,
    setupHours: 120,
    timeToValueWeeks: 12,
    readinessFrom: 'process',
    agentType: null,
  },
  {
    id: 'hr_recruiting',
    area: 'hr',
    title: { en: 'Applicant screening', id: 'Seleksi pelamar' },
    automates: {
      en: 'Sorts applications against the job requirements. A person decides who moves forward.',
      id: 'Memilah lamaran menurut syarat posisi. Keputusan tetap di tangan tim.',
    },
    signals: {
      en: ['recruit', 'recruiting', 'recruitment', 'hiring', 'applicant', 'screening+cv', 'resume', 'resumes', 'job applications', 'vacancy', 'vacancies', 'candidates', 'interviews'],
      id: ['rekrut', 'rekrutmen', 'pelamar', 'lamaran', 'cv', 'seleksi+karyawan', 'wawancara+kandidat', 'kandidat', 'lowongan', 'cari karyawan', 'cari orang+susah', 'cari pegawai', 'interview', 'wawancara'],
    },
    antiSignals: [],
    consequence: 0.5,
    baseEffort: 4,
    setupHours: 40,
    timeToValueWeeks: 4,
    readinessFrom: 'process',
    agentType: null,
  },
  {
    id: 'hr_attendance_payroll',
    area: 'hr',
    title: { en: 'Attendance and payroll recap', id: 'Rekap absensi dan gaji' },
    automates: {
      en: 'Combines attendance and overtime into a payroll recap for a person to check.',
      id: 'Menggabungkan absensi dan lembur menjadi rekap gaji untuk diperiksa tim.',
    },
    signals: {
      en: ['payroll', 'attendance', 'timesheet', 'overtime', 'shift schedule', 'salary', 'salaries', 'wages', 'clock in', 'roster'],
      id: ['absen', 'absensi', 'lembur', 'gajian', 'penggajian', 'payroll', 'hitung gaji', 'rekap gaji', 'presensi', 'jadwal shift', 'kartu jam', 'jam kerja', 'slip gaji', 'gaji', 'upah', 'cuti', 'jadwal piket', 'jadwal jaga', 'shift'],
    },
    antiSignals: ['jam kerja sama'],
    consequence: 1,
    baseEffort: 6,
    setupHours: 80,
    timeToValueWeeks: 8,
    readinessFrom: 'data',
    agentType: null,
  },
  {
    id: 'hr_onboarding',
    area: 'hr',
    title: { en: 'New staff onboarding', id: 'Orientasi karyawan baru' },
    automates: {
      en: 'Walks new people through a checklist, documents and first tasks.',
      id: 'Memandu orang baru lewat daftar tugas, dokumen, dan pekerjaan pertama.',
    },
    signals: {
      en: ['onboarding', 'new hire', 'new hires', 'new employee', 'new staff', 'training new', 'new joiners', 'turnover+training'],
      id: ['onboarding', 'karyawan baru', 'pegawai baru', 'staf baru', 'relawan baru', 'anak baru', 'orientasi', 'ngajarin+baru', 'melatih+baru', 'training+baru', 'karyawan+keluar masuk'],
    },
    antiSignals: [],
    consequence: 0.5,
    baseEffort: 3,
    setupHours: 25,
    timeToValueWeeks: 3,
    readinessFrom: 'process',
    agentType: null,
  },
  {
    id: 'prod_feedback',
    area: 'product',
    title: { en: 'Customer feedback summary', id: 'Rangkuman masukan pelanggan' },
    automates: {
      en: 'Collects feedback from every channel and groups it by topic.',
      id: 'Mengumpulkan masukan dari semua kanal dan mengelompokkannya menurut topik.',
    },
    signals: {
      en: ['customer feedback', 'user feedback', 'feature request', 'product feedback', 'survey responses', 'feature+asked', 'reviews+product', 'what users want'],
      id: ['feedback', 'masukan pelanggan', 'masukan pengguna', 'masukan customer', 'permintaan fitur', 'hasil survei', 'fitur+minta', 'fitur+diminta', 'ulasan', 'review pengguna', 'keinginan pengguna', 'kritik saran', 'kritik dan saran'],
    },
    antiSignals: [],
    consequence: 0.5,
    baseEffort: 4,
    setupHours: 40,
    timeToValueWeeks: 4,
    readinessFrom: 'data',
    agentType: null,
  },
  {
    id: 'prod_project_tracking',
    area: 'product',
    title: { en: 'Project and task status', id: 'Status proyek dan tugas' },
    automates: {
      en: 'Keeps tasks and deadlines moving and reports progress without a status meeting.',
      id: 'Menjaga tugas dan tenggat tetap jalan, lalu melaporkan progres tanpa rapat status.',
    },
    signals: {
      en: ['project status', 'task tracking', 'missed deadline', 'project update', 'project tracking', 'projects+late', 'projects+delayed', 'who is doing what', 'tasks+forgotten', 'milestones'],
      id: ['status proyek', 'progres proyek', 'progress proyek', 'status project', 'tugas+terlewat', 'deadline+terlewat', 'deadline+lewat', 'update proyek', 'proyek+molor', 'proyek+telat', 'proyek+terlambat', 'tugas+kelupaan', 'tugas+lupa', 'kerjaan+lupa', 'progres+tanya', 'siapa mengerjakan apa', 'deadline'],
    },
    antiSignals: [],
    consequence: 0.5,
    baseEffort: 3,
    setupHours: 25,
    timeToValueWeeks: 3,
    readinessFrom: 'process',
    agentType: 'autonomous',
  },
  {
    id: 'x_reporting',
    area: 'cross',
    title: { en: 'Routine reports', id: 'Laporan rutin' },
    automates: {
      en: 'Builds the regular report from your existing data on a schedule.',
      id: 'Menyusun laporan rutin dari data yang sudah ada sesuai jadwal.',
    },
    signals: {
      en: ['weekly report', 'monthly report', 'reporting', 'compile+report', 'build+report', 'preparing+report', 'manual report', 'reports+manual', 'sales recap', 'reports', 'numbers+branch', 'figures+branch', 'dashboard', 'kpi', 'consolidat'],
      id: ['laporan', 'pelaporan', 'rekap penjualan', 'rekap harian', 'rekap bulanan', 'rekap mingguan', 'rekap omzet', 'data cabang', 'angka+cabang', 'omzet+cabang', 'penjualan+cabang', 'gabung+data', 'gabungin+data', 'dashboard', 'tutup buku', 'closing bulanan'],
    },
    antiSignals: ['laporan pajak', 'lapor pajak', 'tax report', 'expense report'],
    consequence: 0.5,
    baseEffort: 4,
    setupHours: 40,
    timeToValueWeeks: 4,
    readinessFrom: 'data',
    agentType: 'data_analyst',
  },
  {
    id: 'x_data_entry',
    area: 'cross',
    title: { en: 'Re-typing from paper, photos or scans', id: 'Input ulang dari kertas, foto, atau scan' },
    automates: {
      en: 'Reads the document and fills in the data. A person checks the ones it is unsure about.',
      id: 'Membaca dokumen lalu mengisi datanya. Tim memeriksa bagian yang meragukan.',
    },
    signals: {
      en: ['re-key', 'rekey', 'retype', 're-type', 'data entry', 're-enter', 'handwritten', 'scanned', 'copying+into', 'copy paste', 'copy-paste', 'paper forms', 'typing'],
      id: ['ketik ulang', 'input ulang', 'diketik', 'disalin', 'salin ulang', 'tulisan tangan', 'foto+buku', 'foto+nota', 'foto+catatan', 'input+nota', 'input+kuitansi', 'scan', 'data entry', 'papan tulis', 'pakai tangan', 'tulis tangan', 'nulis+buku', 'dicatat+buku', 'catat+buku', 'ketik+ulang', 'pindahkan+excel', 'mindahin+excel', 'copy paste', 'formulir kertas', 'pdf+excel'],
    },
    antiSignals: ['pesanan', 'order'],
    consequence: 0.5,
    baseEffort: 5,
    setupHours: 60,
    timeToValueWeeks: 5,
    readinessFrom: 'process',
    agentType: null,
  },
  {
    id: 'x_approvals',
    area: 'cross',
    title: { en: 'Internal approvals', id: 'Persetujuan internal' },
    automates: {
      en: 'Sends each request to the right approver and reminds them until it is decided.',
      id: 'Mengirim tiap permintaan ke orang yang berwenang dan mengingatkan sampai diputuskan.',
    },
    signals: {
      en: ['approval', 'approvals', 'sign-off', 'waiting for sign', 'sign off', 'waiting+manager', 'waiting+boss'],
      id: ['approval', 'persetujuan', 'disetujui', 'tanda tangan+direktur', 'tanda tangan+atasan', 'tanda tangan+bos', 'nunggu acc', 'minta acc', 'menunggu acc', 'nunggu+bos', 'nunggu+direktur', 'nunggu+atasan', 'menunggu+direktur', 'acc bos', 'izin atasan'],
    },
    antiSignals: [],
    consequence: 0.5,
    baseEffort: 4,
    setupHours: 40,
    timeToValueWeeks: 4,
    readinessFrom: 'process',
    agentType: null,
  },
  {
    id: 'x_email_triage',
    area: 'cross',
    title: { en: 'Incoming email sorting', id: 'Pemilahan email masuk' },
    automates: {
      en: 'Sorts incoming email, drafts replies and points out what needs an answer today.',
      id: 'Memilah email masuk, menyiapkan draf balasan, dan menunjukkan mana yang harus dijawab hari ini.',
    },
    signals: {
      en: ['inbox', 'emails+pile', 'too many emails', 'unread email', 'sorting email', 'shared mailbox', 'emails', 'email+missed'],
      id: ['email+numpuk', 'email+menumpuk', 'email masuk', 'email+terlewat', 'inbox', 'pilah+email', 'kotak masuk', 'email+kelewat', 'email+kebanyakan', 'baca email', 'balas email', 'email+banyak'],
    },
    antiSignals: [],
    consequence: 0.5,
    baseEffort: 3,
    setupHours: 25,
    timeToValueWeeks: 3,
    readinessFrom: 'process',
    agentType: null,
  },
  {
    id: 'x_scheduling',
    area: 'cross',
    title: { en: 'Appointments and reminders', id: 'Jadwal dan pengingat janji' },
    automates: {
      en: 'Books appointments and sends reminders before the date.',
      id: 'Mencatat janji dan mengirim pengingat sebelum harinya.',
    },
    signals: {
      en: ['appointment', 'appointments', 'no-show', 'no-shows', 'booking', 'bookings', 'scheduling meetings', 'double booked', 'double booking', 'calendar', 'reschedul'],
      id: ['lupa+jadwal', 'mengingatkan+jadwal', 'jadwal kontrol', 'janji temu', 'booking', 'reservasi', 'jadwal+bentrok', 'atur+jadwal', 'tanpa booking', 'jadwal+tabrakan', 'jadwal+lupa', 'antre', 'antrean pelanggan', 'pengingat', 'bikin janji', 'buat janji', 'jadwal dokter', 'jadwal teknisi'],
    },
    antiSignals: ['jadwal produksi', 'jadwal shift', 'jadwal kirim', 'jadwal pengiriman', 'sopir', 'supir', 'jadwal mesin', 'jadwal jaga', 'jadwal piket', 'jadwal posting'],
    consequence: 1,
    baseEffort: 3,
    setupHours: 25,
    timeToValueWeeks: 3,
    readinessFrom: 'process',
    agentType: null,
  },
  {
    id: 'x_contracts',
    area: 'cross',
    title: { en: 'Contracts and signatures', id: 'Kontrak dan tanda tangan' },
    automates: {
      en: 'Fills in the contract template, sends it for signature and tracks renewal dates.',
      id: 'Mengisi template kontrak, mengirimnya untuk ditandatangani, dan memantau tanggal perpanjangan.',
    },
    signals: {
      en: ['contract', 'contracts', 'agreements', 'e-signature', 'renewal', 'renewals', 'nda', 'lease'],
      id: ['kontrak', 'perjanjian kerja sama', 'surat perjanjian', 'mou', 'pks', 'surat perikatan', 'perpanjangan sewa', 'perjanjian', 'surat sewa', 'akad'],
    },
    antiSignals: ['kontraktor'],
    consequence: 0.5,
    baseEffort: 4,
    setupHours: 40,
    timeToValueWeeks: 4,
    readinessFrom: 'process',
    agentType: null,
  },
]

const BY_ID = new Map(PROCESS_LIBRARY.map((p) => [p.id, p]))

export function getProcess(id: ProcessId): ProcessTemplate {
  return BY_ID.get(id)!
}

export function isProcessId(v: unknown): v is ProcessId {
  return typeof v === 'string' && (PROCESS_IDS as readonly string[]).includes(v)
}
