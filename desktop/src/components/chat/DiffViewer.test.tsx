import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'
import { preloadHighlighter } from '@pierre/diffs'
import { DiffViewer } from './DiffViewer'
import './DiffViewerBody'

await preloadHighlighter({ themes: ['github-light', 'github-dark'], langs: ['typescript'] })

describe('DiffViewer', () => {
  it('shows the file header at once and renders the diff body after it loads on first use', async () => {
    const { container } = render(
      <DiffViewer
        filePath="src/greeting.ts"
        oldString={'const greeting = "hello"\nexport default greeting'}
        newString={'const greeting = "hello, world"\nexport default greeting'}
      />,
    )

    expect(screen.getByText('src/greeting.ts')).toBeInTheDocument()
    expect(screen.getByText('+1')).toBeInTheDocument()
    expect(screen.getByText('-1')).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading diff' })).toHaveStyle({ height: '60px' })

    const body = container.querySelector('.max-h-\\[400px\\]') as HTMLElement
    await waitFor(() => expect(body.querySelector('diffs-container')?.shadowRoot?.querySelector('[data-code]')?.textContent).toContain('world'), { timeout: 4000 })
    expect(screen.queryByRole('status', { name: 'Loading diff' })).not.toBeInTheDocument()
  })
})
