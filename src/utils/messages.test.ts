import { afterEach, describe, expect, it } from 'bun:test'

import { normalizeAttachmentForAPI } from './messages.js'

const rendered = (attachment: unknown) =>
  JSON.stringify(normalizeAttachmentForAPI(attachment as never))

describe('reminders the model used to be told to keep quiet about', () => {
  const saved = process.env.CLAUDE_CODE_ENABLE_TASKS

  afterEach(() => {
    if (saved === undefined) delete process.env.CLAUDE_CODE_ENABLE_TASKS
    else process.env.CLAUDE_CODE_ENABLE_TASKS = saved
  })

  it('renders the todo reminder without asking the model to hide it', () => {
    const text = rendered({
      type: 'todo_reminder',
      content: [{ status: 'pending', content: 'write the test' }],
    })

    expect(text).toContain("The TodoWrite tool hasn't been used recently")
    expect(text).toContain('write the test')
    expect(text).not.toContain('NEVER mention this reminder')
  })

  it('renders the task reminder without asking the model to hide it', () => {
    process.env.CLAUDE_CODE_ENABLE_TASKS = '1'

    const text = rendered({
      type: 'task_reminder',
      content: [{ id: '1', status: 'pending', subject: 'write the test' }],
    })

    expect(text).toContain("The task tools haven't been used recently")
    expect(text).not.toContain('NEVER mention this reminder')
  })

  it('renders the date change without asking the model to hide it', () => {
    const text = rendered({ type: 'date_change', newDate: '2026-12-04' })

    expect(text).toContain('2026-12-04')
    expect(text).not.toContain('DO NOT mention this to the user')
  })
})
