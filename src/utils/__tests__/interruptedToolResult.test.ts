import { describe, expect, test } from 'bun:test'
import { AbortError, ShellError } from '../errors.js'
import { formatError } from '../toolErrors.js'

const NOTE =
  'It may have partly run before it was stopped: check the current state before running it again.'

describe('a tool result that was interrupted', () => {
  test('puts the note before the output, so it never points above itself', () => {
    const text = formatError(new ShellError('', 'npm-install-done', 137, true))

    expect(text).toBe(
      `Exit code 137\n[Request interrupted by user for tool use]\n${NOTE}\nnpm-install-done`,
    )
  })

  test('an aborted tool is reported the same way', () => {
    expect(formatError(new AbortError())).toBe(
      `[Request interrupted by user for tool use]\n${NOTE}`,
    )
  })

  test('a stopped wait says the task keeps running, without the partial-run note', () => {
    const text = formatError(
      new AbortError('The wait was interrupted. The task keeps running.'),
    )

    expect(text).toBe('The wait was interrupted. The task keeps running.')
    expect(text).not.toContain(NOTE)
  })

  test('a shell failure that was not interrupted stays quiet about partial runs', () => {
    const text = formatError(new ShellError('', 'boom', 1, false))

    expect(text).toContain('boom')
    expect(text).not.toContain(NOTE)
  })

  test('an ordinary error carries no interruption note either', () => {
    expect(formatError(new Error('ENOENT'))).not.toContain(NOTE)
  })
})
