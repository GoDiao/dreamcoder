import { describe, expect, test } from 'bun:test'

import { extractAtMentionedFiles, parseAtMentionedFileLines } from '../../utils/attachments.js'
import { formatAttachmentMention } from './attachmentMentions.js'

describe('formatAttachmentMention', () => {
  test('the mention the server writes is read back with its range', () => {
    const mention = formatAttachmentMention({ path: '/repo/src/App.tsx', lineStart: 10, lineEnd: 12 })
    const extracted = extractAtMentionedFiles(`look at ${mention} please`)

    expect(extracted).toEqual(['/repo/src/App.tsx#L10-12'])
    expect(parseAtMentionedFileLines(extracted[0]!)).toEqual({
      filename: '/repo/src/App.tsx',
      lineStart: 10,
      lineEnd: 12,
    })
  })

  test('leaves a file attachment without a range as it was', () => {
    expect(formatAttachmentMention({ path: '/repo/src/App.tsx' })).toBe('@"/repo/src/App.tsx"')
  })

  test('keeps a single selected line', () => {
    expect(formatAttachmentMention({ path: '/repo/src/App.tsx', lineStart: 4, lineEnd: 4 })).toBe(
      '@"/repo/src/App.tsx#L4"',
    )
  })

  test('keeps the range of a selection', () => {
    expect(formatAttachmentMention({ path: '/repo/src/App.tsx', lineStart: 10, lineEnd: 12 })).toBe(
      '@"/repo/src/App.tsx#L10-12"',
    )
  })

  test('keeps the range of a path that holds spaces', () => {
    expect(formatAttachmentMention({ path: '/repo/my notes.md', lineStart: 2, lineEnd: 6 })).toBe(
      '@"/repo/my notes.md#L2-6"',
    )
  })
})
