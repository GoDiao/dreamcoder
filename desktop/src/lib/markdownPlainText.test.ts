import { describe, expect, it } from 'vitest'
import { markdownToPlainText } from './markdownPlainText'

describe('markdownToPlainText', () => {
  it('strips markdown formatting while preserving lists, links, and readable plain text', () => {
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
        'Use const a = 1 and docs (https://example.com) with italic text.',
        '',
        '- first item',
        '- second item',
        '',
        'export const x = 42',
      ].join('\n'),
    )
  })

  it('preserves ordered list numbering, custom start values, and nested list indentation', () => {
    const source = [
      '3. Third step',
      '4. Fourth step',
      '   - Sub bullet A',
      '   - Sub bullet B',
      '     1. Deep step one',
      '     2. Deep step two',
      '5. Fifth step',
    ].join('\n')

    expect(markdownToPlainText(source)).toBe(
      [
        '3. Third step',
        '4. Fourth step',
        '  - Sub bullet A',
        '  - Sub bullet B',
        '    1. Deep step one',
        '    2. Deep step two',
        '5. Fifth step',
      ].join('\n'),
    )
  })

  it('formats markdown links as text (url) without duplicating bare urls', () => {
    const source = 'Read [Documentation](https://example.com/docs) or visit <https://example.com/raw>.'
    expect(markdownToPlainText(source)).toBe(
      'Read Documentation (https://example.com/docs) or visit https://example.com/raw.',
    )
  })

  it('handles blockquotes, tables, and empty input', () => {
    expect(markdownToPlainText('   ')).toBe('')
    expect(markdownToPlainText('> Quoted **line**')).toBe('Quoted line')
    expect(markdownToPlainText('| A | B |\n| - | - |\n| 1 | 2 |')).toBe('A\tB\n1\t2')
  })

  it('preserves task-list checked and unchecked state including nested items', () => {
    const source = [
      '- [x] Done task',
      '- [ ] Pending task',
      '  - [x] Nested done',
      '  - [ ] Nested todo',
    ].join('\n')

    expect(markdownToPlainText(source)).toBe(
      [
        '- [x] Done task',
        '- [ ] Pending task',
        '  - [x] Nested done',
        '  - [ ] Nested todo',
      ].join('\n'),
    )
  })

  it('converts inline HTML br tags into line breaks', () => {
    expect(markdownToPlainText('First<br>Second<br/>Third<br />Fourth')).toBe(
      'First\nSecond\nThird\nFourth',
    )
    expect(markdownToPlainText('<div>Alpha<BR />Beta</div>')).toBe('Alpha\nBeta')
  })
})
