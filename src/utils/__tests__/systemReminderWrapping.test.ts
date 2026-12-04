import { describe, expect, test } from 'bun:test'
import { wrapInSystemReminder, wrapMessagesInSystemReminder } from '../messages.js'

describe('system-reminder wrapping', () => {
  test('wraps plain content once', () => {
    expect(wrapInSystemReminder('Hello')).toBe('<system-reminder>\nHello\n</system-reminder>')
  })

  test('does not wrap content that is already a single system-reminder', () => {
    const already = '<system-reminder>\nBackground task finished\n</system-reminder>'

    expect(wrapInSystemReminder(already)).toBe(already)
    // Idempotent: a second pass must not add another level either.
    expect(wrapInSystemReminder(wrapInSystemReminder(already))).toBe(already)
  })

  test('still wraps two separate reminders plus text, rather than silently dropping the wrapper', () => {
    const twoBlocks =
      '<system-reminder>\nfirst\n</system-reminder>\nreal text\n<system-reminder>\nsecond\n</system-reminder>'

    const wrapped = wrapInSystemReminder(twoBlocks)

    expect(wrapped).toStartWith('<system-reminder>\n')
    expect(wrapped).toEndWith('\n</system-reminder>')
    expect(wrapped).toContain(twoBlocks)
  })

  test('leaves user messages that are already wrapped untouched', () => {
    const already = '<system-reminder>\nnot from the user\n</system-reminder>'
    const messages = [{ type: 'user', message: { role: 'user', content: already } }] as never

    const wrapped = wrapMessagesInSystemReminder(messages as never) as Array<{
      message: { content: string }
    }>

    expect(wrapped[0]!.message.content).toBe(already)
  })
})
