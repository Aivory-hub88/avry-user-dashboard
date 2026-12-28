import { describe, expect, it } from 'vitest'
import { extractSuiteDownloads } from './SuiteDownloadCard'

describe('extractSuiteDownloads', () => {
  it('extracts markdown suite download links with file extensions', () => {
    const text =
      'Here is your budget: [December Budget.xlsx](https://suite.aivory.uk/api/v1/suite/agent-downloads/avd_abc123) ' +
      'and [Q1 Summary.docx](https://suite.aivory.uk/api/v1/suite/agent-downloads/avd_def456).'
    expect(extractSuiteDownloads(text)).toEqual([
      {
        url: 'https://suite.aivory.uk/api/v1/suite/agent-downloads/avd_abc123',
        label: 'December Budget.xlsx',
        ext: 'XLSX',
      },
      {
        url: 'https://suite.aivory.uk/api/v1/suite/agent-downloads/avd_def456',
        label: 'Q1 Summary.docx',
        ext: 'DOCX',
      },
    ])
  })

  it('extracts bare suite download URLs without duplicating markdown links', () => {
    const text =
      '[Report.pdf](https://suite.aivory.uk/api/v1/suite/agent-downloads/avd_1) ' +
      'https://suite.aivory.uk/api/v1/suite/agent-downloads/avd_1 ' +
      'https://suite.aivory.uk/api/v1/suite/agent-downloads/avd_2'
    const out = extractSuiteDownloads(text)
    expect(out).toHaveLength(2)
    expect(out[0].ext).toBe('PDF')
    expect(out[1].url).toContain('avd_2')
  })

  it('ignores unrelated URLs', () => {
    expect(extractSuiteDownloads('See https://example.com/file.xlsx')).toEqual([])
  })
})
