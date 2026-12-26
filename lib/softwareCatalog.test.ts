import { describe, it, expect } from 'vitest'
import {
  selectSoftwareRecommendations,
  selectSoftwareForContext,
  resolveMarket,
  formatPick,
  CATALOG_FOR_TESTS,
} from './softwareCatalog'

const MAX_PRICE_AGE_DAYS = 183

describe('catalog hygiene', () => {
  it('every price was checked within the last 6 months', () => {
    const now = Date.now()
    const stale = CATALOG_FOR_TESTS
      .filter((e) => (now - new Date(e.priceCheckedAt).getTime()) / 86_400_000 > MAX_PRICE_AGE_DAYS)
      .map((e) => `${e.name} (checked ${e.priceCheckedAt})`)
    // When this fails: re-check those vendors' pricing pages, update priceUSD
    // / priceNote and priceCheckedAt. Stale prices go to clients in the PDF.
    expect(stale).toEqual([])
  })

  it('never recommends a workflow-automation platform (Aivory is one)', () => {
    const names = CATALOG_FOR_TESTS.map((e) => e.name.toLowerCase())
    for (const competitor of ['make', 'n8n', 'zapier', 'power automate', 'ifttt']) {
      expect(names.some((n) => n === competitor || n.startsWith(`${competitor} `))).toBe(false)
    }
    expect(CATALOG_FOR_TESTS.some((e) => /workflow automation/i.test(e.category.en))).toBe(false)
  })

  it('fee/usage/quote entries carry the published rate note; others a real price', () => {
    for (const e of CATALOG_FOR_TESTS) {
      if (e.priceBasis === 'transaction_fee' || e.priceBasis === 'usage') expect(e.priceNote, e.name).toBeTruthy()
      expect(e.priceUSD, e.name).toBeGreaterThanOrEqual(0)
      expect(e.vendorUrl.startsWith('https://'), e.name).toBe(true)
    }
  })
})

describe('resolveMarket', () => {
  it('uses the operating country first, the currency as fallback', () => {
    expect(resolveMarket('Saudi Arabia', 'USD')).toBe('sa')
    expect(resolveMarket(undefined, 'IDR')).toBe('id')
    expect(resolveMarket('Other', 'IDR')).toBe('id')
    expect(resolveMarket('United Kingdom', 'IDR')).toBe('gb')
  })
})

const pick = (market: Parameters<typeof resolveMarket>[0], currency: 'IDR' | 'SAR' | 'USD', pains: string[], fte = 33) =>
  selectSoftwareRecommendations({ currency, painPoints: pains, fteCountInScope: fte, market: resolveMarket(market, currency) }).map((p) => p.name)

describe('market-aware selection', () => {
  const pains = ['Daily sales recap from each outlet is done by hand at the cashier', 'Chasing payment from customers and reconciliation of invoices']
  it('Indonesia → Moka POS + Midtrans', () => {
    const names = pick('Indonesia', 'IDR', pains)
    expect(names).toContain('Moka POS')
    expect(names).toContain('Midtrans')
    expect(names).not.toContain('Foodics')
    expect(names).not.toContain('Stripe')
  })
  it('Saudi Arabia → Foodics + Tap Payments + Qoyod', () => {
    const names = pick('Saudi Arabia', 'SAR', [...pains, 'Accounting and VAT filing in Excel'])
    expect(names).toContain('Foodics')
    expect(names).toContain('Tap Payments')
    expect(names).toContain('Qoyod')
    expect(names).not.toContain('Moka POS')
  })
  it('United States → Square POS + Stripe', () => {
    const names = pick('United States', 'USD', pains)
    expect(names).toContain('Square POS')
    expect(names).toContain('Stripe')
  })
  it('logistics pains surface OCR and delivery tools (the screenshot case)', () => {
    const names = pick('Indonesia', 'IDR', [
      'Dispatchers re-key orders from email and WhatsApp into the TMS by hand',
      'Shipment status updates to customers are chased manually',
      'Invoice and proof-of-delivery reconciliation causes billing delays',
    ])
    expect(names).toContain('Google Document AI')
    expect(names).toContain('Onfleet')
  })
})

describe('selectSoftwareForContext', () => {
  it('splits the stored pain-point textarea and reads the operating country', () => {
    const names = selectSoftwareForContext(
      { qualitative: { topPainPoints: 'Stock runs out without anyone noticing\nOutlet cashier recap by hand', operatingCountry: 'Indonesia' }, quantitative: { fteCountInScope: 10 } },
      [],
      'IDR',
    ).map((p) => p.name)
    expect(names).toContain('Moka POS')
    expect(names.some((n) => n === 'Zoho Inventory' || n === 'Odoo')).toBe(true)
  })
})

