import { memo, type ComponentProps } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MessageList } from './MessageList'
import { formatBrowserReferencePrompt } from '../../lib/browserReferences'
import { useChatStore, type PerSessionState } from '../../stores/chatStore'
import { useWorkspaceChatContextStore } from '../../stores/workspaceChatContextStore'

const runtimeMocks = vi.hoisted(() => ({
  isDesktop: true,
}))

const messageRenderCounts = vi.hoisted(() => ({
  user: 0,
  assistant: 0,
}))

vi.mock('../../lib/desktopRuntime', () => ({
  isDesktopRuntime: () => runtimeMocks.isDesktop,
}))

vi.mock('./CodeViewer', () => ({
  CodeViewer: ({ code }: { code: string }) => <pre data-testid="mock-code-viewer">{code}</pre>,
}))

vi.mock('./UserMessage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./UserMessage')>()
  const ActualUserMessage = actual.UserMessage
  return {
    ...actual,
    UserMessage: memo(function TrackedUserMessage(props: ComponentProps<typeof ActualUserMessage>) {
      messageRenderCounts.user += 1
      return <ActualUserMessage {...props} />
    }),
  }
})

vi.mock('./AssistantMessage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./AssistantMessage')>()
  const ActualAssistantMessage = actual.AssistantMessage
  return {
    ...actual,
    AssistantMessage: memo(function TrackedAssistantMessage(props: ComponentProps<typeof ActualAssistantMessage>) {
      messageRenderCounts.assistant += 1
      return <ActualAssistantMessage {...props} />
    }),
  }
})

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
  let originalClipboard: PropertyDescriptor | undefined

  beforeEach(() => {
    runtimeMocks.isDesktop = true
    messageRenderCounts.user = 0
    messageRenderCounts.assistant = 0
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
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
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard)
    } else {
      delete (navigator as { clipboard?: Clipboard }).clipboard
    }
  })

  it('shows selection items, separator, and a single copy action on user messages while keeping the selection', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const userMessage = screen.getByText('Please check the build script.')
    selectTextRange(userMessage, 'build script', new DOMRect(120, 60, 100, 20))

    fireEvent.contextMenu(userMessage, { clientX: 150, clientY: 70 })

    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy',
      'Add selection to chat',
      'Copy message',
      'Add message to chat',
    ])
    expect(screen.getByRole('separator')).toBeInTheDocument()
  })

  it('keeps message text selectable without select-none on the context menu trigger', () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const userTrigger = screen.getByText('Please check the build script.').closest('[data-slot="context-menu-trigger"]')
    const assistantTrigger = screen.getByText('Summary').closest('[data-slot="context-menu-trigger"]')
    expect(userTrigger).toBeTruthy()
    expect(assistantTrigger).toBeTruthy()
    expect(userTrigger).not.toHaveClass('select-none')
    expect(assistantTrigger).not.toHaveClass('select-none')
  })

  it('shows only message items when right-clicking with no selection or outside the selection', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const userMessage = screen.getByText('Please check the build script.')

    fireEvent.contextMenu(userMessage, { clientX: 150, clientY: 70 })
    let items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy message',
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
      'Add message to chat',
    ])
  })

  it('ignores word auto-selection created between macOS right-click mousedown and contextmenu', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const userMessage = screen.getByText('Please check the build script.')

    fireEvent.mouseDown(userMessage, { button: 2, clientX: 150, clientY: 70 })
    selectTextRange(userMessage, 'build', new DOMRect(120, 60, 100, 20))
    fireEvent.contextMenu(userMessage, { clientX: 150, clientY: 70 })

    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy message',
      'Add message to chat',
    ])
  })

  it('preserves selection items when right-clicking an existing selection on macOS', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const userMessage = screen.getByText('Please check the build script.')
    selectTextRange(userMessage, 'build script', new DOMRect(120, 60, 100, 20))

    fireEvent.mouseDown(userMessage, { button: 2, clientX: 150, clientY: 70 })
    fireEvent.contextMenu(userMessage, { clientX: 150, clientY: 70 })

    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy',
      'Add selection to chat',
      'Copy message',
      'Add message to chat',
    ])
  })

  it('does not open when right-clicking the empty space beside a user message bubble', async () => {
    render(<MessageList sessionId={SESSION_ID} />)
    const bubble = screen.getByText('Please check the build script.')
    const shell = bubble.closest('[data-message-shell="user"]') as HTMLElement
    const row = shell.parentElement as HTMLElement

    fireEvent.contextMenu(row, { clientX: 10, clientY: 40 })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.contextMenu(shell, { clientX: 20, clientY: 40 })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.contextMenu(bubble, { clientX: 150, clientY: 40 })
    expect(await screen.findByRole('menuitem', { name: 'Copy message' })).toBeInTheDocument()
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

    selectTextRange(assistantText, 'build.ts', new DOMRect(100, 120, 80, 20))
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

  it('copies the complete logical reply on an assistant reply split by a tool call', async () => {
    useChatStore.setState({
      sessions: {
        [SESSION_ID]: makeSessionState({
          messages: [
            { id: 'user-1', type: 'user_text', content: 'Inspect the repo.', timestamp: 1 },
            { id: 'assistant-1', type: 'assistant_text', content: 'First **part**.', timestamp: 2 },
            { id: 'tool-1', type: 'tool_use', toolUseId: 'tu-1', toolName: 'Read', input: { file_path: 'README.md' }, isPending: false, timestamp: 3 },
            { id: 'result-1', type: 'tool_result', toolUseId: 'tu-1', content: 'ok', isError: false, timestamp: 4 },
            { id: 'assistant-2', type: 'assistant_text', content: 'Second `part`.', timestamp: 5 },
          ],
        }),
      },
    })

    render(<MessageList sessionId={SESSION_ID} />)
    const firstSegment = screen.getByText('part', { selector: 'strong' })
    const secondSegment = screen.getByText('part', { selector: 'code' })

    fireEvent.contextMenu(firstSegment, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy message' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('First part.\n\nSecond part.'))

    fireEvent.contextMenu(firstSegment, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy message as Markdown' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('First **part**.\n\nSecond `part`.'))

    fireEvent.contextMenu(secondSegment, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy message as Markdown' }))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('First **part**.\n\nSecond `part`.'))
  })

  it('strips browser reference blocks from user copy/quote and omits the menu for reference-only user messages', async () => {
    const referenceBlock = formatBrowserReferencePrompt([
      {
        browser: {
          url: 'https://example.com/a',
          title: 'Example page',
          text: 'quoted from browser',
          truncated: false,
        },
      },
    ])

    useChatStore.setState({
      sessions: {
        [SESSION_ID]: makeSessionState({
          messages: [
            {
              id: 'user-with-text',
              type: 'user_text',
              content: `${referenceBlock}\n\nExplain this snippet.`,
              timestamp: 1,
            },
            {
              id: 'user-ref-only',
              type: 'user_text',
              content: referenceBlock,
              timestamp: 2,
            },
          ],
        }),
      },
    })

    render(<MessageList sessionId={SESSION_ID} />)
    const userText = screen.getByText('Explain this snippet.')

    fireEvent.contextMenu(userText, { clientX: 120, clientY: 60 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy message' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Explain this snippet.'))

    fireEvent.contextMenu(userText, { clientX: 120, clientY: 60 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add message to chat' }))
    expect(useWorkspaceChatContextStore.getState().referencesBySession[SESSION_ID]).toMatchObject([
      {
        kind: 'chat-selection',
        messageId: 'user-with-text',
        quote: 'Explain this snippet.',
      },
    ])

    const shells = document.querySelectorAll('[data-message-shell="user"]')
    const refOnlyShell = shells[1] as HTMLElement
    expect(refOnlyShell.querySelector('[tabindex="0"]')).toBeNull()
    fireEvent.contextMenu(refOnlyShell, { clientX: 120, clientY: 60 })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('opens the menu from the keyboard with ContextMenu and Shift+F10, includes selection items, and restores focus on Escape', async () => {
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

    selectTextRange(userMessage, 'build script', new DOMRect(120, 60, 100, 20))
    fireEvent.keyDown(messageRoot, { key: 'ContextMenu' })
    let items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy',
      'Add selection to chat',
      'Copy message',
      'Add message to chat',
    ])
    expect(screen.getByRole('separator')).toBeInTheDocument()
    fireEvent.keyDown(items[0]!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())

    selectTextRange(userMessage, 'build script', new DOMRect(120, 60, 100, 20))
    fireEvent.keyDown(messageRoot, { key: 'F10', shiftKey: true })
    items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Copy',
      'Add selection to chat',
      'Copy message',
      'Add message to chat',
    ])
  })

  it('deduplicates Add message to chat across segments of a split reply while keeping separate replies distinct', async () => {
    useChatStore.setState({
      sessions: {
        [SESSION_ID]: makeSessionState({
          messages: [
            { id: 'user-1', type: 'user_text', content: 'Inspect the repo.', timestamp: 1 },
            { id: 'assistant-1', type: 'assistant_text', content: 'First **part**.', timestamp: 2 },
            { id: 'tool-1', type: 'tool_use', toolUseId: 'tu-1', toolName: 'Read', input: { file_path: 'README.md' }, isPending: false, timestamp: 3 },
            { id: 'result-1', type: 'tool_result', toolUseId: 'tu-1', content: 'ok', isError: false, timestamp: 4 },
            { id: 'assistant-2', type: 'assistant_text', content: 'Second `part`.', timestamp: 5 },
            { id: 'user-2', type: 'user_text', content: 'Anything else?', timestamp: 6 },
            { id: 'assistant-3', type: 'assistant_text', content: 'Separate reply.', timestamp: 7 },
          ],
        }),
      },
    })

    render(<MessageList sessionId={SESSION_ID} />)
    const firstSegment = screen.getByText('part', { selector: 'strong' })
    const secondSegment = screen.getByText('part', { selector: 'code' })
    const separateReply = screen.getByText('Separate reply.')

    fireEvent.contextMenu(firstSegment, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add message to chat' }))

    fireEvent.contextMenu(secondSegment, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add message to chat' }))

    let references = useWorkspaceChatContextStore.getState().referencesBySession[SESSION_ID] ?? []
    expect(references).toHaveLength(1)
    expect(references[0]).toMatchObject({
      kind: 'chat-selection',
      path: 'chat://assistant/assistant-2',
      messageId: 'assistant-2',
      sourceRole: 'assistant',
      quote: 'First **part**.\n\nSecond `part`.',
    })

    fireEvent.contextMenu(separateReply, { clientX: 120, clientY: 130 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add message to chat' }))

    references = useWorkspaceChatContextStore.getState().referencesBySession[SESSION_ID] ?? []
    expect(references).toHaveLength(2)
    expect(references[1]).toMatchObject({
      kind: 'chat-selection',
      path: 'chat://assistant/assistant-3',
      messageId: 'assistant-3',
      sourceRole: 'assistant',
      quote: 'Separate reply.',
    })
  })

  it('does not open the message context menu from portaled ImageGalleryModal or SelectionPopover events', async () => {
    useChatStore.setState({
      sessions: {
        [SESSION_ID]: makeSessionState({
          messages: [
            {
              id: 'assistant-img',
              type: 'assistant_text',
              content: 'Inspect screenshot /tmp/preview.png carefully.',
              timestamp: 1,
            },
          ],
        }),
      },
    })

    render(<MessageList sessionId={SESSION_ID} />)

    const thumbButton = screen.getByRole('button', { name: /preview\.png/i })
    fireEvent.click(thumbButton)
    const dialog = await screen.findByRole('dialog')

    fireEvent.contextMenu(dialog, { clientX: 80, clientY: 80 })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.keyDown(dialog, { key: 'ContextMenu' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const messageParagraph = screen.getByText(/Inspect screenshot/)
    fireEvent.mouseDown(messageParagraph, { button: 0, clientX: 120, clientY: 60 })
    selectTextRange(messageParagraph, 'screenshot', new DOMRect(120, 60, 100, 20))
    fireEvent.mouseUp(document, { clientX: 160, clientY: 60 })

    const replyButton = await screen.findByRole('button', { name: 'Reply' })
    fireEvent.contextMenu(replyButton, { clientX: 130, clientY: 40 })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.keyDown(replyButton, { key: 'ContextMenu' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.contextMenu(messageParagraph, { clientX: 150, clientY: 70 })
    expect(await screen.findByRole('menuitem', { name: 'Copy message' })).toBeInTheDocument()

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Copy message' }), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())

    const messageRoot = messageParagraph.closest('[tabindex="0"]') as HTMLElement
    act(() => messageRoot.focus())
    fireEvent.keyDown(messageRoot, { key: 'ContextMenu' })
    expect(await screen.findByRole('menuitem', { name: 'Copy message' })).toBeInTheDocument()
  })

  it('keeps UserMessage and AssistantMessage memoized when an unrelated shared prop changes', () => {
    useChatStore.setState({
      sessions: {
        [SESSION_ID]: makeSessionState({
          activeThinkingId: null,
          messages: [
            { id: 'user-1', type: 'user_text', content: 'Please check the build script.', timestamp: 1 },
            { id: 'thinking-1', type: 'thinking', content: 'Analyzing...', timestamp: 2 },
            { id: 'assistant-1', type: 'assistant_text', content: 'Done.', timestamp: 3 },
          ],
        }),
      },
    })

    render(<MessageList sessionId={SESSION_ID} />)
    const initialUserRenders = messageRenderCounts.user
    const initialAssistantRenders = messageRenderCounts.assistant

    act(() => {
      useChatStore.setState((state) => ({
        sessions: {
          ...state.sessions,
          [SESSION_ID]: {
            ...state.sessions[SESSION_ID]!,
            activeThinkingId: 'thinking-1',
          },
        },
      }))
    })

    expect(messageRenderCounts.user).toBe(initialUserRenders)
    expect(messageRenderCounts.assistant).toBe(initialAssistantRenders)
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
