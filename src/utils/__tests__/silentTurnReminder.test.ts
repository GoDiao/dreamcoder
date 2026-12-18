import { describe, expect, test } from 'bun:test'
import type { ToolUseContext } from '../../Tool.js'
import type { Message } from '../../types/message.js'
import {
  SILENT_TURN_REMINDER_TEXT,
  createAttachmentMessage,
  getAttachments,
  getSilentTurnReminderAttachments,
} from '../attachments.js'
import {
  createAssistantMessage,
  createUserMessage,
  normalizeAttachmentForAPI,
  normalizeMessages,
} from '../messages.js'

const mainContext = {
  options: {
    mainLoopModel: 'test-model',
    agentDefinitions: { activeAgents: [] },
  },
} as unknown as ToolUseContext

const subagentContext = {
  ...mainContext,
  agentId: 'agent-1',
} as unknown as ToolUseContext

function assistantTurn(content: unknown): Message[] {
  return normalizeMessages([
    createAssistantMessage({ content: content as never }),
  ])
}

function toolOnly(index: number, toolName = 'Bash'): Message[] {
  return [
    ...assistantTurn([
      {
        type: 'tool_use',
        id: `tool-${index}`,
        name: toolName,
        input: { command: 'pwd' },
      },
    ]),
    createUserMessage({
      content: [
        {
          type: 'tool_result',
          tool_use_id: `tool-${index}`,
          content: 'ok',
        },
      ],
      toolUseResult: 'ok',
    }),
  ]
}

function textTurn(text: string): Message[] {
  return normalizeMessages([createAssistantMessage({ content: text })])
}

function humanTurn(text: string): Message[] {
  return [createUserMessage({ content: text })]
}

function runTurn(messages: Message[], turn: Message[]): number {
  messages.push(...turn)
  const attachments = getSilentTurnReminderAttachments(messages)
  for (const attachment of attachments) {
    messages.push(createAttachmentMessage(attachment))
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

function pushSilent(messages: Message[], from: number, count: number): number {
  let sent = 0
  for (let index = from; index < from + count; index++) {
    sent += runTurn(messages, toolOnly(index))
  }
  return sent
}

describe('silent turn reminder', () => {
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

    expect(pushSilent(messages, 0, 4)).toBe(0)
    expect(pushSilent(messages, 4, 1)).toBe(1)
    expect(pushSilent(messages, 5, 5)).toBe(0)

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

    expect(pushSilent(messages, 0, 5)).toBe(1)
    expect(pushSilent(messages, 5, 2)).toBe(0)

    expect(runTurn(messages, textTurn('Found the bug in the parser.'))).toBe(0)

    expect(pushSilent(messages, 100, 4)).toBe(0)
    expect(pushSilent(messages, 104, 1)).toBe(1)
    expect(countReminders(messages)).toBe(2)
  })

  test('counts a response with text next to a tool call as visible', () => {
    const messages: Message[] = []
    pushSilent(messages, 0, 4)

    messages.push(
      ...assistantTurn([
        { type: 'text', text: 'Checking the failing test.' },
        {
          type: 'tool_use',
          id: 'tool-visible',
          name: 'Bash',
          input: { command: 'bun test' },
        },
      ]),
    )

    expect(getSilentTurnReminderAttachments(messages)).toHaveLength(0)
    expect(pushSilent(messages, 200, 4)).toBe(0)
  })

  test('treats a thinking-only response as silent', () => {
    const messages: Message[] = []
    pushSilent(messages, 0, 4)

    messages.push(
      ...assistantTurn([
        { type: 'thinking', thinking: 'hmm', signature: 'x' },
      ]),
    )

    expect(getSilentTurnReminderAttachments(messages)).toHaveLength(1)
  })

  test('a new user message ends the silent stretch', () => {
    const messages: Message[] = []
    expect(pushSilent(messages, 0, 4)).toBe(0)

    messages.push(...humanTurn('use rg, not grep'))

    expect(pushSilent(messages, 10, 1)).toBe(0)
    expect(pushSilent(messages, 11, 3)).toBe(0)
    expect(pushSilent(messages, 14, 1)).toBe(1)
  })

  test('an AskUserQuestion counts as having talked to the user', () => {
    const messages: Message[] = []
    pushSilent(messages, 0, 4)

    expect(runTurn(messages, toolOnly(50, 'AskUserQuestion'))).toBe(0)
    expect(pushSilent(messages, 51, 2)).toBe(0)
    expect(pushSilent(messages, 53, 3)).toBe(1)
  })

  test('an ExitPlanMode counts as having talked to the user', () => {
    const messages: Message[] = []
    pushSilent(messages, 0, 4)

    expect(runTurn(messages, toolOnly(60, 'ExitPlanMode'))).toBe(0)
    expect(pushSilent(messages, 61, 2)).toBe(0)
    expect(pushSilent(messages, 63, 3)).toBe(1)
  })

  test('getAttachments sends the reminder on the main thread only', async () => {
    const messages: Message[] = []
    pushSilent(messages, 0, 4)
    messages.push(...toolOnly(4))

    const main = await getAttachments(null, mainContext, null, [], messages)
    expect(
      main.filter(attachment => attachment.type === 'silent_turn_reminder'),
    ).toHaveLength(1)

    const subagent = await getAttachments(
      null,
      subagentContext,
      null,
      [],
      messages,
    )
    expect(
      subagent.filter(attachment => attachment.type === 'silent_turn_reminder'),
    ).toHaveLength(0)
  })

  test('getAttachments does not attach the reminder to a user prompt', async () => {
    const messages: Message[] = []
    for (let index = 0; index < 5; index++) {
      messages.push(...toolOnly(index))
    }

    const withInput = await getAttachments(
      'next please',
      mainContext,
      null,
      [],
      messages,
    )
    expect(
      withInput.filter(attachment => attachment.type === 'silent_turn_reminder'),
    ).toHaveLength(0)

    const midTurn = await getAttachments(null, mainContext, null, [], messages)
    expect(
      midTurn.filter(attachment => attachment.type === 'silent_turn_reminder'),
    ).toHaveLength(1)
  })
})
