import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRef } from 'react'
import { MessageList } from './MessageList'
import { MessageContextMenu } from './MessageContextMenu'
import { useChatStore, type PerSessionState } from '../../stores/chatStore'
import { useWorkspaceChatContextStore } from '../../stores/workspaceChatContextStore'

const runtimeMocks = vi.hoisted(() => ({
  isDesktop: true,
}))

vi.mock('../../lib/desktopRuntime', () => ({
  isDesktopRuntime: () => runtimeMocks.isDesktop,
}))

vi.mock('./CodeViewer', () => ({
  CodeViewer: ({ code }: { code: string }) => <pre data-testid="mock-code-viewer">{code}</pre>,
}))

const SESSION_ID = 'session-context-menu'

function makeSessionState(overrides: Partial<PerSessionState> = {}): PerSessionState {
  return {
    messages: [],
    streamingText: '',
    chatState: 'idle',
    connectionState: 'connected',
    activeThinkingId: null,
    activeToolIds: [],
    pendingPermissions: [],
    queuedMessages: [],
    agentTaskNotifications: {},
    turnStartedAt: null,
    contextUsage: null,
    ...overrides,
  } as PerSessionState
}

function selectTextRange(
  element: Element,
  substring: string,
  rect: DOMRect = new DOMRect(100, 80, 140, 20),
) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let textNode: Text | null = null
  let start = -1
  let node = walker.nextNode()
  while (node) {
    const value = node.textContent ?? ''
    const index = value.indexOf(substring)
    if (index !== -1) {
      textNode = node as Text
      start = index
      break
    }
    node = walker.nextNode()
  }
  if (!textNode || start === -1) throw new Error(`Could not find "${substring}"`)

  const range = document.createRange()
  range.setStart(textNode, start)
  range.setEnd(textNode, start + substring.length)
  Object.assign(range, {
    getClientRects: () => [rect],
    getBoundingClientRect: () => rect,
  })
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
  return range
}

