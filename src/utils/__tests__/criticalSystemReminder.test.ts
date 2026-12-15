import { describe, expect, test } from 'bun:test'
import type { ToolUseContext } from '../../Tool.js'
import type { Message } from '../../types/message.js'
import {
  createAttachmentMessage,
  getCriticalSystemReminderAttachment,
} from '../attachments.js'
import { createAssistantMessage, createUserMessage } from '../messages.js'

const REMINDER =
  'CRITICAL: This is a VERIFICATION-ONLY task. You CANNOT edit, write, or create files IN THE PROJECT DIRECTORY (tmp is allowed for ephemeral test scripts). You MUST end with VERDICT: PASS, VERDICT: FAIL, or VERDICT: PARTIAL.'

const verificationContext = {
  criticalSystemReminder_EXPERIMENTAL: REMINDER,
} as unknown as ToolUseContext

function countReminders(messages: Message[]): number {
  return messages.filter(
    message =>
      message.type === 'attachment' &&
      message.attachment.type === 'critical_system_reminder',
  ).length
}

function toolBatch(messages: Message[], index: number) {
  const withResults: Message[] = [
    ...messages,
    createAssistantMessage({
      content: [
        { type: 'text', text: `batch ${index}` },
        {
          type: 'tool_use',
          id: `tool-${index}`,
          name: 'Bash',
          input: { command: 'bun test' },
        },
      ] as never,
    }),
    createUserMessage({
      content: [
        { type: 'tool_result', tool_use_id: `tool-${index}`, content: 'ok' },
      ],
      toolUseResult: {},
    }),
  ]
  const sent = getCriticalSystemReminderAttachment(
    verificationContext,
    withResults,
  )
  return {
    sent,
    messages: [...withResults, ...sent.map(createAttachmentMessage)],
  }
}

describe('verification CRITICAL reminder', () => {
  test('is sent once across the tool batches of one request', () => {
    let messages: Message[] = [
      createUserMessage({ content: 'verify the release build' }),
    ]
    const perBatch: number[] = []

    for (let index = 0; index < 5; index++) {
      const batch = toolBatch(messages, index)
      perBatch.push(batch.sent.length)
      messages = batch.messages
    }

    expect(perBatch).toEqual([1, 0, 0, 0, 0])
    expect(countReminders(messages)).toBe(1)
  })

  test('is sent again on a new request', () => {
    let messages: Message[] = [
      createUserMessage({ content: 'verify the release build' }),
    ]
    for (let index = 0; index < 3; index++) {
      messages = toolBatch(messages, index).messages
    }

    messages = [
      ...messages,
      createUserMessage({ content: 'now verify the installer' }),
    ]
    const first = toolBatch(messages, 100)
    const second = toolBatch(first.messages, 101)

    expect(first.sent).toHaveLength(1)
    expect(first.sent[0]).toEqual({
      type: 'critical_system_reminder',
      content: REMINDER,
    })
    expect(second.sent).toHaveLength(0)
    expect(countReminders(second.messages)).toBe(2)
  })
})
