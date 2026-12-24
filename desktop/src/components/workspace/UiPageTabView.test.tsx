import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import '@testing-library/jest-dom'
import type { UiPageSummary } from '@protocol'
import { useChatStore } from '../../stores/chatStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useWorkspacePanelStore, type WorkspaceTab } from '../../stores/workspacePanelStore'
import { UiPageTabView } from './UiPageTabView'

const PAGE_A = 'a1b2c3d4e5f6a1b2c3d4e5f6'
const PAGE_B = 'f6e5d4c3b2a1f6e5d4c3b2a1'

function setSessionPages(sessionId: string, uiPages: UiPageSummary[]) {
  useChatStore.setState((state) => ({
    sessions: {
      ...state.sessions,
      [sessionId]: {
        ...state.getSession(sessionId),
        mirror: { uiPages } as never,
      },
    },
  }))
}

async function chooseRevision(option: RegExp | string) {
  const trigger = screen.getByTestId('ui-page-revision-select')
  act(() => trigger.focus())
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: option }))
}

function ActivePageHarness({ sessionId, tabId }: { sessionId: string; tabId: string }) {
  const tab = useWorkspacePanelStore((state) =>
    state.panelByTab[sessionId]?.tabs.find((candidate) => candidate.id === tabId),
  ) as Extract<WorkspaceTab, { kind: 'uiPage' }> | undefined
  if (!tab) return null
  return <UiPageTabView sessionId={sessionId} tab={tab} />
}

beforeEach(() => {
  localStorage.clear()
  useWorkspacePanelStore.setState({ ...useWorkspacePanelStore.getInitialState(), panelByTab: {} }, true)
  useSettingsStore.setState({ locale: 'en' })
})

afterEach(() => {
  cleanup()
  useWorkspacePanelStore.setState({ ...useWorkspacePanelStore.getInitialState(), panelByTab: {} }, true)
  useChatStore.setState(useChatStore.getInitialState(), true)
  useSettingsStore.setState(useSettingsStore.getInitialState(), true)
  localStorage.clear()
})