describe('chat message context menu', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>()

  beforeEach(() => {
    runtimeMocks.isDesktop = true
    writeText.mockReset().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    useWorkspaceChatContextStore.setState({ referencesBySession: {}, startsBySession: {} })
    useChatStore.setState({
      sessions: {
        [SESSION_ID]: makeSessionState({
          messages: [
            {
              id: 'user-1',
              type: 'user_text',
              content: 'Please check the build script.',
              timestamp: 1,
            },
            {
              id: 'assistant-1',
              type: 'assistant_text',
              content: '## Summary\n\nCheck **build.ts** and run `bun test`.',
              timestamp: 2,
            },
          ],
        }),
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.getSelection()?.removeAllRanges()
  })

  it('shows selection items, separator, and message items when right-clicking selected text while keeping the selection', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const userMessage = screen.getByText('Please check the build script.')
    selectTextRange(userMessage, 'build script', new DOMRect(120, 60, 100, 20))

    fireEvent.contextMenu(userMessage, { clientX: 150, clientY: 70 })

    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy',
      'Add selection to chat',
      'Copy message',
      'Copy message as Markdown',
      'Add message to chat',
    ])
    expect(screen.getByRole('separator')).toBeInTheDocument()
    expect(window.getSelection()?.toString()).toBe('build script')
  })

  it('shows only message items when right-clicking with no selection or outside the selection', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const userMessage = screen.getByText('Please check the build script.')

    fireEvent.contextMenu(userMessage, { clientX: 150, clientY: 70 })
    let items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy message',
      'Copy message as Markdown',
      'Add message to chat',
    ])
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()

    fireEvent.keyDown(items[0]!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())

    selectTextRange(userMessage, 'build script', new DOMRect(120, 60, 100, 20))
    fireEvent.contextMenu(userMessage, { clientX: 300, clientY: 200 })
    items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy message',
      'Copy message as Markdown',
      'Add message to chat',
    ])
  })

  it('does not include selection items from another message', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const userMessage = screen.getByText('Please check the build script.')
    const assistantHeading = screen.getByText('Summary')
    selectTextRange(userMessage, 'build script', new DOMRect(120, 60, 100, 20))

    fireEvent.contextMenu(assistantHeading, { clientX: 150, clientY: 70 })
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy message',
      'Copy message as Markdown',
      'Add message to chat',
    ])
  })

  it('opens no menu when right-clicking blank transcript space outside messages', () => {
    const { container } = render(<MessageList sessionId={SESSION_ID} />)
    const outer = container.firstElementChild as HTMLElement
    fireEvent.contextMenu(outer, { clientX: 10, clientY: 10 })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('copies selection, plain text, and markdown, and adds selection or whole message to chat', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const assistantText = screen.getByText('build.ts')
    selectTextRange(assistantText, 'build.ts', new DOMRect(100, 120, 80, 20))

    fireEvent.contextMenu(assistantText, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('build.ts'))

    fireEvent.contextMenu(assistantText, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy message' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Summary\n\nCheck build.ts and run bun test.'))

    fireEvent.contextMenu(assistantText, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy message as Markdown' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('## Summary\n\nCheck **build.ts** and run `bun test`.'))

    fireEvent.contextMenu(assistantText, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add selection to chat' }))
    expect(useWorkspaceChatContextStore.getState().referencesBySession[SESSION_ID]).toMatchObject([
      {
        kind: 'chat-selection',
        path: 'chat://assistant/assistant-1',
        name: 'Assistant message',
        sourceRole: 'assistant',
        messageId: 'assistant-1',
        quote: 'build.ts',
      },
    ])

    fireEvent.contextMenu(assistantText, { clientX: 300, clientY: 300 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add message to chat' }))
    expect(useWorkspaceChatContextStore.getState().referencesBySession[SESSION_ID]?.at(-1)).toMatchObject({
      kind: 'chat-selection',
      path: 'chat://assistant/assistant-1',
      name: 'Assistant message',
      sourceRole: 'assistant',
      messageId: 'assistant-1',
      quote: '## Summary\n\nCheck **build.ts** and run `bun test`.',
    })
  })

  it('opens the menu from the keyboard with ContextMenu and Shift+F10 and restores focus on Escape', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const userMessage = screen.getByText('Please check the build script.')
    const messageRoot = userMessage.closest('[tabindex="0"]') as HTMLElement
    expect(messageRoot).toBeTruthy()

    act(() => messageRoot.focus())
    fireEvent.keyDown(messageRoot, { key: 'ContextMenu' })
    const copyMessage = await screen.findByRole('menuitem', { name: 'Copy message' })
    await waitFor(() => expect(copyMessage).toHaveFocus())
    fireEvent.keyDown(copyMessage, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    await waitFor(() => expect(messageRoot).toHaveFocus())

    fireEvent.keyDown(messageRoot, { key: 'F10', shiftKey: true })
    const copyMarkdown = await screen.findByRole('menuitem', { name: 'Copy message as Markdown' })
    expect(copyMarkdown).toBeInTheDocument()
  })

  it('supports selections inside a Pierre diffs shadow root', async () => {
    const onAddSelectionToChat = vi.fn()
    const onAddMessageToChat = vi.fn()

    function ShadowHarness() {
      const rootRef = useRef<HTMLDivElement>(null)
      return (
        <MessageContextMenu
          rootRef={rootRef}
          getPlainText={() => 'plain'}
          markdown="markdown"
          onAddSelectionToChat={onAddSelectionToChat}
          onAddMessageToChat={onAddMessageToChat}
        >
          <div ref={rootRef} data-testid="shadow-host-wrapper" />
        </MessageContextMenu>
      )
    }

    render(<ShadowHarness />)
    const wrapper = screen.getByTestId('shadow-host-wrapper')
    const host = document.createElement('diffs-container')
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    const line = document.createElement('span')
    line.textContent = 'const patched = true'
    shadow.append(line)
    wrapper.append(host)

    const textNode = line.firstChild!
    const rect = new DOMRect(40, 40, 120, 20)
    const createRangeOriginal = document.createRange.bind(document)
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = createRangeOriginal()
      Object.assign(range, {
        getClientRects: () => [rect],
        getBoundingClientRect: () => rect,
      })
      return range
    })
    vi.spyOn(window, 'getSelection').mockReturnValue({
      isCollapsed: false,
      rangeCount: 0,
      getComposedRanges: () => [{
        startContainer: textNode,
        startOffset: 6,
        endContainer: textNode,
        endOffset: 13,
        collapsed: false,
      }],
    } as unknown as Selection)

    fireEvent.contextMenu(wrapper, { clientX: 80, clientY: 50 })
    const addSelection = await screen.findByRole('menuitem', { name: 'Add selection to chat' })
    fireEvent.click(addSelection)
    expect(onAddSelectionToChat).toHaveBeenCalledExactlyOnceWith('patched')
  })

  it('disables the custom context menu on H5 touch devices', () => {
    runtimeMocks.isDesktop = false
    const originalMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))

    try {
      render(<MessageList sessionId={SESSION_ID} />)
      const userMessage = screen.getByText('Please check the build script.')
      fireEvent.contextMenu(userMessage, { clientX: 120, clientY: 60 })
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})
