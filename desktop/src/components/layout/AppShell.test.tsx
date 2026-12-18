import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '../../stores/uiStore'
import { useSessionStore } from '../../stores/sessionStore'

const mocks = vi.hoisted(() => ({
  initializeDesktopServerUrl: vi.fn(),
  isDesktopRuntime: false,
  isMacTitlebar: false,
  isMobile: false,
  fetchAll: vi.fn(),
  restoreTabs: vi.fn(),
  connectToSession: vi.fn(),
  listProviders: vi.fn(),
  importStatus: vi.fn(),
  setActiveTab: vi.fn(),
  tabState: {
    activeTabId: null as string | null,
    tabs: [] as Array<{ sessionId: string; title: string; type: string; status: string }>,
  },
}))

vi.mock('../../lib/desktopRuntime', () => ({
  initializeDesktopServerUrl: mocks.initializeDesktopServerUrl,
  isDesktopRuntime: () => mocks.isDesktopRuntime,
  isH5ConnectionRequiredError: (error: unknown) =>
    error instanceof Error && error.name === 'H5ConnectionRequiredError',
}))

vi.mock('../../lib/windowChrome', () => ({
  isMacOverlayTitlebar: () => mocks.isDesktopRuntime && mocks.isMacTitlebar,
}))

vi.mock('../../stores/settingsStore', () => ({
  useSettingsStore: (selector: (state: { fetchAll: typeof mocks.fetchAll }) => unknown) =>
    selector({ fetchAll: mocks.fetchAll }),
}))

vi.mock('../../api/providers', () => ({
  providersApi: { list: mocks.listProviders, presets: vi.fn() },
}))

vi.mock('../../api/claudeCodeImport', () => ({
  claudeCodeImportApi: { getStatus: mocks.importStatus, start: vi.fn(), skip: vi.fn() },
}))

vi.mock('../onboarding/FirstLaunch', () => ({
  FirstLaunch: () => <div>first launch</div>,
}))

vi.mock('../../hooks/useMobileViewport', () => ({
  useMobileViewport: () => mocks.isMobile,
}))

vi.mock('../../stores/tabStore', () => {
  const useTabStore = (selector: (state: {
    tabs: typeof mocks.tabState.tabs
    activeTabId: string | null
    setActiveTab: typeof mocks.setActiveTab
  }) => unknown) => selector({
    tabs: mocks.tabState.tabs,
    activeTabId: mocks.tabState.activeTabId,
    setActiveTab: mocks.setActiveTab,
  })
  useTabStore.getState = () => ({
    restoreTabs: mocks.restoreTabs,
    activeTabId: mocks.tabState.activeTabId,
    tabs: mocks.tabState.tabs,
    openTab: vi.fn(),
    setActiveTab: mocks.setActiveTab,
  })
  useTabStore.setState = (next: { activeTabId?: string | null }) => {
    if ('activeTabId' in next) mocks.tabState.activeTabId = next.activeTabId ?? null
  }
  return {
    useTabStore,
  }
})

vi.mock('../../stores/chatStore', () => ({
  useChatStore: {
    getState: () => ({
      connectToSession: mocks.connectToSession,
    }),
  },
}))

vi.mock('../../hooks/useKeyboardShortcuts', () => ({
  useKeyboardShortcuts: vi.fn(),
}))

vi.mock('../../i18n', () => ({
  useTranslation: () => (key: string) => key,
}))

vi.mock('./Sidebar', () => ({
  Sidebar: () => <aside>sidebar loaded</aside>,
}))

vi.mock('./ContentRouter', () => ({
  ContentRouter: () => <section>content loaded</section>,
}))

vi.mock('../../pages/SettingsModal', () => ({
  SettingsModal: () => <div>settings modal mounted</div>,
}))

vi.mock('./H5ConnectionView', () => ({
  H5ConnectionView: ({ error, onConnected }: { error?: string | null; onConnected: () => void }) => (
    <div>
      <div>h5 connection view</div>
      <div>{error}</div>
      <button type="button" onClick={onConnected}>retry h5 bootstrap</button>
    </div>
  ),
}))

vi.mock('../shared/UpdateChecker', () => ({
  UpdateChecker: () => <div>updates loaded</div>,
}))

vi.mock('../workspace/BrowserGuestLayer', () => ({
  BrowserGuestLayer: () => <div data-testid="browser-guest-layer" />,
}))