describe('UiPageTabView', () => {
  it('renders the initial opened page revision with a revision switcher', () => {
    setSessionPages('s1', [{ pageId: PAGE_A, title: 'Dashboard', revision: 1 }])
    const tabId = useWorkspacePanelStore.getState().openTab('s1', {
      kind: 'uiPage',
      pageId: PAGE_A,
      revision: 1,
      title: 'Dashboard',
    })

    render(<ActivePageHarness sessionId="s1" tabId={tabId} />)

    expect(screen.getByTestId('ui-page-tab')).toHaveTextContent('Dashboard')
    expect(screen.getByTestId('ui-page-revision-select')).toHaveTextContent('rev 1 (Latest)')
    expect(screen.queryByTestId('ui-page-new-revision-banner')).toBeNull()
    expect(document.querySelector('iframe')).toHaveAttribute(
      'src',
      expect.stringContaining(`/ui-pages/s1/${PAGE_A}/1`),
    )
  })

  it('switches between revisions in the side panel tab', async () => {
    setSessionPages('s1', [{ pageId: PAGE_A, title: 'Dashboard', revision: 3 }])
    const tabId = useWorkspacePanelStore.getState().openTab('s1', {
      kind: 'uiPage',
      pageId: PAGE_A,
      revision: 3,
      title: 'Dashboard',
    })

    render(<ActivePageHarness sessionId="s1" tabId={tabId} />)

    expect(document.querySelector('iframe')).toHaveAttribute(
      'src',
      expect.stringContaining(`/ui-pages/s1/${PAGE_A}/3`),
    )

    await chooseRevision('rev 1')

    expect(useWorkspacePanelStore.getState().getActiveTab('s1')).toMatchObject({
      id: tabId,
      kind: 'uiPage',
      pageId: PAGE_A,
      revision: 1,
    })
    expect(document.querySelector('iframe')).toHaveAttribute(
      'src',
      expect.stringContaining(`/ui-pages/s1/${PAGE_A}/1`),
    )
    expect(screen.getByTestId('ui-page-new-revision-banner')).toHaveTextContent('Newer revision available (rev 3)')
  })

  it('reuses the existing tab when opening another revision of the same page', () => {
    setSessionPages('s1', [{ pageId: PAGE_A, title: 'Dashboard', revision: 2 }])
    const store = useWorkspacePanelStore.getState()
    const firstTabId = store.openTab('s1', {
      kind: 'uiPage',
      pageId: PAGE_A,
      revision: 1,
      title: 'Dashboard',
    })

    render(<ActivePageHarness sessionId="s1" tabId={firstTabId} />)
    expect(document.querySelector('iframe')).toHaveAttribute(
      'src',
      expect.stringContaining(`/ui-pages/s1/${PAGE_A}/1`),
    )

    let secondTabId = ''
    act(() => {
      secondTabId = useWorkspacePanelStore.getState().openTab('s1', {
        kind: 'uiPage',
        pageId: PAGE_A,
        revision: 2,
        title: 'Dashboard v2',
      })
    })

    expect(secondTabId).toBe(firstTabId)
    expect(useWorkspacePanelStore.getState().panelByTab['s1']?.tabs).toHaveLength(1)
    expect(document.querySelector('iframe')).toHaveAttribute(
      'src',
      expect.stringContaining(`/ui-pages/s1/${PAGE_A}/2`),
    )
  })

  it('notifies when a newer revision arrives without reloading and switches on explicit action', () => {
    setSessionPages('s1', [{ pageId: PAGE_A, title: 'Dashboard', revision: 1 }])
    const tabId = useWorkspacePanelStore.getState().openTab('s1', {
      kind: 'uiPage',
      pageId: PAGE_A,
      revision: 1,
      title: 'Dashboard',
    })

    render(<ActivePageHarness sessionId="s1" tabId={tabId} />)
    const initialFrame = document.querySelector('iframe')
    expect(initialFrame).toHaveAttribute('src', expect.stringContaining(`/ui-pages/s1/${PAGE_A}/1`))
    expect(screen.queryByTestId('ui-page-new-revision-banner')).toBeNull()

    act(() => {
      setSessionPages('s1', [{ pageId: PAGE_A, title: 'Dashboard Updated', revision: 2 }])
    })

    expect(document.querySelector('iframe')).toBe(initialFrame)
    expect(initialFrame).toHaveAttribute('src', expect.stringContaining(`/ui-pages/s1/${PAGE_A}/1`))
    expect(screen.getByTestId('ui-page-new-revision-banner')).toHaveTextContent('Newer revision available (rev 2)')

    fireEvent.click(screen.getByRole('button', { name: 'Switch to rev 2' }))

    expect(screen.queryByTestId('ui-page-new-revision-banner')).toBeNull()
    expect(document.querySelector('iframe')).toHaveAttribute(
      'src',
      expect.stringContaining(`/ui-pages/s1/${PAGE_A}/2`),
    )
    expect(useWorkspacePanelStore.getState().getActiveTab('s1')).toMatchObject({
      id: tabId,
      revision: 2,
      title: 'Dashboard Updated',
    })
  })

  it('keeps multiple independent pages and their revisions isolated', async () => {
    setSessionPages('s1', [
      { pageId: PAGE_A, title: 'Page A', revision: 3 },
      { pageId: PAGE_B, title: 'Page B', revision: 2 },
    ])
    const store = useWorkspacePanelStore.getState()
    const tabA = store.openTab('s1', { kind: 'uiPage', pageId: PAGE_A, revision: 3, title: 'Page A' })
    const tabB = store.openTab('s1', { kind: 'uiPage', pageId: PAGE_B, revision: 2, title: 'Page B' })

    expect(tabA).not.toBe(tabB)
    expect(useWorkspacePanelStore.getState().panelByTab['s1']?.tabs).toHaveLength(2)

    render(<ActivePageHarness sessionId="s1" tabId={tabA} />)
    await chooseRevision('rev 1')

    const tabs = useWorkspacePanelStore.getState().panelByTab['s1']?.tabs ?? []
    expect(tabs.find((tab) => tab.id === tabA)).toMatchObject({ pageId: PAGE_A, revision: 1 })
    expect(tabs.find((tab) => tab.id === tabB)).toMatchObject({ pageId: PAGE_B, revision: 2 })
  })

  it('handles an unavailable revision by offering to switch to the latest available revision', () => {
    setSessionPages('s1', [{ pageId: PAGE_A, title: 'Dashboard', revision: 2 }])
    const tabId = useWorkspacePanelStore.getState().openTab('s1', {
      kind: 'uiPage',
      pageId: PAGE_A,
      revision: 5,
      title: 'Dashboard',
    })

    render(<ActivePageHarness sessionId="s1" tabId={tabId} />)

    expect(screen.getByTestId('ui-page-unavailable')).toHaveTextContent('Revision 5 is unavailable.')
    expect(document.querySelector('iframe')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Switch to rev 2' }))

    expect(screen.queryByTestId('ui-page-unavailable')).toBeNull()
    expect(document.querySelector('iframe')).toHaveAttribute(
      'src',
      expect.stringContaining(`/ui-pages/s1/${PAGE_A}/2`),
    )
  })

  it('shows a clear fallback when the page is missing from session state', () => {
    setSessionPages('s1', [])
    const tabId = useWorkspacePanelStore.getState().openTab('s1', {
      kind: 'uiPage',
      pageId: PAGE_A,
      revision: 1,
      title: 'Deleted Page',
    })

    render(<ActivePageHarness sessionId="s1" tabId={tabId} />)

    expect(screen.getByTestId('ui-page-unavailable')).toHaveTextContent('This page is no longer available.')
    expect(screen.queryByTestId('ui-page-revision-select')).toBeNull()
    expect(document.querySelector('iframe')).toBeNull()
  })
})
