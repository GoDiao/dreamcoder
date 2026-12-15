import { afterEach, describe, expect, test } from 'bun:test'
import {
  TASK_NOTIFICATION_NOTICE,
  TASK_NOTIFICATION_TAG,
} from '../constants/xml.js'
import {
  clearCommandQueue,
  dequeue,
  dequeueAllMatching,
  enqueue,
  enqueuePendingNotification,
  getCommandsByMaxPriority,
} from './messageQueueManager.js'

const LATER = '00000000-0000-4000-8000-000000000001'
const NEXT = '00000000-0000-4000-8000-000000000002'

afterEach(() => {
  clearCommandQueue()
})

function queuePrompts() {
  enqueue({ mode: 'prompt', value: 'typed during the turn', uuid: LATER, priority: 'later' })
  enqueue({ mode: 'prompt', value: 'from another session', uuid: NEXT })
}

describe('a user message queued with later priority', () => {
  test('is left out of the mid-turn drain that ends at next priority', () => {
    queuePrompts()

    expect(getCommandsByMaxPriority('next').map(command => command.uuid)).toEqual([NEXT])
  })

  test('is part of the drain after a Sleep call', () => {
    queuePrompts()

    expect(getCommandsByMaxPriority('later').map(command => command.uuid)).toEqual([LATER, NEXT])
  })

  test('is processed once the turn has ended and nothing more urgent is waiting', () => {
    queuePrompts()
    dequeueAllMatching(command => command.uuid === NEXT)

    expect(dequeue()?.uuid).toBe(LATER)
  })

  test('can be withdrawn by uuid before it starts', () => {
    queuePrompts()

    expect(dequeueAllMatching(command => command.uuid === LATER)).toHaveLength(1)
    expect(dequeueAllMatching(command => command.uuid === LATER)).toHaveLength(0)
  })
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

  test('still annotates a notification whose output quotes the notice', () => {
    enqueuePendingNotification({
      value: notification(
        `<task-id>bg-1</task-id>\n<result>The task printed <notice>${TASK_NOTIFICATION_NOTICE}</notice></result>`,
      ),
      mode: 'task-notification',
    })

    const value = dequeue()?.value as string

    expect(
      value.startsWith(
        `<${TASK_NOTIFICATION_TAG}>\n<notice>${TASK_NOTIFICATION_NOTICE}</notice>`,
      ),
    ).toBe(true)
    expect(value).toContain('<result>The task printed')
  })
})
