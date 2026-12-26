import { describe, expect, it } from 'vitest'
import { splitPainPoints } from './bottleneckQuantification'

describe('splitPainPoints', () => {
  it('keeps a comma inside a line when problems are given one per line', () => {
    expect(splitPainPoints('Stok selisih, terutama di cabang\nPenagihan manual'))
      .toEqual(['Stok selisih, terutama di cabang', 'Penagihan manual'])
  })
  it('still splits a single line on commas', () => {
    expect(splitPainPoints('Stok selisih, Penagihan manual')).toEqual(['Stok selisih', 'Penagihan manual'])
  })
})
