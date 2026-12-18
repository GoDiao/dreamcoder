import { marked, type Token, type Tokens } from 'marked'

function stripHtmlTags(html: string): string {
  return html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
}

function renderInlineTokens(tokens: Token[] | undefined, fallback = ''): string {
  if (!tokens || tokens.length === 0) return fallback
  return tokens.map((token) => renderInlineToken(token)).join('')
}

function renderInlineToken(token: Token): string {
  switch (token.type) {
    case 'text': {
      const textToken = token as Tokens.Text
      return textToken.tokens ? renderInlineTokens(textToken.tokens, textToken.text) : textToken.text
    }
    case 'strong':
    case 'em':
    case 'del': {
      const container = token as Tokens.Strong | Tokens.Em | Tokens.Del
      return renderInlineTokens(container.tokens, container.text)
    }
    case 'link': {
      const link = token as Tokens.Link
      const label = renderInlineTokens(link.tokens, link.text).trim()
      const href = link.href.trim()
      if (!href) return label
      if (!label || label === href) return href
      return `${label} (${href})`
    }
    case 'codespan':
      return (token as Tokens.Codespan).text
    case 'image':
      return (token as Tokens.Image).text
    case 'br':
      return '\n'
    case 'escape':
      return (token as Tokens.Escape).text
    case 'html':
      return stripHtmlTags((token as Tokens.HTML).text)
    default:
      return 'text' in token && typeof token.text === 'string' ? token.text : ''
  }
}

function indentLines(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((line) => (line ? `${prefix}${line}` : line))
    .join('\n')
}

function renderListItem(item: Tokens.ListItem, marker: string, depth: number): string {
  const indent = '  '.repeat(depth)
  const contentIndent = '  '.repeat(depth + 1)
  const lines: string[] = []
  let hasLeadLine = false

  for (const token of item.tokens) {
    if (token.type === 'list') {
      const nested = renderList(token as Tokens.List, depth + 1)
      if (nested) lines.push(nested)
      continue
    }
    const rendered = token.type === 'text'
      ? (() => {
          const textToken = token as Tokens.Text
          return textToken.tokens ? renderInlineTokens(textToken.tokens, textToken.text) : textToken.text
        })()
      : renderBlockToken(token, depth + 1)
    const trimmed = rendered.trim()
    if (!trimmed) continue
    if (!hasLeadLine) {
      const [firstLine = '', ...rest] = trimmed.split('\n')
      lines.push(`${indent}${marker}${firstLine}`)
      for (const line of rest) {
        lines.push(line ? `${contentIndent}${line}` : '')
      }
      hasLeadLine = true
    } else {
      lines.push(indentLines(trimmed, contentIndent))
    }
  }

  return lines.join('\n')
}

function renderList(list: Tokens.List, depth = 0): string {
  const start = typeof list.start === 'number' ? list.start : 1
  return list.items
    .map((item, index) => {
      const prefix = list.ordered ? `${start + index}. ` : '- '
      const checkbox = item.task ? (item.checked ? '[x] ' : '[ ] ') : ''
      return renderListItem(item, `${prefix}${checkbox}`, depth)
    })
    .filter(Boolean)
    .join('\n')
}

function renderBlockToken(token: Token, depth = 0): string {
  switch (token.type) {
    case 'heading': {
      const heading = token as Tokens.Heading
      return renderInlineTokens(heading.tokens, heading.text)
    }
    case 'paragraph': {
      const paragraph = token as Tokens.Paragraph
      return renderInlineTokens(paragraph.tokens, paragraph.text)
    }
    case 'code':
      return (token as Tokens.Code).text
    case 'blockquote': {
      const blockquote = token as Tokens.Blockquote
      return renderBlockTokens(blockquote.tokens, depth)
    }
    case 'list':
      return renderList(token as Tokens.List, depth)
    case 'table': {
      const table = token as Tokens.Table
      const header = table.header.map((cell) => renderInlineTokens(cell.tokens, cell.text)).join('\t')
      const rows = table.rows.map((row) =>
        row.map((cell) => renderInlineTokens(cell.tokens, cell.text)).join('\t'),
      )
      return [header, ...rows].filter(Boolean).join('\n')
    }
    case 'html':
      return stripHtmlTags((token as Tokens.HTML).text).trim()
    case 'space':
    case 'hr':
    case 'def':
    case 'checkbox':
      return ''
    default:
      return renderInlineToken(token)
  }
}

function renderBlockTokens(tokens: Token[], depth = 0): string {
  return tokens
    .map((token) => renderBlockToken(token, depth))
    .map((part) => (depth === 0 ? part.trimEnd() : part))
    .filter((part) => part.trim().length > 0)
    .join('\n\n')
}

export function markdownToPlainText(markdown: string): string {
  if (!markdown.trim()) return ''
  return renderBlockTokens(marked.lexer(markdown)).replace(/\n{3,}/g, '\n\n').trim()
}
