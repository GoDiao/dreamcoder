import { describe, expect, it } from 'vitest'
import { markdownToPlainText } from './markdownPlainText'

describe('markdownToPlainText', () => {
  it('strips markdown formatting while preserving readable plain text', () => {
    const source = [
      '# Title **bold**',
      '',
      'Use `const a = 1` and [docs](https://example.com) with *italic* text.',
      '',
      '- first item',
      '- second item',
      '',
      '```ts',
      'export const x = 42',
      '```',
    ].join('\n')

    expect(markdownToPlainText(source)).toBe(
      [
        'Title bold',
        '',
        'Use const a = 1 and docs with italic text.',
        '',
        'first item',
        'second item',
        '',
        'export const x = 42',
      ].join('\n'),
    )
  })

  it('handles blockquotes, tables, and empty input', () => {
    expect(markdownToPlainText('   ')).toBe('')
    expect(markdownToPlainText('> Quoted **line**')).toBe('Quoted line')
    expect(markdownToPlainText('| A | B |\n| - | - |\n| 1 | 2 |')).toBe('A\tB\n1\t2')
  })
})
