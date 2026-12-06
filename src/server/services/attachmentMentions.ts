import type { AttachmentRef } from '../ws/protocol.js'

export type AttachmentLocation = Pick<AttachmentRef, 'lineStart' | 'lineEnd'> & {
  path: string
}

export function formatAttachmentMention(attachment: AttachmentLocation): string {
  const { path, lineStart, lineEnd } = attachment
  if (!lineStart) return `@"${path}"`
  const range = lineEnd && lineEnd !== lineStart ? `#L${lineStart}-${lineEnd}` : `#L${lineStart}`
  return `@"${path}${range}"`
}
