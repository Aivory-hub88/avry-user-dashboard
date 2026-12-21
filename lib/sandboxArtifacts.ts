export interface SandboxRef {
  thumbnailUrl?: string
  artifactUrl?: string
}

const THUMB_RE = /\/api\/v1\/sandbox\/thumbnails\/[0-9a-fA-F-]{36}/g
const ARTIFACT_RE = /\/api\/v1\/sandbox\/artifacts\/[0-9a-fA-F-]{36}/g

/**
 * Extracts unique sandbox thumbnail and artifact URLs referenced in an assistant message.
 * Pairs them in order of appearance so a single card shows both the live preview and download button.
 */
export function extractSandboxRefs(content: string): SandboxRef[] {
  if (!content || !content.includes('/api/v1/sandbox/')) return []
  const thumbs = Array.from(new Set(content.match(THUMB_RE) ?? []))
  const artifacts = Array.from(new Set(content.match(ARTIFACT_RE) ?? []))
  const count = Math.max(thumbs.length, artifacts.length)
  const refs: SandboxRef[] = []
  for (let i = 0; i < count; i++) {
    refs.push({
      thumbnailUrl: thumbs[i],
      artifactUrl: artifacts[i],
    })
  }
  return refs
}
