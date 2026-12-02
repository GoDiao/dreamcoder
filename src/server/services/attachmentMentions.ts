export type AttachmentLocation = {
  path: string
  lineStart?: number
  lineEnd?: number
}

export function formatAttachmentMention(attachment: AttachmentLocation): string {
  const { path, lineStart, lineEnd } = attachment
  if (!lineStart) return `@"${path}"`
  const range = lineEnd && lineEnd !== lineStart ? `#L${lineStart}-${lineEnd}` : `#L${lineStart}`
  return `@"${path}${range}"`
}