describe('formatPick', () => {
  it('shows the published note for fee, usage and quote bases', () => {
    const midtrans = CATALOG_FOR_TESTS.find((e) => e.name === 'Midtrans')!
    expect(formatPick(midtrans, 'IDR', 16_000, 'id')).toContain('QRIS')
    expect(formatPick({ priceUSD: 0, priceBasis: 'quote' }, 'SAR', 3.75, 'en')).toBe('Pricing on request')
    expect(formatPick({ priceUSD: 18, priceBasis: 'per_location' }, 'IDR', 16_600, 'id')).toMatch(/\/outlet\/bln$/)
  })
})

describe('price labels', () => {
  it('Looker Studio is a free hosted plan, not self-host', () => {
    const looker = CATALOG_FOR_TESTS.find((e) => e.name === 'Google Looker Studio')!
    expect(formatPick(looker, 'IDR', 17_900, 'en')).toBe('Free plan available')
    expect(formatPick(looker, 'IDR', 17_900, 'id')).toBe('Paket gratis tersedia')
  })
  it('IDR scale words and decimal marks follow the report language', () => {
    const onfleet = CATALOG_FOR_TESTS.find((e) => e.name === 'Onfleet')!
    expect(formatPick(onfleet, 'IDR', 17_888, 'en')).toBe('~ Rp 11.07 million/mo (team plan)')
    expect(formatPick(onfleet, 'IDR', 17_888, 'id')).toBe('~ Rp 11,07 juta/bln (paket tim)')
    const qontak = CATALOG_FOR_TESTS.find((e) => e.name === 'Mekari Qontak')!
    expect(formatPick(qontak, 'IDR', 17_880, 'en')).toBe('~ Rp 303,960/user/mo')
    expect(formatPick(qontak, 'IDR', 17_880, 'id')).toBe('~ Rp 303.960/pengguna/bln')
  })
})

describe('coverage and CRM de-duplication', () => {
  const pains = [
    'Stok di gudang dan cabang sering tidak sesuai',
    'Follow-up penjualan lewat WhatsApp sering terlewat',
    'Laporan mingguan direkap manual dari spreadsheet',
    'Invoice dan penagihan dikejar manual',
    'Keluhan pelanggan tidak terlacak',
  ]
  const run = (painPoints: string[], fte = 40, opportunityTitles: string[] = []) =>
    selectSoftwareRecommendations({ currency: 'USD', market: 'id', industry: 'Distribution & retail', fteCountInScope: fte, painPoints, opportunityTitles })
  const crms = (picks: ReturnType<typeof run>) => picks.filter((p) => /CRM/.test(p.category.en) && !/ERP/.test(p.category.en))

  it('gives every stated pain point a pick', () => {
    const names = run(pains).map((p) => p.name)
    expect(names).toContain('Odoo') // stock
    expect(names).toContain('Mekari Qontak') // WhatsApp follow-up
    expect(names).toContain('Google Looker Studio') // manual reports
    expect(names.some((n) => n === 'Midtrans' || n === 'Mekari Jurnal')).toBe(true) // invoicing
    expect(names).toContain('Zoho Desk') // complaints
    expect(names.length).toBeLessThanOrEqual(6)
  })

  it('never lists two CRMs, however the categories are labelled', () => {
    expect(crms(run(pains))).toHaveLength(1)
    expect(crms(run(['Sales pipeline and CRM deals are lost, leads not followed up'], 200))).toHaveLength(1)
  })

  it('still fills the list from opportunity titles when no pain points are given', () => {
    expect(run([], 40, ['Automate invoice collection', 'Weekly report automation']).length).toBeGreaterThan(0)
  })
})

describe("Aivory's own apps", () => {
  const run = (painPoints: string[]) => selectSoftwareRecommendations({ currency: 'IDR', market: 'id', fteCountInScope: 10, painPoints }).map((p) => p.name)
  const SUITE = 'Aivory Suite (Sheet, Paper, PDF)'

  it('recommends the Suite for office files, and never next to Google Workspace', () => {
    const names = run(['Dokumen proposal dan PDF tercecer di file Excel', 'Formulir masih diisi manual'])
    expect(names).toContain(SUITE)
    expect(names).not.toContain('Google Workspace')
  })
  it('recommends Mail for email pains and not without them', () => {
    expect(run(['Email pelanggan menumpuk di inbox pribadi'])).toContain('Aivory Mail')
    expect(run(['Stok gudang sering tidak sesuai'])).not.toContain('Aivory Mail')
  })
  it('never presents the Suite as free', () => {
    const suite = CATALOG_FOR_TESTS.find((e) => e.name === SUITE)!
    expect(suite.priceBasis).toBe('team_size')
    expect(formatPick(suite, 'IDR', 16_000, 'id')).toBe('Per bulan: US$10 s.d. 5 orang · US$19 s.d. 10 · US$29 s.d. 15')
  })
  it('shows the yearly Mail price, not a rounded monthly one', () => {
    const mail = CATALOG_FOR_TESTS.find((e) => e.name === 'Aivory Mail')!
    expect(formatPick(mail, 'USD', 1, 'en')).toBe('US$15/year for 15 mailboxes · Early Access until Feb 2027, regular US$69')
    expect(mail.priceUSD * 12).toBe(15)
  })
})
