import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { branchMock, createMock, listMock, deleteMock, batchDeleteMock, detachMock } = vi.hoisted(() => ({
  branchMock: vi.fn(),
  detachMock: vi.fn(),
  createMock: vi.fn(),
  listMock: vi.fn(),
  deleteMock: vi.fn(),
  batchDeleteMock: vi.fn(),
}))

vi.mock('../api/sessions', () => ({
  sessionsApi: {
    branch: branchMock,
    create: createMock,
    list: listMock,
    delete: deleteMock,
    batchDelete: batchDeleteMock,
    detach: detachMock,
    rename: vi.fn(),
  },
}))

import { ApiError } from '../api/client'
import { useSessionStore } from './sessionStore'
import { useBrowserStore } from './browserStore'
import { useTabStore } from './tabStore'
import { useUIStore } from './uiStore'
import { useWorkspacePanelStore } from './workspacePanelStore'
import type { SessionListItem } from '../types/session'

const initialState = useSessionStore.getState()

function session(id: string, overrides: Partial<SessionListItem> = {}): SessionListItem {
  return {
    id,
    title: `Session ${id}`,
    createdAt: '2026-05-01T00:00:00.000Z',
    modifiedAt: '2026-05-01T00:00:00.000Z',
    messageCount: 2,
    projectPath: '/workspace/project',
    projectRoot: '/workspace/project',
    workDir: '/workspace/project',
    workDirExists: true,
    ...overrides,
  }
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

describe('sessionStore', () => {
  beforeEach(() => {
    branchMock.mockReset()
    createMock.mockReset()
    listMock.mockReset()
    deleteMock.mockReset()
    batchDeleteMock.mockReset()
    detachMock.mockReset()
    useSessionStore.setState({
      ...initialState,
      sessions: [],
      activeSessionId: null,
      isLoading: false,
      error: null,
    })
    useTabStore.setState({ tabs: [], activeTabId: null })
  })

  afterEach(() => {
    useSessionStore.setState(initialState)
    useTabStore.setState({ tabs: [], activeTabId: null })
  })

  it('moves a session into a worktree directory without touching the project root', () => {
    useSessionStore.setState({
      sessions: [session('session-1'), session('session-2')],
      activeSessionId: 'session-1',
    })

    useSessionStore.getState().updateSessionWorkDir('session-1', '/workspace/project/.claude/worktrees/try', true)

    expect(useSessionStore.getState().sessions[0]).toMatchObject({
      id: 'session-1',
      projectRoot: '/workspace/project',
      workDir: '/workspace/project/.claude/worktrees/try',
      workDirExists: true,
    })
    expect(useSessionStore.getState().sessions[1]?.workDir).toBe('/workspace/project')
  })

  it('returns a new session id before the background refresh completes', async () => {
    createMock.mockResolvedValue({ sessionId: 'session-optimistic-1' })
    listMock.mockImplementation(() => new Promise(() => {}))

    const result = await Promise.race([
      useSessionStore.getState().createSession('D:/workspace/code/myself_code/dreamcoder'),
      delay(100).then(() => 'timed-out'),
    ])

    expect(result).toBe('session-optimistic-1')
    expect(useSessionStore.getState().activeSessionId).toBe('session-optimistic-1')
    expect(useSessionStore.getState().sessions[0]).toMatchObject({
      id: 'session-optimistic-1',
      title: 'New Session',
      workDir: 'D:/workspace/code/myself_code/dreamcoder',
      workDirExists: true,
    })
    expect(createMock).toHaveBeenCalledWith({
      workDir: 'D:/workspace/code/myself_code/dreamcoder',
    })
    expect(listMock).toHaveBeenCalledOnce()
  })

  it('keeps an optimistic local title when a background refresh still returns a placeholder', async () => {
    const refresh = createDeferred<{
      sessions: Array<{
        id: string
        title: string
        createdAt: string
        modifiedAt: string
        messageCount: number
        projectPath: string
        workDir: string | null
        workDirExists: boolean
      }>
      total: number
    }>()
    createMock.mockResolvedValue({ sessionId: 'session-title-1', workDir: '/workspace/project' })
    listMock.mockReturnValue(refresh.promise)

    await useSessionStore.getState().createSession('/workspace/project')
    useSessionStore.getState().updateSessionTitle('session-title-1', '开始优化UI')

    refresh.resolve({
      sessions: [{
        id: 'session-title-1',
        title: 'Untitled Session',
        createdAt: '2026-05-07T00:00:00.000Z',
        modifiedAt: '2026-05-07T00:00:01.000Z',
        messageCount: 0,
        projectPath: '',
        workDir: '/workspace/project',
        workDirExists: true,
      }],
      total: 1,
    })
    await refresh.promise
    await delay(0)

    expect(useSessionStore.getState().sessions[0]?.title).toBe('开始优化UI')
  })

  it('syncs refreshed session titles into already-open tabs', async () => {
    useTabStore.getState().openTab('session-title-2', '```json {"title":')
    listMock.mockResolvedValue({
      sessions: [{
        id: 'session-title-2',
        title: '使用bash写一个shell，随便写点什么东西',
        createdAt: '2026-05-07T00:00:00.000Z',
        modifiedAt: '2026-05-07T00:00:01.000Z',
        messageCount: 3,
        projectPath: '',
        workDir: '/workspace/project',
        workDirExists: true,
      }],
      total: 1,
    })

    await useSessionStore.getState().fetchSessions()

    expect(useTabStore.getState().tabs[0]?.title).toBe('使用bash写一个shell，随便写点什么东西')
  })

  it('keeps an open older session and its workspace metadata when refreshing the first page', async () => {
    const recentSessions = Array.from({ length: 100 }, (_, index) => session(`recent-${index}`))
    const olderSession = session('older-open', {
      title: 'Older searchable conversation',
      workDir: '/workspace/older-project',
      projectRoot: '/workspace/older-project',
    })
    useSessionStore.setState({ sessions: [...recentSessions, olderSession, session('older-closed')] })
    useTabStore.getState().openTab(olderSession.id, olderSession.title)
    listMock.mockResolvedValue({ sessions: recentSessions, total: 102 })

    await useSessionStore.getState().fetchSessions()

    expect(listMock).toHaveBeenCalledWith({ project: undefined, limit: 100 })
    expect(useSessionStore.getState().sessions).toHaveLength(101)
    expect(useSessionStore.getState().sessions.find((item) => item.id === olderSession.id))
      .toEqual(olderSession)
    expect(useSessionStore.getState().sessions.some((item) => item.id === 'older-closed')).toBe(false)
  })

  it('prefers refreshed server metadata over a retained open session without duplicating it', async () => {
    const oldSession = session('open', { title: 'Previous title', workDir: '/workspace/old' })
    const refreshedSession = session('open', {
      title: 'Current title',
      modifiedAt: '2026-05-02T00:00:00.000Z',
      workDir: '/workspace/current',
      messageCount: 12,
    })
    useSessionStore.setState({ sessions: [oldSession] })
    useTabStore.getState().openTab(oldSession.id, oldSession.title)
    listMock.mockResolvedValue({ sessions: [refreshedSession], total: 1 })

    await useSessionStore.getState().fetchSessions()

    expect(useSessionStore.getState().sessions).toEqual([refreshedSession])
    expect(useTabStore.getState().tabs[0]?.title).toBe('Current title')
  })

  it('does not retain open sessions outside an explicitly filtered project list', async () => {
    const otherSession = session('other-project', { workDir: '/workspace/other' })
    const matchingSession = session('matching-project')
    useSessionStore.setState({ sessions: [otherSession] })
    useTabStore.getState().openTab(otherSession.id, otherSession.title)
    listMock.mockResolvedValue({ sessions: [matchingSession], total: 1 })

    await useSessionStore.getState().fetchSessions('/workspace/project')

    expect(useSessionStore.getState().sessions).toEqual([matchingSession])
  })

  it.each(['single', 'batch'] as const)('does not resurrect an open older session after a %s deletion during refresh', async (mode) => {
    const olderSession = session('older-deleted')
    const recentSession = session('recent')
    useSessionStore.setState({ sessions: [recentSession, olderSession] })
    useTabStore.getState().openTab(olderSession.id, olderSession.title)
    const refresh = createDeferred<{ sessions: SessionListItem[]; total: number }>()
    listMock.mockReturnValue(refresh.promise)
    deleteMock.mockResolvedValue({ ok: true, sideChatFailures: [] })
    batchDeleteMock.mockResolvedValue({ successes: [olderSession.id], failures: [], sideChatFailures: [] })
    const pendingRefresh = useSessionStore.getState().fetchSessions()

    if (mode === 'single') await useSessionStore.getState().deleteSession(olderSession.id)
    else await useSessionStore.getState().deleteSessions([olderSession.id])
    expect(useTabStore.getState().tabs[0]?.sessionId).toBe(olderSession.id)
    refresh.resolve({ sessions: [recentSession], total: 101 })
    await pendingRefresh

    expect(useSessionStore.getState().sessions).toEqual([recentSession])
  })

  it.each(['single', 'batch'] as const)('does not re-add a session from a refresh requested before a %s deletion', async (mode) => {
    const deleted = session(`deleted-while-listing-${mode}`)
    const kept = session('kept')
    useSessionStore.setState({ sessions: [deleted, kept] })
    const refresh = createDeferred<{ sessions: SessionListItem[]; total: number }>()
    listMock.mockReturnValue(refresh.promise)
    deleteMock.mockResolvedValue({ ok: true, sideChatFailures: [] })
    batchDeleteMock.mockResolvedValue({ successes: [deleted.id], failures: [], sideChatFailures: [] })
    const pendingRefresh = useSessionStore.getState().fetchSessions()

    if (mode === 'single') await useSessionStore.getState().deleteSession(deleted.id)
    else await useSessionStore.getState().deleteSessions([deleted.id])
    refresh.resolve({ sessions: [deleted, kept], total: 2 })
    await pendingRefresh

    expect(useSessionStore.getState().sessions).toEqual([kept])
  })

  it('removes a session the server no longer has when deleting it returns 404', async () => {
    const gone = session('already-gone')
    useSessionStore.setState({ sessions: [gone], activeSessionId: gone.id })
    deleteMock.mockRejectedValue(new ApiError(404, { error: 'Session not found' }))

    await useSessionStore.getState().deleteSession(gone.id)

    expect(useSessionStore.getState().sessions).toEqual([])
    expect(useSessionStore.getState().activeSessionId).toBeNull()
  })

  it('keeps the session and rethrows when deleting it fails for another reason', async () => {
    const kept = session('delete-fails')
    useSessionStore.setState({ sessions: [kept] })
    deleteMock.mockRejectedValue(new ApiError(500, { error: 'boom' }))

    await expect(useSessionStore.getState().deleteSession(kept.id)).rejects.toBeInstanceOf(ApiError)

    expect(useSessionStore.getState().sessions).toEqual([kept])
  })

  it('warns when side chats could not be deleted with the session', async () => {
    const parent = session('parent-with-side-chats')
    useSessionStore.setState({ sessions: [parent] })
    deleteMock.mockResolvedValue({ ok: true, sideChatFailures: [{ sessionId: 'side-a', message: 'busy' }, { sessionId: 'side-b', message: 'busy' }] })
    const addToast = vi.spyOn(useUIStore.getState(), 'addToast').mockImplementation(() => {})

    await useSessionStore.getState().deleteSession(parent.id)

    expect(addToast).toHaveBeenCalledWith({ type: 'warning', message: '2 side chats could not be deleted with the session.' })
    expect(useSessionStore.getState().sessions).toEqual([])
    addToast.mockRestore()
  })

  it('warns when side chats could not be deleted with a batch of sessions', async () => {
    const parent = session('batch-parent')
    useSessionStore.setState({ sessions: [parent] })
    batchDeleteMock.mockResolvedValue({ ok: true, successes: [parent.id], failures: [], sideChatFailures: [{ sessionId: 'side-a', message: 'busy' }] })
    const addToast = vi.spyOn(useUIStore.getState(), 'addToast').mockImplementation(() => {})

    await useSessionStore.getState().deleteSessions([parent.id])

    expect(addToast).toHaveBeenCalledWith({ type: 'warning', message: '1 side chats could not be deleted with the session.' })
    addToast.mockRestore()
  })

  it('does not warn when every side chat was deleted with the session', async () => {
    const parent = session('parent-clean')
    useSessionStore.setState({ sessions: [parent] })
    deleteMock.mockResolvedValue({ ok: true, sideChatFailures: [] })
    const addToast = vi.spyOn(useUIStore.getState(), 'addToast').mockImplementation(() => {})

    await useSessionStore.getState().deleteSession(parent.id)

    expect(addToast).not.toHaveBeenCalled()
    addToast.mockRestore()
  })

  it('refreshes the session list after detaching a side chat', async () => {
    const detached = session('detached-side-chat', { parent: { sessionId: 'parent', kind: 'forked' } })
    detachMock.mockResolvedValue({ ok: true })
    listMock.mockResolvedValue({ sessions: [detached], total: 1 })

    await useSessionStore.getState().detachSession(detached.id)

    expect(detachMock).toHaveBeenCalledWith(detached.id)
    expect(useSessionStore.getState().sessions).toEqual([detached])
  })

  it('does not refresh the session list when detaching fails', async () => {
    detachMock.mockRejectedValue(new ApiError(409, { error: 'running' }))

    await expect(useSessionStore.getState().detachSession('side')).rejects.toBeInstanceOf(ApiError)

    expect(listMock).not.toHaveBeenCalled()
  })

  it.each(['single', 'batch'] as const)('closes the browser of a session after a %s deletion', async (mode) => {
    const doomed = session('with-browser')
    useSessionStore.setState({ sessions: [doomed] })
    const doomedTab = useWorkspacePanelStore.getState().openTab(doomed.id, { kind: 'browser', url: 'https://example.com/' })
    const otherTab = useWorkspacePanelStore.getState().openTab('other', { kind: 'browser', url: 'https://other.test/' })
    useBrowserStore.getState().patchPage(doomedTab, { loading: true })
    useBrowserStore.getState().patchPage(otherTab, { loading: true })
    deleteMock.mockResolvedValue({ ok: true, sideChatFailures: [] })
    batchDeleteMock.mockResolvedValue({ successes: [doomed.id], failures: [], sideChatFailures: [] })

    if (mode === 'single') await useSessionStore.getState().deleteSession(doomed.id)
    else await useSessionStore.getState().deleteSessions([doomed.id])

    expect(Object.keys(useBrowserStore.getState().pageByTab)).toEqual([otherTab])
    expect(useWorkspacePanelStore.getState().panelByTab[doomed.id]).toBeUndefined()
    useBrowserStore.setState(useBrowserStore.getInitialState(), true)
    useWorkspacePanelStore.setState({ panelByTab: {} })
    localStorage.clear()
  })

  it('forwards direct branch switch repository options when creating a session', async () => {
    createMock.mockResolvedValue({ sessionId: 'session-branch-switch', workDir: '/workspace/repo' })
    listMock.mockImplementation(() => new Promise(() => {}))

    await useSessionStore.getState().createSession('/workspace/repo', {
      repository: { branch: 'feature/rail', worktree: false },
    })

    expect(createMock).toHaveBeenCalledWith({
      workDir: '/workspace/repo',
      repository: { branch: 'feature/rail', worktree: false },
    })
  })

  it('forwards isolated worktree repository options when creating a session', async () => {
    createMock.mockResolvedValue({
      sessionId: 'session-worktree-launch',
      workDir: '/workspace/repo/.claude/worktrees/desktop-feature-rail-12345678',
    })
    listMock.mockImplementation(() => new Promise(() => {}))

    await useSessionStore.getState().createSession('/workspace/repo', {
      repository: { branch: 'feature/rail', worktree: true },
    })

    expect(createMock).toHaveBeenCalledWith({
      workDir: '/workspace/repo',
      repository: { branch: 'feature/rail', worktree: true },
    })
    expect(useSessionStore.getState().sessions[0]?.workDir)
      .toBe('/workspace/repo/.claude/worktrees/desktop-feature-rail-12345678')
  })

  it('returns the branched session before the background refresh completes', async () => {
    branchMock.mockResolvedValue({
      sessionId: 'session-branch-1',
      title: 'Branch from here',
      workDir: '/workspace/repo/branches/session-branch-1',
      sourceSessionId: 'session-source-1',
      targetMessageId: 'transcript-message-1',
    })
    listMock.mockImplementation(() => new Promise(() => {}))
    useSessionStore.setState({
      sessions: [{
        id: 'session-source-1',
        title: 'Source session',
        createdAt: '2026-05-19T00:00:00.000Z',
        modifiedAt: '2026-05-19T00:00:00.000Z',
        messageCount: 4,
        projectPath: '/workspace/repo',
        projectRoot: '/workspace/repo',
        workDir: '/workspace/repo',
        workDirExists: true,
      }],
    })

    const result = await Promise.race([
      useSessionStore.getState().branchSession('session-source-1', 'transcript-message-1'),
      delay(100).then(() => 'timed-out'),
    ])

    expect(result).toMatchObject({
      sessionId: 'session-branch-1',
      title: 'Branch from here',
      workDir: '/workspace/repo/branches/session-branch-1',
    })
    expect(branchMock).toHaveBeenCalledWith('session-source-1', {
      targetMessageId: 'transcript-message-1',
    })
    expect(useSessionStore.getState().activeSessionId).toBe('session-branch-1')
    expect(useSessionStore.getState().sessions[0]).toMatchObject({
      id: 'session-branch-1',
      title: 'Branch from here',
      projectPath: '/workspace/repo',
      workDir: '/workspace/repo/branches/session-branch-1',
      projectRoot: '/workspace/repo',
      workDirExists: true,
    })
    expect(listMock).toHaveBeenCalledOnce()
  })

  it('updates an existing optimistic branch row when the branch session id is already present', async () => {
    branchMock.mockResolvedValue({
      sessionId: 'session-branch-existing',
      title: 'Updated branch',
      workDir: '/workspace/repo/branches/session-branch-existing',
      sourceSessionId: 'session-source-1',
      targetMessageId: 'transcript-message-2',
    })
    listMock.mockImplementation(() => new Promise(() => {}))
    useSessionStore.setState({
      sessions: [
        {
          id: 'session-branch-existing',
          title: 'Old branch title',
          createdAt: '2026-05-18T00:00:00.000Z',
          modifiedAt: '2026-05-18T00:00:00.000Z',
          messageCount: 3,
          projectPath: '/workspace/old',
          projectRoot: '/workspace/old',
          workDir: '/workspace/old',
          workDirExists: true,
        },
        {
          id: 'session-source-1',
          title: 'Source session',
          createdAt: '2026-05-19T00:00:00.000Z',
          modifiedAt: '2026-05-19T00:00:00.000Z',
          messageCount: 4,
          projectPath: '/workspace/repo',
          projectRoot: '/workspace/repo',
          workDir: '/workspace/repo',
          workDirExists: true,
        },
      ],
    })

    await useSessionStore.getState().branchSession('session-source-1', 'transcript-message-2')

    expect(useSessionStore.getState().sessions).toHaveLength(2)
    expect(useSessionStore.getState().sessions[0]).toMatchObject({
      id: 'session-branch-existing',
      title: 'Updated branch',
      projectPath: '/workspace/repo',
      projectRoot: '/workspace/repo',
      workDir: '/workspace/repo/branches/session-branch-existing',
    })
  })
})
