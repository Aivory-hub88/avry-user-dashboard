import { expect, it } from 'vitest'
import { readWeeklyHours } from './processMatching'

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
])('%s', (s, h) => expect(readWeeklyHours(s)).toBeCloseTo(h as number, 5))

it.each(['', 'setiap jam 5 sore', 'lama banget', 'jamu 5 botol', '0 jam', 'jadwal jamaah 3'])('no amount in "%s"', (s) => expect(readWeeklyHours(s)).toBeNull())
