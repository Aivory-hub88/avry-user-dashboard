import { describe, expect, it } from 'vitest'
import { profileSop, sopHasSteps, structuredSops } from './sopEvidence'

const sop = `SOP Penerimaan Pesanan
PIC: Admin gudang
1. Terima pesanan dari marketplace
2. Cek stok di sheet
3) Cetak label
- Kirim konfirmasi ke pelanggan`

describe('profileSop', () => {
  it('counts numbered and bulleted steps and finds an owner', () => {
    const p = profileSop('sop-pesanan.docx', sop)
    expect(p.steps).toBe(4)
    expect(p.hasOwner).toBe(true)
    expect(p.chars).toBeGreaterThan(40)
    expect(sopHasSteps(p)).toBe(true)
  })

  it('does not take a plain description for a procedure', () => {
    const p = profileSop('profile.pdf', 'Kami adalah perusahaan distribusi yang melayani toko ritel di Jawa.')
    expect(p.steps).toBe(0)
    expect(p.hasOwner).toBe(false)
    expect(sopHasSteps(p)).toBe(false)
  })

  it('keeps only documents that list steps', () => {
    const a = profileSop('a.txt', sop)
    const b = profileSop('b.txt', 'hanya paragraf')
    expect(structuredSops([a, b])).toEqual([a])
    expect(structuredSops(undefined)).toEqual([])
  })
})
