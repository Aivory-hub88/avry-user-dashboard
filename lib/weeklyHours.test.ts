import { expect, it } from 'vitest'
import { quantifyPainPoints } from './bottleneckQuantification'
import { readWeeklyHours, splitHourEntries } from './weeklyHours'

it.each([
  ['~10 jam', 10], ['7,5 hrs/week', 7.5], ['20 jam/bulan', 240 / 52], ['26 hours per month', 6], ['2 jam sehari', 10], ['2 jam per hari', 10],
  ['1.5h', 1.5], ['faktur 6 jam seminggu', 6], ['10j', 10],
  // a range is its middle
  ['5-10 jam', 7.5], ['5 \u2013 10 hrs', 7.5], ['4 sampai 6 jam', 5], ['3 to 5 hours a week', 4], ['1-2 jam per hari', 7.5],
  // words and minutes
  ['sejam', 1], ['sejam sehari', 5], ['setengah jam tiap hari', 2.5], ['dua jam', 2], ['half an hour every day', 2.5], ['30 menit per hari', 2.5], ['90 minutes', 1.5],
  // several times
  ['3x seminggu 2 jam', 6], ['2 hours, 3 times a week', 6], ['4 jam dua kali sebulan', (4 * 2 * 12) / 52],
  // per head, or already the team's
  ['3 orang masing-masing 4 jam', 12], ['4 jam x 3 orang, per orang', 12], ['3 orang x 4 jam', 12], ['2 people, 5 hours each', 10], ['3 orang total 12 jam', 12], ['3 orang 12 jam', 12], ['2 hours each day', 10],
  ['dua orang masing-masing 1 jam per hari', 10],
  // the period must belong to the amount
  ['Monthly report 8 hours', 8], ['daily reports 5 hrs/week', 5], ['2 hours daily', 10], ['rekap tiap hari 1 jam', 5], ['laporan per bulan: 13 jam', 3],
  ['Invoice 2025 - 10 hrs', 10], ['1 jam 30 menit', 1.5], ['dua setengah jam', 2.5], ['one and a half hours a day', 7.5],
])('%s', (s, h) => expect(readWeeklyHours(s)).toBeCloseTo(h as number, 5))

it.each(['', 'setiap jam 5 sore', 'lama banget', 'jamu 5 botol', '0 jam', 'jadwal jamaah 3'])('no amount in "%s"', (s) => expect(readWeeklyHours(s)).toBeNull())

it('keeps one entry together', () => {
  expect(splitHourEntries('timesheets: 3 people, 4 hours each, quotes 5 hours')).toEqual(['timesheets: 3 people, 4 hours each', 'quotes 5 hours'])
  expect(splitHourEntries('calls 2 hours, 3 times a week; invoices 7,5 hrs')).toEqual(['calls 2 hours, 3 times a week', 'invoices 7,5 hrs'])
  expect(splitHourEntries('order 2-3 jam per hari dan resi 1 jam per hari')).toEqual(['order 2-3 jam per hari', 'resi 1 jam per hari'])
  expect(splitHourEntries('rekap 1 jam dan 30 menit')).toEqual(['rekap 1 jam dan 30 menit'])
  expect(splitHourEntries('two and a half hours on stock and invoices')).toEqual(['two and a half hours on stock and invoices'])
  expect(splitHourEntries('1. stok 3 jam 2. laporan 4 jam')).toEqual(['stok 3 jam', 'laporan 4 jam'])
})

it('the report shows weekly hours and cost from the same reader', () => {
  const q = (topPainPoints: string, painPointHours: string) =>
    quantifyPainPoints({ topPainPoints, painPointHours, hoursReclaimedPerYear: 520, assumedHourlyRateLocal: 100 }).map((p) => [p.hoursPerWeek, p.annualCostLocal])
  expect(q('Rekap stok\nPenagihan telat', 'rekap 2 jam per hari; penagihan 7,5 jam')).toEqual([[10, 52000], [7.5, 39000]])
  expect(q('Stock counts\nLate invoices', '3 hours for invoices, 26 hours a month on stock')).toEqual([[6, 31200], [3, 15600]])
  expect(q('Rekap stok\nPenagihan telat', '10 jam rekap, 5 jam penagihan')).toEqual([[10, 52000], [5, 26000]])
})

it('hours go to the problem they are about, never to the next one in line', () => {
  const h = (topPainPoints: string, painPointHours: string) =>
    quantifyPainPoints({ topPainPoints, painPointHours, hoursReclaimedPerYear: 520, assumedHourlyRateLocal: 100 }).map((p) => p.hoursPerWeek)
  expect(h('Machines sit idle because jobs are not lined up\nThe price of wood keeps rising', 'planning jobs 6 hours; phone calls 4 hours')).toEqual([6, null])
  // other words, same kind of work
  expect(h('Tidak tahu fitur mana yang diminta\nRatusan CV masuk tiap buka lowongan', 'pelamar 10 jam')).toEqual([null, 10])
  // bare numbers follow the order of the problems; without equal counts there is no telling
  expect(h('Rekap stok\nPenagihan telat', '10 jam, 5 jam')).toEqual([10, 5])
  expect(h('Rekap stok\nPenagihan telat', '1. 10 jam per minggu 2. 5 jam per minggu')).toEqual([10, 5])
  expect(h('Rekap stok\nPenagihan telat', '10 jam')).toEqual([null, null])
  expect(h('Rekap stok', 'kira-kira 10 jam')).toEqual([10])
})
