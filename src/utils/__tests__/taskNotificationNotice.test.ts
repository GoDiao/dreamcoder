import { afterEach, describe, expect, test } from 'bun:test'
import {
  TASK_NOTIFICATION_NOTICE,
  TASK_NOTIFICATION_TAG,
} from '../../constants/xml.js'
import {
  clearCommandQueue,
  dequeue,
  enqueuePendingNotification,
} from '../messageQueueManager.js'

afterEach(() => {
  clearCommandQueue()
})

function notification(body: string): string {
  return `<${TASK_NOTIFICATION_TAG}>\n${body}\n</${TASK_NOTIFICATION_TAG}>`
}

describe('a background task notification', () => {
  test('says it is automatic and not user input', () => {
    enqueuePendingNotification({
      value: notification('<task-id>bg-1</task-id>\n<status>completed</status>'),
      mode: 'task-notification',
    })

    const value = dequeue()?.value

    expect(typeof value).toBe('string')
    expect(value as string).toContain(TASK_NOTIFICATION_NOTICE)
    expect((value as string).startsWith(`<${TASK_NOTIFICATION_TAG}>`)).toBe(true)
    expect(value as string).toContain('<task-id>bg-1</task-id>')
  })

  test('leaves a plain-text notification untouched', () => {
    enqueuePendingNotification({
      value: 'Request cancelled',
      mode: 'task-notification',
    })

    expect(dequeue()?.value).toBe('Request cancelled')
  })

  test('is not annotated twice', () => {
    const value = notification(
      `<notice>${TASK_NOTIFICATION_NOTICE}</notice>\n<task-id>bg-1</task-id>`,
    )
    enqueuePendingNotification({ value, mode: 'task-notification' })

    expect(dequeue()?.value).toBe(value)
  })
})
