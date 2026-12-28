export type SuiteExportFormat = 'xlsx' | 'docx' | 'pdf'

export interface PaperBlock {
  kind: 'heading' | 'heading2' | 'heading3' | 'paragraph' | 'bullet' | 'numbered' | 'table'
  content?: string
  rows?: string[][]
}

function colLetters(idx: number): string {
  let n = idx + 1
  let out = ''
  while (n > 0) {
    n -= 1
    out = String.fromCharCode(65 + (n % 26)) + out
    n = Math.floor(n / 26)
  }
  return out
}

function inlineMdToSafeHtml(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*]+)\*/g, '<i>$1</i>')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
}

function isTableSeparator(line: string): boolean {
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line.trim())
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((c) => c.trim())
}

export function deriveTitleFromMarkdown(markdown: string, fallback = 'Aivory Export'): string {
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const stripped = line.replace(/^#{1,6}\s+/, '').replace(/[*_`]+/g, '').trim()
    if (stripped) {
      return stripped.length > 52 ? stripped.slice(0, 52).trim() : stripped
    }
  }
  return fallback
}

export function parseMarkdownToPaperPayload(markdown: string): { blocks: PaperBlock[] } {
  const lines = markdown.split(/\r?\n/)
  const blocks: PaperBlock[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i].trim()
    if (!line) {
      i += 1
      continue
    }
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const rows: string[][] = [splitTableRow(line)]
      i += 2
      while (i < lines.length && lines[i].trim().includes('|') && !lines[i].trim().startsWith('#')) {
        rows.push(splitTableRow(lines[i]))
        i += 1
      }
      blocks.push({ kind: 'table', rows })
      continue
    }
    if (line.startsWith('### ')) {
      blocks.push({ kind: 'heading3', content: inlineMdToSafeHtml(line.slice(4)) })
    } else if (line.startsWith('## ')) {
      blocks.push({ kind: 'heading2', content: inlineMdToSafeHtml(line.slice(3)) })
    } else if (line.startsWith('# ')) {
      blocks.push({ kind: 'heading', content: inlineMdToSafeHtml(line.slice(2)) })
    } else if (/^[-*+]\s+/.test(line)) {
      blocks.push({ kind: 'bullet', content: inlineMdToSafeHtml(line.replace(/^[-*+]\s+/, '')) })
    } else if (/^\d+\.\s+/.test(line)) {
      blocks.push({ kind: 'numbered', content: inlineMdToSafeHtml(line.replace(/^\d+\.\s+/, '')) })
    } else {
      blocks.push({ kind: 'paragraph', content: inlineMdToSafeHtml(line) })
    }
    i += 1
  }
  if (blocks.length === 0) {
    blocks.push({ kind: 'paragraph', content: markdown.trim() || 'Empty message' })
  }
  return { blocks }
}

export function parseMarkdownToSheetPayload(markdown: string): {
  tabs: Array<{ name: string; cells: Record<string, string> }>
} {
  const lines = markdown.split(/\r?\n/)
  const tableRows: string[][] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i].trim()
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      tableRows.push(splitTableRow(line))
      i += 2
      while (i < lines.length && lines[i].trim().includes('|') && !lines[i].trim().startsWith('#')) {
        tableRows.push(splitTableRow(lines[i]))
        i += 1
      }
      break
    }
    i += 1
  }

  const cells: Record<string, string> = {}
  if (tableRows.length > 0) {
    tableRows.forEach((row, r) => {
      row.forEach((val, c) => {
        if (val !== '') {
          cells[`${colLetters(c)}${r + 1}`] = val
        }
      })
    })
  } else {
    let row = 1
    for (const raw of lines) {
      const cleaned = raw.trim().replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, '')
      if (!cleaned) continue
      cells[`A${row}`] = cleaned
      row += 1
    }
  }
  return { tabs: [{ name: 'Sheet1', cells }] }
}
