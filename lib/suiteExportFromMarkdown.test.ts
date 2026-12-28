import { describe, expect, it } from 'vitest'
import {
  deriveTitleFromMarkdown,
  parseMarkdownToPaperPayload,
  parseMarkdownToSheetPayload,
} from './suiteExportFromMarkdown'

describe('suiteExportFromMarkdown', () => {
  it('derives clean titles from markdown', () => {
    expect(deriveTitleFromMarkdown('# **Q1 Summary**\n\nDetails')).toBe('Q1 Summary')
  })

  it('parses headings, lists, inline formatting, and tables into paper blocks', () => {
    const md = [
      '# Revenue Report',
      '## Highlights',
      'Growth is **strong** and *steady*.',
      '- First item',
      '1. Step one',
      '| Metric | Value |',
      '| --- | --- |',
      '| MRR | 12000 |',
    ].join('\n')
    const { blocks } = parseMarkdownToPaperPayload(md)
    expect(blocks[0]).toEqual({ kind: 'heading', content: 'Revenue Report' })
    expect(blocks[1]).toEqual({ kind: 'heading2', content: 'Highlights' })
    expect(blocks[2]).toEqual({ kind: 'paragraph', content: 'Growth is <b>strong</b> and <i>steady</i>.' })
    expect(blocks[3]).toEqual({ kind: 'bullet', content: 'First item' })
    expect(blocks[4]).toEqual({ kind: 'numbered', content: 'Step one' })
    expect(blocks[5]).toEqual({ kind: 'table', rows: [['Metric', 'Value'], ['MRR', '12000']] })
  })

  it('extracts markdown tables into sheet cells', () => {
    const md = 'Intro\n\n| Item | Cost |\n| --- | --- |\n| Rent | 1000 |\n| Food | 400 |'
    const payload = parseMarkdownToSheetPayload(md)
    expect(payload.tabs[0].cells).toEqual({
      A1: 'Item',
      B1: 'Cost',
      A2: 'Rent',
      B2: '1000',
      A3: 'Food',
      B3: '400',
    })
  })
})
