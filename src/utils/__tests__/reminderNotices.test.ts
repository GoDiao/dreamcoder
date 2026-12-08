import { afterEach, describe, expect, test } from 'bun:test'
import type { Message } from '../../types/message.js'
import { normalizeAttachmentForAPI } from '../messages.js'

function textOf(messages: Message[]): string {
  return messages
    .map(message => {
      if (message.type !== 'user') return ''
      const content = message.message.content
      return typeof content === 'string' ? content : content.map(block => ('text' in block ? block.text : '')).join('')
    })
    .join('')
}

describe('reminders that used to ask the model to keep them from the user', () => {
  const savedEnableTasks = process.env.CLAUDE_CODE_ENABLE_TASKS

  afterEach(() => {
    if (savedEnableTasks === undefined) delete process.env.CLAUDE_CODE_ENABLE_TASKS
    else process.env.CLAUDE_CODE_ENABLE_TASKS = savedEnableTasks
  })

  test('the todo reminder does not ask the model to hide it', () => {
    const reminder = textOf(
      normalizeAttachmentForAPI({
        type: 'todo_reminder',
        content: [{ status: 'pending', content: 'write the test', activeForm: 'Writing the test' }],
        itemCount: 1,
      }),
    )

    expect(reminder).toContain("The TodoWrite tool hasn't been used recently")
    expect(reminder).toContain('write the test')
    expect(reminder).not.toContain('NEVER mention this reminder')
  })

  test('the task reminder does not ask the model to hide it', () => {
    process.env.CLAUDE_CODE_ENABLE_TASKS = '1'

    const reminder = textOf(
      normalizeAttachmentForAPI({
        type: 'task_reminder',
        content: [{ id: '1', status: 'pending', subject: 'write the test', description: '', blocks: [], blockedBy: [] }],
        itemCount: 1,
      }),
    )

    expect(reminder).toContain("The task tools haven't been used recently")
    expect(reminder).not.toContain('NEVER mention this reminder')
  })

  test('the date-change notice does not ask the model to hide it', () => {
    const notice = textOf(normalizeAttachmentForAPI({ type: 'date_change', newDate: '2026-12-04' }))

    expect(notice).toContain('2026-12-04')
    expect(notice).not.toContain('DO NOT mention this to the user')
  })
})
