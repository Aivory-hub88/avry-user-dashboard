import { describe, expect, it } from 'vitest'
import { getKpiStatus } from './kpiStatus'

describe('getKpiStatus', () => {
  it.each([
    // Thousands and decimals, Indonesian and English
    ['1.316 jam per tahun', '900 jam', '', 'yellow'],
    ['1.316 jam per tahun', '1.400', '', 'green'],
    ['1,316 hours per year', '1316', '', 'green'],
    ['Rp 53.249.045 per tahun', 'Rp 40.000.000', '', 'yellow'],
    ['Rp 53.249.045 per tahun', 'Rp 9.000.000', '', 'red'],
    ['Rp 53.249.045 per tahun', '55 juta', '', 'green'],
    ['Rp53.249.045/thn penghematan', 'Rp60.000.000', '', 'green'],
    ['Rp 1,5 M', 'Rp 800 juta', '', 'yellow'],
    ['$1.5M', '$1,600,000', '', 'green'],
    ['17,5%', '17.5%', '', 'green'],
    ['17,5%', '9', '', 'yellow'],
    // Smaller is better
    ['< 2 jam', '5 jam', '', 'red'],
    ['< 2 jam', '3 jam', '', 'yellow'],
    ['≤ 2 hours', '1.5 hours', '', 'green'],
    ['di bawah Rp 10.000', 'Rp 12.000', '', 'yellow'],
    ['tidak lebih dari 3 hari', '2 hari', '', 'green'],
    ['0 kesalahan', '4', '', 'red'],
    ['0', '0', '', 'green'],
    ['1 hingga 2 bulan', '1 bulan', 'Payback', 'green'],
    ['1–2 bulan', '5 bulan', 'Payback', 'red'],
    ['2 jam', '5 jam', 'Waktu respons', 'red'],
    ['from 8 hours to 2 hours', '6 hours', '', 'red'],
    // Larger is better
    ['5+ workflows (in production)', '5', '', 'green'],
    ['tidak kurang dari 5', '6', '', 'green'],
    ['25+ jam', '30 jam', 'Waktu yang dihemat per minggu', 'green'],
    ['20%', '30%', 'Penurunan biaya', 'green'],
    ['dari 17,5% menjadi 60%', '35%', '', 'yellow'],
    ['212% (4-year ROI)', '120%', '', 'yellow'],
    ['212%', '-10%', 'ROI', 'red'],
    ['Rp 50-60 juta', 'Rp 52 juta', '', 'green'],
    // Not comparable: no status
    ['1.316 jam per tahun', '25 jam per minggu', '', 'none'],
    ['< 2 jam', '30 menit', '', 'none'],
    ['5+', '60%', '', 'none'],
    ['Perlu dikonfirmasi', '10', '', 'none'],
    ['60%', 'belum tahu', '', 'none'],
    ['60%', ' ', '', 'none'],
    ['60%', undefined, '', 'none'],
  ])('target "%s", actual "%s" %s: %s', (target, actual, label, status) => {
    expect(getKpiStatus(target, actual, label)).toBe(status)
  })
})
