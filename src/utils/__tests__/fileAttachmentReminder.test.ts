import { describe, expect, test } from 'bun:test'
import type { FileAttachment } from '../attachments.js'
import type { Message } from '../../types/message.js'
import { normalizeAttachmentForAPI } from '../messages.js'

function textOf(messages: Message[]): string[] {
  return messages.flatMap(message => {
    if (message.type !== 'user') return []
    const content = message.message.content
    return [
      typeof content === 'string'
        ? content
        : content.map(block => ('text' in block ? block.text : '')).join(''),
    ]
  })
}

function reminderCount(text: string): number {
  return text.split('<system-reminder>').length - 1
}

function fileAttachment(content: FileAttachment['content']): FileAttachment {
  return {
    type: 'file',
    filename: '/repo/empty.ts',
    content,
    displayPath: 'empty.ts',
  }
}

function readResultOf(attachment: FileAttachment): string {
  return (
    textOf(normalizeAttachmentForAPI(attachment)).find(block =>
      block.includes('Result of calling the Read tool:'),
    ) ?? ''
  )
}

describe('an @-mentioned file whose read returns no content', () => {
  test('wraps the empty-file warning in a single reminder', () => {
    const result = readResultOf(
      fileAttachment({
        type: 'text',
        file: {
          filePath: '/repo/empty.ts',
          content: '',
          numLines: 0,
          startLine: 1,
          totalLines: 0,
        },
      }),
    )

    expect(result).toContain('Warning: the file exists but the contents are empty.')
    expect(reminderCount(result)).toBe(1)
  })

  test('wraps the offset warning in a single reminder', () => {
    const result = readResultOf(
      fileAttachment({
        type: 'text',
        file: {
          filePath: '/repo/short.ts',
          content: '',
          numLines: 0,
          startLine: 500,
          totalLines: 10,
        },
      }),
    )

    expect(result).toContain('shorter than the provided offset (500)')
    expect(reminderCount(result)).toBe(1)
  })
})
