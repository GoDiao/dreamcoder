import { describe, expect, test } from 'bun:test'
import {
  MAX_ENTRYPOINT_BYTES,
  MAX_ENTRYPOINT_LINES,
  buildMemoryLines,
  truncateEntrypointContent,
} from '../../memdir/memdir.js'

const WARNING_MARKER = '\n\n> WARNING:'

function loadedContent(content: string): string {
  return content.split(WARNING_MARKER)[0] ?? ''
}

describe('MEMORY.md entrypoint limits', () => {
  test('truncates an index that fits in characters but not in bytes', () => {
    const line = `- [${'中'.repeat(40)}](topic.md) — ${'文'.repeat(60)}`
    const raw = Array.from({ length: 100 }, () => line).join('\n')

    expect(raw.length).toBeLessThan(MAX_ENTRYPOINT_BYTES)
    expect(Buffer.byteLength(raw, 'utf8')).toBeGreaterThan(MAX_ENTRYPOINT_BYTES)

    const result = truncateEntrypointContent(raw)

    expect(result.wasLineTruncated).toBe(false)
    expect(result.wasByteTruncated).toBe(true)
    expect(result.byteCount).toBe(Buffer.byteLength(raw, 'utf8'))
    expect(result.content).toContain('WARNING')
    expect(result.content).not.toContain('\uFFFD')
    expect(Buffer.byteLength(loadedContent(result.content), 'utf8')).toBeLessThanOrEqual(
      MAX_ENTRYPOINT_BYTES,
    )
  })

  test('keeps an index exactly at the byte limit', () => {
    const raw = `${'中'.repeat(8333)}a`

    expect(Buffer.byteLength(raw, 'utf8')).toBe(MAX_ENTRYPOINT_BYTES)

    const result = truncateEntrypointContent(raw)

    expect(result.wasByteTruncated).toBe(false)
    expect(result.content).toBe(raw)
  })

  test('never cuts a multi-byte character in half', () => {
    const raw = '中'.repeat(10_000)

    const result = truncateEntrypointContent(raw)

    expect(result.wasByteTruncated).toBe(true)
    expect(result.content).not.toContain('\uFFFD')
    expect(loadedContent(result.content)).toBe('中'.repeat(8333))
  })

  test('tells the model both the line and the byte limit', () => {
    const text = buildMemoryLines('auto memory', '/tmp/memory').join('\n')

    expect(text).toContain(`${MAX_ENTRYPOINT_LINES} lines`)
    expect(text).toContain(
      `${MAX_ENTRYPOINT_BYTES.toLocaleString('en-US')} bytes`,
    )
  })
})
