import { describe, expect, test } from 'bun:test'
import { AbortError, ShellError } from '../errors.js'
import { INTERRUPTED_TOOL_RESULT_NOTE, INTERRUPT_MESSAGE_FOR_TOOL_USE } from '../messages.js'
import { formatError } from '../toolErrors.js'

describe('a tool result that was interrupted', () => {
  test('says the tool may have partly run', () => {
    const text = formatError(new ShellError('partial output so far', '', 130, true))

    expect(text).toContain(INTERRUPT_MESSAGE_FOR_TOOL_USE)
    expect(text).toContain(INTERRUPTED_TOOL_RESULT_NOTE)
    expect(text).toContain('partial output so far')
  })

  test('an aborted tool is reported the same way', () => {
    const text = formatError(new AbortError())

    expect(text).toContain(INTERRUPTED_TOOL_RESULT_NOTE)
  })

  test('a shell failure that was not interrupted stays quiet about partial runs', () => {
    const text = formatError(new ShellError('', 'boom', 1, false))

    expect(text).toContain('boom')
    expect(text).not.toContain(INTERRUPTED_TOOL_RESULT_NOTE)
  })

  test('an ordinary error carries no interruption note either', () => {
    expect(formatError(new Error('ENOENT'))).not.toContain(INTERRUPTED_TOOL_RESULT_NOTE)
  })
})
