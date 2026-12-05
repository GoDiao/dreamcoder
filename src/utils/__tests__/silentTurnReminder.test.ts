import { describe, expect, test } from 'bun:test'
import type { Message } from '../../types/message.js'
import {
  SILENT_TURN_REMINDER_CONFIG,
  SILENT_TURN_REMINDER_TEXT,
  getSilentTurnReminderAttachments,
  getSilentTurnReminderState,
} from '../attachments.js'
import {
  createAssistantMessage,
  normalizeAttachmentForAPI,
  normalizeMessages,
} from '../messages.js'

function silentResponse(index: number): Message[] {
  const message = createAssistantMessage({
    content: [
      {
        type: 'tool_use',
        id: `tool-${index}`,
        name: 'Bash',
        input: { command: 'pwd' },
      },
    ] as never,
  })
  return normalizeMessages([message])
}

function textResponse(text: string): Message[] {
  const message = createAssistantMessage({ content: text })
  return normalizeMessages([message])
}

/**
 * Appends one turn's assistant messages, then whatever reminder the per-turn
 * attachment pass would produce for the conversation so far — the same order
 * the query loop uses.
 */
function runTurn(messages: Message[], turn: Message[]): number {
  messages.push(...turn)
  const attachments = getSilentTurnReminderAttachments(messages)
  for (const attachment of attachments) {
    messages.push({
      type: 'attachment',
      attachment,
    } as unknown as Message)
  }
  return attachments.length
}

function countReminders(messages: Message[]): number {
  return messages.filter(
    message =>
      message.type === 'attachment' &&
      message.attachment.type === 'silent_turn_reminder',
  ).length
}

describe('silent turn reminder', () => {
  test('uses five silent responses as the threshold', () => {
    expect(SILENT_TURN_REMINDER_CONFIG.TURNS_WITHOUT_TEXT).toBe(5)
  })

  test('renders as one system reminder carrying the nudge text', () => {
    const rendered = normalizeAttachmentForAPI({
      type: 'silent_turn_reminder',
      content: SILENT_TURN_REMINDER_TEXT,
    })

    const text = rendered
      .map(message =>
        typeof message.message.content === 'string'
          ? message.message.content
          : message.message.content
              .map(block => (block.type === 'text' ? block.text : ''))
              .join(''),
      )
      .join('')

    expect(rendered).toHaveLength(1)
    expect(text).toContain(SILENT_TURN_REMINDER_TEXT)
  })

  test('sends exactly one reminder across a long silent streak', () => {
    const messages: Message[] = []
    let reminders = 0

    // Four tool-only responses are not enough yet.
    for (let index = 0; index < 4; index++) {
      reminders += runTurn(messages, silentResponse(index))
    }
    expect(reminders).toBe(0)

    // The fifth crosses the threshold.
    reminders += runTurn(messages, silentResponse(4))
    expect(reminders).toBe(1)

    // Later silent responses must not repeat it within the same streak.
    for (let index = 5; index < 10; index++) {
      reminders += runTurn(messages, silentResponse(index))
    }
    expect(reminders).toBe(1)
    expect(countReminders(messages)).toBe(1)
    expect(
      messages.some(
        message =>
          message.type === 'attachment' &&
          message.attachment.type === 'silent_turn_reminder' &&
          message.attachment.content === SILENT_TURN_REMINDER_TEXT,
      ),
    ).toBe(true)
  })

  test('a visible text reply resets the streak', () => {
    const messages: Message[] = []
    let reminders = 0

    for (let index = 0; index < 5; index++) {
      reminders += runTurn(messages, silentResponse(index))
    }
    expect(reminders).toBe(1)

    // More silence in the same streak: still one reminder.
    reminders += runTurn(messages, silentResponse(5))
    reminders += runTurn(messages, silentResponse(6))
    expect(reminders).toBe(1)

    // A normal reply ends the streak and re-arms the reminder.
    reminders += runTurn(messages, textResponse('Found the bug in the parser.'))
    expect(reminders).toBe(1)
    expect(getSilentTurnReminderState(messages).silentTurns).toBe(0)

    // A fresh streak of four is still quiet, the fifth nudges again.
    for (let index = 0; index < 4; index++) {
      reminders += runTurn(messages, silentResponse(100 + index))
    }
    expect(reminders).toBe(1)
    reminders += runTurn(messages, silentResponse(104))
    expect(reminders).toBe(2)
  })

  test('counts a response with text next to a tool call as visible', () => {
    const messages: Message[] = []
    for (let index = 0; index < 4; index++) {
      messages.push(...silentResponse(index))
    }
    messages.push(
      ...normalizeMessages([
        createAssistantMessage({
          content: [
            { type: 'text', text: 'Checking the failing test.' },
            {
              type: 'tool_use',
              id: 'tool-visible',
              name: 'Bash',
              input: { command: 'bun test' },
            },
          ] as never,
        }),
      ]),
    )

    expect(getSilentTurnReminderState(messages)).toEqual({
      silentTurns: 0,
      remindedForStreak: false,
    })
  })

  test('treats a thinking-only response as silent', () => {
    const messages: Message[] = []
    for (let index = 0; index < 4; index++) {
      messages.push(...silentResponse(index))
    }
    messages.push(
      ...normalizeMessages([
        createAssistantMessage({
          content: [{ type: 'thinking', thinking: 'hmm', signature: 'x' }] as never,
        }),
      ]),
    )

    expect(getSilentTurnReminderState(messages).silentTurns).toBe(5)
    expect(getSilentTurnReminderAttachments(messages)).toHaveLength(1)
  })
})
