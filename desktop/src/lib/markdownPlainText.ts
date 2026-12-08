import { marked, type Token, type Tokens } from 'marked'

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
    case 'del':
    case 'link': {
      const container = token as Tokens.Strong | Tokens.Em | Tokens.Del | Tokens.Link
      return renderInlineTokens(container.tokens, container.text)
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
      return (token as Tokens.HTML).text.replace(/<[^>]+>/g, '')
    default:
      return 'text' in token && typeof token.text === 'string' ? token.text : ''
  }
}

function renderListItem(item: Tokens.ListItem): string {
  const parts: string[] = []
  for (const token of item.tokens) {
    if (token.type === 'text') {
      const textToken = token as Tokens.Text
      const rendered = textToken.tokens ? renderInlineTokens(textToken.tokens, textToken.text) : textToken.text
      if (rendered) parts.push(rendered)
    } else {
      const rendered = renderBlockToken(token)
      if (rendered) parts.push(rendered)
    }
  }
  return parts.join('\n')
}

function renderBlockToken(token: Token): string {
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
      return renderBlockTokens(blockquote.tokens)
    }
    case 'list': {
      const list = token as Tokens.List
      return list.items.map((item) => renderListItem(item)).filter(Boolean).join('\n')
    }
    case 'table': {
      const table = token as Tokens.Table
      const header = table.header.map((cell) => renderInlineTokens(cell.tokens, cell.text)).join('\t')
      const rows = table.rows.map((row) =>
        row.map((cell) => renderInlineTokens(cell.tokens, cell.text)).join('\t'),
      )
      return [header, ...rows].filter(Boolean).join('\n')
    }
    case 'html':
      return (token as Tokens.HTML).text.replace(/<[^>]+>/g, '').trim()
    case 'space':
    case 'hr':
    case 'def':
      return ''
    default:
      return renderInlineToken(token)
  }
}

function renderBlockTokens(tokens: Token[]): string {
  return tokens
    .map((token) => renderBlockToken(token))
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n')
}

export function markdownToPlainText(markdown: string): string {
  if (!markdown.trim()) return ''
  return renderBlockTokens(marked.lexer(markdown)).replace(/\n{3,}/g, '\n\n').trim()
}
