import { describe, expect, test } from 'bun:test'
import type { Message } from '../../types/message.js'
import { getTaskReminderTurnCounts } from '../attachments.js'
import {
  createAssistantMessage,
  createUserMessage,
  normalizeMessages,
} from '../messages.js'

function responses(count: number): Message[] {
  return Array.from({ length: count }, (_, index) => {
    const message = createAssistantMessage({
      content: [
        { type: 'text', text: `response ${index}` },
        {
          type: 'tool_use',
          id: `tool-${index}`,
          name: 'Bash',
          input: { command: 'pwd' },
        },
        { type: 'text', text: 'done' },
      ] as never,
    })
    return normalizeMessages([message])
  }).flat()
}

describe('getTaskReminderTurnCounts', () => {
  test('counts complete responses by message id without request ids', () => {
    const messages = responses(10)

    expect(messages.every((message) => message.type === 'assistant')).toBe(true)
    expect(
      messages.every(
        (message) => message.type === 'assistant' && !message.requestId,
      ),
    ).toBe(true)
    expect(
      new Set(
        messages.map((message) =>
          message.type === 'assistant' ? message.message.id : undefined,
        ),
      ).size,
    ).toBe(10)

    expect(getTaskReminderTurnCounts(responses(9))).toEqual({
      turnsSinceLastTaskManagement: 9,
      turnsSinceLastReminder: 9,
    })
    expect(getTaskReminderTurnCounts(messages)).toEqual({
      turnsSinceLastTaskManagement: 10,
      turnsSinceLastReminder: 10,
    })
  })

  test('detects task updates in any content block of a response', () => {
    const message = createAssistantMessage({
      content: [
        { type: 'text', text: 'updating the task' },
        {
          type: 'tool_use',
          id: 'task-update',
          name: 'TaskUpdate',
          input: { taskId: '1', status: 'completed' },
        },
        { type: 'text', text: 'updated' },
      ] as never,
    })

    expect(getTaskReminderTurnCounts(normalizeMessages([message]))).toEqual({
      turnsSinceLastTaskManagement: 0,
      turnsSinceLastReminder: 1,
    })
  })

  test('keeps one response count when tool results separate its blocks', () => {
    const message = createAssistantMessage({
      content: [
        { type: 'text', text: 'checking the workspace' },
        {
          type: 'tool_use',
          id: 'tool-1',
          name: 'Bash',
          input: { command: 'pwd' },
        },
        { type: 'text', text: 'checked' },
      ] as never,
    })
    const [first, toolUse, last] = normalizeMessages([message])
    const toolResult = createUserMessage({
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'tool-1',
          content: '/workspace',
        },
      ],
    })

    expect(
      getTaskReminderTurnCounts([first!, toolResult, toolUse!, last!]),
    ).toEqual({
      turnsSinceLastTaskManagement: 1,
      turnsSinceLastReminder: 1,
    })
  })

  test('does not double-count two task management calls in one response', () => {
    const message = createAssistantMessage({
      content: [
        {
          type: 'tool_use',
          id: 'task-create',
          name: 'TaskCreate',
          input: { title: 'task', description: 'description' },
        },
        {
          type: 'tool_use',
          id: 'task-update',
          name: 'TaskUpdate',
          input: { taskId: '1', status: 'completed' },
        },
      ] as never,
    })

    expect(getTaskReminderTurnCounts(normalizeMessages([message]))).toEqual({
      turnsSinceLastTaskManagement: 0,
      turnsSinceLastReminder: 1,
    })
  })

  test('counts only responses after the previous reminder', () => {
    const reminder = {
      type: 'attachment',
      attachment: {
        type: 'task_reminder',
        content: '',
        itemCount: 0,
      },
    } as unknown as Message

    expect(
      getTaskReminderTurnCounts([...responses(3), reminder, ...responses(2)]),
    ).toEqual({
      turnsSinceLastTaskManagement: 5,
      turnsSinceLastReminder: 2,
    })
  })
})
