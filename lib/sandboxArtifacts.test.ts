import { describe, expect, it } from 'vitest'
import { extractSandboxRefs, withoutSandboxRefs } from './sandboxArtifacts'

describe('extractSandboxRefs', () => {
  it('returns empty when no sandbox URLs appear', () => {
    expect(extractSandboxRefs('Hello world')).toEqual([])
  })

  it('pairs unique thumbnail and artifact URLs in order', () => {
    const t1 = '/api/v1/sandbox/thumbnails/11111111-1111-1111-1111-111111111111'
    const a1 = '/api/v1/sandbox/artifacts/22222222-2222-2222-2222-222222222222'
    const msg = `Here is your invoice (${a1}) and preview (${t1}). Duplicate: ${t1}`
    expect(extractSandboxRefs(msg)).toEqual([{ thumbnailUrl: t1, artifactUrl: a1 }])
  })

  it('handles thumbnail-only terminal snapshots', () => {
    const t1 = '/api/v1/sandbox/thumbnails/33333333-3333-3333-3333-333333333333'
    expect(extractSandboxRefs(`Command finished: ${t1}`)).toEqual([
      { thumbnailUrl: t1, artifactUrl: undefined },
    ])
  })
})

describe('withoutSandboxRefs', () => {
  it('drops the links and hides server paths', () => {
    const file = `/home/x/.data/agents/leads_qualifier/workspace/uploads/${'a'.repeat(64)}.pdf`
    const link = '/api/v1/sandbox/artifacts/22222222-2222-2222-2222-222222222222'
    expect(withoutSandboxRefs(`Saved as \`${file}\`.\n\n${link}`)).toBe('Saved as `document.pdf`.')
  })

  it('leaves other paths and text alone', () => {
    expect(withoutSandboxRefs('See /docs/uploads/guide.pdf')).toBe('See /docs/uploads/guide.pdf')
  })
})
