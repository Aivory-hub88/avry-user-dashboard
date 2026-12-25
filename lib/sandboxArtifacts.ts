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

/**
 * Replace the internal name of a file an agent made ("uploads/<sha256>.pdf", with or
 * without its server path) by a plain one. Web addresses are left alone.
 */
export function plainFileNames(text: string): string {
  return text.replace(/[^\s"'`()[\]<>*]+/g, (word) => {
    const m = /(?:^|[/:])[0-9a-f]{64}\.([a-z0-9]{1,5})([.,;:!?]*)$/i.exec(word)
    if (!m || word.includes('://')) return word
    const labelEnd = word.lastIndexOf(':', m.index) + 1
    const before = word.slice(labelEnd, m.index + 1)
    if (before.includes('/') && !/(?:^|\/)uploads\/$/i.test(before)) return word
    const ext = m[1].toLowerCase()
    return `${word.slice(0, labelEnd)}${/^(png|jpe?g|webp|gif)$/.test(ext) ? 'image' : 'document'}.${ext}${m[2]}`
  })
}

/** Message text without the links that the file card replaces, and with plain file names. */
export function withoutSandboxRefs(content: string): string {
  return plainFileNames(content.replace(THUMB_RE, '').replace(ARTIFACT_RE, '')).trim()
}