import { AppShell } from './AppShell'
import { useProviderStore } from '../../stores/providerStore'
import { useClaudeCodeImportStore } from '../../stores/claudeCodeImportStore'
import { resetFirstLaunchWasShown } from '../onboarding/useFirstLaunchGate'

describe('AppShell boot flow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetFirstLaunchWasShown()
    mocks.isDesktopRuntime = false
    mocks.isMacTitlebar = false
    mocks.isMobile = false
    mocks.initializeDesktopServerUrl.mockResolvedValue('http://127.0.0.1:3456')
    mocks.fetchAll.mockResolvedValue(undefined)
    mocks.restoreTabs.mockResolvedValue(undefined)
    mocks.listProviders.mockResolvedValue({ providers: [{ id: 'p1' }], activeId: 'p1' })
    mocks.importStatus.mockResolvedValue({ offer: false, job: null })
    useProviderStore.setState({ providers: [], activeId: null, hasLoadedProviders: false })
    useClaudeCodeImportStore.setState({ status: null, job: null, error: null, promptOpen: false })
    mocks.setActiveTab.mockImplementation((sessionId: string) => {
      mocks.tabState.activeTabId = sessionId
    })
    mocks.tabState.activeTabId = null
    mocks.tabState.tabs = []
    useSessionStore.setState({ sessions: [], activeSessionId: null, isLoading: false, error: null })
    useUIStore.setState({ sidebarOpen: true, settingsOpen: false })
  })

  afterEach(() => {
    resetFirstLaunchWasShown()
  })

  it('renders the desktop chrome after server and settings bootstrap', async () => {
    render(<AppShell />)

    expect(screen.getByText('app.launching')).toBeInTheDocument()

    expect(await screen.findByText('sidebar loaded')).toBeInTheDocument()
    expect(screen.getByText('settings modal mounted')).toBeInTheDocument()
    expect(screen.getByText('content loaded')).toBeInTheDocument()
    expect(screen.getByText('updates loaded')).toBeInTheDocument()
  })

  it('mounts the browser guest layer in the desktop app only', async () => {
    mocks.isDesktopRuntime = true
    const desktop = render(<AppShell />)
    expect(await desktop.findByTestId('browser-guest-layer')).toBeInTheDocument()
    desktop.unmount()

    mocks.isDesktopRuntime = false
    render(<AppShell />)
    expect(await screen.findByText('sidebar loaded')).toBeInTheDocument()
    expect(screen.queryByTestId('browser-guest-layer')).not.toBeInTheDocument()
  })

  it('shows startup diagnostics instead of a blank shell when bootstrap fails', async () => {
    mocks.fetchAll.mockRejectedValueOnce(new Error('settings file could not be read'))

    render(<AppShell />)

    expect(await screen.findByText('app.serverFailed')).toBeInTheDocument()
    expect(screen.getByText('settings file could not be read')).toBeInTheDocument()
    expect(screen.queryByText('sidebar loaded')).not.toBeInTheDocument()
  })

  it('keeps the app usable when persisted tab restore fails', async () => {
    mocks.restoreTabs.mockRejectedValueOnce(new Error('old tab payload is invalid'))

    render(<AppShell />)

    expect(await screen.findByText('sidebar loaded')).toBeInTheDocument()
    await waitFor(() => {
      expect(mocks.restoreTabs).toHaveBeenCalled()
    })
    expect(screen.queryByText('app.serverFailed')).not.toBeInTheDocument()
  })

  it('reconnects the restored active session tab after boot', async () => {
    mocks.tabState.activeTabId = 'session-1'
    mocks.tabState.tabs = [
      {
        sessionId: 'session-1',
        title: 'Existing session',
        type: 'session',
        status: 'idle',
      },
    ]

    render(<AppShell />)

    await screen.findByText('sidebar loaded')
    await waitFor(() => {
      expect(mocks.connectToSession).toHaveBeenCalledWith('session-1')
    })
  })

  it('shows the H5 connection view in browser mode when startup needs H5 auth', async () => {
    mocks.initializeDesktopServerUrl.mockRejectedValueOnce(
      Object.assign(new Error('Enter your H5 token to continue.'), {
        name: 'H5ConnectionRequiredError',
        serverUrl: 'https://remote.example.com',
      }),
    )

    render(<AppShell />)

    expect(await screen.findByText('h5 connection view')).toBeInTheDocument()
    expect(screen.getByText('Enter your H5 token to continue.')).toBeInTheDocument()
    expect(screen.queryByText('app.serverFailed')).not.toBeInTheDocument()
  })

  it('translates h5-disabled errors through i18n in the H5 connection view', async () => {
    mocks.initializeDesktopServerUrl.mockRejectedValueOnce(
      Object.assign(new Error('raw disabled message'), {
        name: 'H5ConnectionRequiredError',
        serverUrl: 'http://127.0.0.1:3456',
        reason: 'h5-disabled',
      }),
    )

    render(<AppShell />)

    expect(await screen.findByText('h5 connection view')).toBeInTheDocument()
    expect(screen.getByText('h5Auth.disabledError')).toBeInTheDocument()
    expect(screen.queryByText('raw disabled message')).not.toBeInTheDocument()
  })

  it('shows the H5 connection view for unreachable remote browser startup failures', async () => {
    mocks.initializeDesktopServerUrl.mockRejectedValueOnce(
      Object.assign(new Error('Unable to reach https://remote.example.com. Check the server URL or network access.'), {
        name: 'H5ConnectionRequiredError',
        serverUrl: 'https://remote.example.com',
      }),
    )

    render(<AppShell />)

    expect(await screen.findByText('h5 connection view')).toBeInTheDocument()
    expect(screen.getByText('Unable to reach https://remote.example.com. Check the server URL or network access.')).toBeInTheDocument()
    expect(screen.queryByText('app.serverFailed')).not.toBeInTheDocument()
  })

  it('retries bootstrap after a successful H5 connection', async () => {
    mocks.initializeDesktopServerUrl
      .mockRejectedValueOnce(
        Object.assign(new Error('The saved H5 token is no longer valid.'), {
          name: 'H5ConnectionRequiredError',
          serverUrl: 'https://remote.example.com',
        }),
      )
      .mockResolvedValueOnce('https://remote.example.com')

    render(<AppShell />)

    expect(await screen.findByText('h5 connection view')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'retry h5 bootstrap' }))

    await screen.findByText('sidebar loaded')
    expect(mocks.initializeDesktopServerUrl).toHaveBeenCalledTimes(2)
    expect(mocks.fetchAll).toHaveBeenCalledTimes(1)
  })

  it('keeps the desktop startup error path unchanged', async () => {
    mocks.isDesktopRuntime = true
    mocks.initializeDesktopServerUrl.mockRejectedValueOnce(
      Object.assign(new Error('desktop server startup failed'), {
        name: 'H5ConnectionRequiredError',
        serverUrl: 'https://remote.example.com',
      }),
    )

    render(<AppShell />)

    expect(await screen.findByText('app.serverFailed')).toBeInTheDocument()
    expect(screen.queryByText('h5 connection view')).not.toBeInTheDocument()
  })

  it('gives pages without a session header a top strip as tall as that header', async () => {
    mocks.isDesktopRuntime = true

    const { rerender } = render(<AppShell />)
    expect(await screen.findByTestId('window-drag-strip')).toHaveClass('h-11')

    mocks.tabState.tabs = [{ sessionId: 'session-1', title: 'Session', type: 'session', status: 'idle' }]
    mocks.tabState.activeTabId = 'session-1'
    rerender(<AppShell />)
    expect(screen.getByTestId('window-drag-strip')).not.toHaveClass('h-11')

    mocks.tabState.tabs = [{ sessionId: 'scheduled', title: 'Scheduled', type: 'scheduled', status: 'idle' }]
    mocks.tabState.activeTabId = 'scheduled'
    rerender(<AppShell />)
    expect(screen.getByTestId('window-drag-strip')).toHaveClass('h-11')

    mocks.tabState.tabs = [{ sessionId: '__artifacts__', title: 'Artifacts', type: 'artifacts', status: 'idle' }]
    mocks.tabState.activeTabId = '__artifacts__'
    rerender(<AppShell />)
    expect(screen.getByTestId('window-drag-strip')).not.toHaveClass('h-11')
  })

  it('hides the whole sidebar from one titlebar toggle in the desktop app', async () => {
    mocks.isDesktopRuntime = true

    render(<AppShell />)
    const toggle = await screen.findByTestId('titlebar-sidebar-toggle')
    expect(screen.getByTestId('window-drag-strip')).toContainElement(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(toggle)

    const sidebar = screen.getByTestId('sidebar-shell')
    expect(sidebar).toHaveAttribute('data-state', 'closed')
    expect(sidebar).toHaveAttribute('aria-hidden', 'true')
    expect(sidebar).toHaveAttribute('inert')
    expect(screen.getByTestId('titlebar-sidebar-toggle')).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(screen.getByRole('button', { name: 'sidebar.expand' }))

    expect(sidebar).not.toHaveAttribute('inert')
    expect(sidebar).not.toHaveAttribute('aria-hidden')
    expect(screen.getByRole('button', { name: 'sidebar.collapse' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('puts the macOS toggle right of the traffic lights and drops the strip on session pages', async () => {
    mocks.isDesktopRuntime = true
    mocks.isMacTitlebar = true
    mocks.tabState.tabs = [{ sessionId: 'session-1', title: 'Session', type: 'session', status: 'idle' }]
    mocks.tabState.activeTabId = 'session-1'

    render(<AppShell />)
    const toggle = await screen.findByTestId('titlebar-sidebar-toggle')
    expect(toggle.parentElement!.style.left).toBe('var(--traffic-lights-end)')
    expect(toggle.parentElement).toHaveClass('window-no-drag')
    const panels = document.querySelector('[data-slot="resizable-panel-group"]')!
    expect(panels.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByTestId('window-drag-strip')).not.toBeInTheDocument()
  })

  it('drops the strip on the Artifacts page on macOS because its headers are the title row', async () => {
    mocks.isDesktopRuntime = true
    mocks.isMacTitlebar = true
    mocks.tabState.tabs = [{ sessionId: '__artifacts__', title: 'Artifacts', type: 'artifacts', status: 'idle' }]
    mocks.tabState.activeTabId = '__artifacts__'

    render(<AppShell />)
    expect(await screen.findByTestId('titlebar-sidebar-toggle')).toBeInTheDocument()
    expect(screen.queryByTestId('window-drag-strip')).not.toBeInTheDocument()
  })

  it('keeps the macOS window movable while settings covers a session header', async () => {
    mocks.isDesktopRuntime = true
    mocks.isMacTitlebar = true
    mocks.tabState.tabs = [{ sessionId: 'session-1', title: 'Session', type: 'session', status: 'idle' }]
    mocks.tabState.activeTabId = 'session-1'
    useUIStore.setState({ settingsOpen: true })

    render(<AppShell />)
    expect(await screen.findByTestId('window-drag-strip')).toHaveClass('fixed')
    expect(screen.getByTestId('titlebar-sidebar-toggle')).toBeDisabled()
  })

  it('renders a mobile drawer toggle and backdrop in browser H5 mode', async () => {
    mocks.isMobile = true

    render(<AppShell />)

    await screen.findByText('content loaded')

    await waitFor(() => {
      expect(useUIStore.getState().sidebarOpen).toBe(false)
    })

    expect(screen.getByTestId('sidebar-shell')).toHaveAttribute('data-state', 'closed')
    expect(screen.getByTestId('sidebar-shell')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTestId('sidebar-shell')).toHaveAttribute('inert')
    expect(screen.queryByText('sidebar loaded')).not.toBeInTheDocument()
    expect(screen.getByTestId('mobile-sidebar-toggle')).toBeInTheDocument()
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('mobile-sidebar-toggle'))

    expect(useUIStore.getState().sidebarOpen).toBe(true)
    await waitFor(() => {
      expect(screen.getByTestId('sidebar-shell')).toHaveAttribute('data-state', 'open')
    })
    expect(screen.getByText('sidebar loaded')).toBeInTheDocument()
    expect(screen.getByTestId('sidebar-backdrop')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('sidebar-backdrop'))

    expect(useUIStore.getState().sidebarOpen).toBe(false)
    expect(screen.getByTestId('sidebar-shell')).toHaveAttribute('data-state', 'closed')
  })

  it('shares the mobile drawer row with the active session title', async () => {
    mocks.isMobile = true
    mocks.tabState.activeTabId = 'session-mobile'
    mocks.tabState.tabs = [
      { sessionId: 'session-mobile', title: 'Fallback tab title', type: 'session', status: 'running' },
    ]
    useSessionStore.setState({
      sessions: [{
        id: 'session-mobile',
        title: 'Analyze recent commits',
        createdAt: '2026-05-10T00:00:00.000Z',
        modifiedAt: new Date().toISOString(),
        messageCount: 7,
        projectPath: '/tmp/project',
        workDir: '/tmp/project',
        workDirExists: true,
      }],
      activeSessionId: 'session-mobile',
      isLoading: false,
      error: null,
    })

    render(<AppShell />)

    await screen.findByText('content loaded')

    const header = screen.getByTestId('mobile-session-header')
    expect(header).toHaveTextContent('Analyze recent commits')
    expect(header).toHaveTextContent('session.active')
    expect(header).toHaveTextContent('session.messages')
    expect(screen.getByTestId('mobile-sidebar-toggle')).toHaveClass('h-10', 'w-10')
  })

  it('shows an estimated message count as a lower bound', async () => {
    mocks.isMobile = true
    mocks.tabState.activeTabId = 'session-mobile'
    mocks.tabState.tabs = [
      { sessionId: 'session-mobile', title: 'Fallback tab title', type: 'session', status: 'idle' },
    ]
    useSessionStore.setState({
      sessions: [{
        id: 'session-mobile',
        title: 'Long imported session',
        createdAt: '2026-05-10T00:00:00.000Z',
        modifiedAt: new Date().toISOString(),
        messageCount: 12,
        messageCountExact: false,
        projectPath: '/tmp/project',
        workDir: '/tmp/project',
        workDirExists: true,
      }],
      activeSessionId: 'session-mobile',
      isLoading: false,
      error: null,
    })

    render(<AppShell />)

    await screen.findByText('content loaded')

    const header = screen.getByTestId('mobile-session-header')
    expect(header).toHaveTextContent('session.messagesAtLeast')
    expect(header.textContent).not.toMatch(/session\.messages(?!AtLeast)/)
  })

  it('makes the page behind the settings window inert while it is open', async () => {
    useUIStore.setState({ settingsOpen: true })

    render(<AppShell />)

    await screen.findByText('content loaded')
    // The window drag strip stays usable; everything else in the main area is inert.
    expect(document.querySelector('#content-area > [inert]')).not.toBeNull()
    expect(screen.getByTestId('sidebar-shell')).toHaveAttribute('inert')

    act(() => useUIStore.getState().closeSettings())

    expect(screen.getByRole('complementary').closest('[inert]')).toBeNull()
    expect(screen.getByText('content loaded').closest('[inert]')).toBeNull()
  })

  it('keeps browser H5 mobile on chat tabs when scheduled tasks was restored as active', async () => {
    mocks.isMobile = true
    mocks.tabState.activeTabId = '__scheduled__'
    mocks.tabState.tabs = [
      { sessionId: '__scheduled__', title: 'Scheduled', type: 'scheduled', status: 'idle' },
      { sessionId: 'session-1', title: 'Existing session', type: 'session', status: 'idle' },
    ]

    render(<AppShell />)

    await screen.findByText('content loaded')
    await waitFor(() => {
      expect(mocks.setActiveTab).toHaveBeenCalledWith('session-1')
    })
  })

  it('stays on a project board in browser H5 mobile', async () => {
    mocks.isMobile = true
    mocks.tabState.activeTabId = '__kanban__:/work/alpha'
    mocks.tabState.tabs = [
      { sessionId: '__kanban__:/work/alpha', title: 'Project board', type: 'kanban', status: 'idle' },
      { sessionId: 'session-1', title: 'Existing session', type: 'session', status: 'idle' },
    ]

    render(<AppShell />)

    await screen.findByText('content loaded')
    expect(mocks.setActiveTab).not.toHaveBeenCalled()
  })

  it('shows the first-launch screen instead of the shell when no provider exists', async () => {
    mocks.listProviders.mockResolvedValue({ providers: [], activeId: null })

    render(<AppShell />)

    expect(await screen.findByText('first launch')).toBeInTheDocument()
    expect(screen.queryByText('sidebar loaded')).not.toBeInTheDocument()
  })

  it('shows the first-launch screen when the Claude Code import is offered', async () => {
    mocks.importStatus.mockResolvedValue({ offer: true, job: null })

    render(<AppShell />)

    expect(await screen.findByText('first launch')).toBeInTheDocument()
  })
})
