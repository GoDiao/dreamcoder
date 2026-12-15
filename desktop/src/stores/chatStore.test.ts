import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionState, UIMessage } from '../types/chat'
import type { SessionTranscript } from '../types/session'
import { useSessionRuntimeStore } from './sessionRuntimeStore'
import { useSettingsStore } from './settingsStore'

const {
  sendMock,
  getMemberBySessionIdMock,
  sendMessageToMemberMock,
  handleTeamCreatedMock,
  handleTeamUpdateMock,
  handleTeamDeletedMock,
  noteArtifactActivityMock,
  fetchSessionTasksMock,
  clearTasksMock,
  setTasksFromTodosMock,
  markCompletedAndDismissedMock,
  resetCompletedTasksMock,
  refreshTasksMock,
  notifyDesktopMock,
  updateTabTitleMock,
  updateTabStatusMock,
  updateSessionTitleMock,
  updateSessionWorkDirMock,
  fetchSessionsMock,
  refreshAllMock,
  sessionStoreSnapshot,
  cliTaskStoreSnapshot,
} = vi.hoisted(() => ({
  sendMock: vi.fn(),
  getMemberBySessionIdMock: vi.fn<(sessionId: string) => any>(() => null),
  sendMessageToMemberMock: vi.fn(async () => {}),
  handleTeamCreatedMock: vi.fn(),
  handleTeamUpdateMock: vi.fn(),
  handleTeamDeletedMock: vi.fn(),
  noteArtifactActivityMock: vi.fn(),
  fetchSessionTasksMock: vi.fn(),
  clearTasksMock: vi.fn(),
  setTasksFromTodosMock: vi.fn(),
  markCompletedAndDismissedMock: vi.fn(),
  resetCompletedTasksMock: vi.fn(async () => {}),
  refreshTasksMock: vi.fn(),
  notifyDesktopMock: vi.fn(),
  updateTabTitleMock: vi.fn(),
  updateTabStatusMock: vi.fn(),
  updateSessionTitleMock: vi.fn(),
  updateSessionWorkDirMock: vi.fn(),
  fetchSessionsMock: vi.fn(async () => {}),
  refreshAllMock: vi.fn(async () => {}),
  sessionStoreSnapshot: {
    sessions: [] as Array<{
      id: string
      title: string
      createdAt: string
      modifiedAt: string
      messageCount: number
      projectPath: string
      workDir: string | null
      workDirExists: boolean
    }>,
  },
  cliTaskStoreSnapshot: {
    tasks: [] as Array<{ id: string; subject: string; status: string; activeForm?: string }>,
    sessionId: null as string | null,
  },
}))

vi.mock('../lib/desktopNotifications', () => ({
  notifyDesktop: notifyDesktopMock,
}))

vi.mock('../api/websocket', () => ({
  wsManager: {
    connect: vi.fn(),
    disconnect: vi.fn(),
    onMessage: vi.fn(() => () => {}),
    clearHandlers: vi.fn(),
    send: sendMock,
  },
}))

vi.mock('../api/sessions', () => ({
  sessionsApi: {
    getTranscript: vi.fn(async () => ({
      items: [],
      agentNotifications: {},
      lastTodos: null,
      hasMessagesAfterTaskCompletion: false,
    })),
    getSlashCommands: vi.fn(async () => ({ commands: [] })),
  },
}))

vi.mock('./teamStore', () => ({
  useTeamStore: {
    getState: () => ({
      getMemberBySessionId: getMemberBySessionIdMock,
      sendMessageToMember: sendMessageToMemberMock,
      handleTeamCreated: handleTeamCreatedMock,
      handleTeamUpdate: handleTeamUpdateMock,
      handleTeamDeleted: handleTeamDeletedMock,
    }),
  },
}))

vi.mock('./artifactStore', () => ({
  useArtifactStore: { getState: () => ({ noteArtifactActivity: noteArtifactActivityMock }) },
}))

vi.mock('./tabStore', () => ({
  useTabStore: {
    getState: () => ({
      updateTabStatus: updateTabStatusMock,
      updateTabTitle: updateTabTitleMock,
    }),
  },
}))

vi.mock('./sessionStore', () => ({
  useSessionStore: {
    getState: () => ({
      sessions: sessionStoreSnapshot.sessions,
      updateSessionTitle: updateSessionTitleMock,
      updateSessionWorkDir: updateSessionWorkDirMock,
      fetchSessions: fetchSessionsMock,
    }),
  },
}))

vi.mock('./kanbanStore', () => ({
  useKanbanStore: {
    getState: () => ({ refreshAll: refreshAllMock }),
  },
}))

vi.mock('./cliTaskStore', () => ({
  getSessionTasks: (state: { bySession: Record<string, { tasks: unknown[] } | undefined> }, sessionId: string) =>
    state.bySession[sessionId] ?? { tasks: [] },
  useCLITaskStore: {
    getState: () => ({
      fetchSessionTasks: fetchSessionTasksMock,
      bySession: cliTaskStoreSnapshot.sessionId ? { [cliTaskStoreSnapshot.sessionId]: { tasks: cliTaskStoreSnapshot.tasks } } : {},
      clearTasks: clearTasksMock,
      setTasksFromTodos: setTasksFromTodosMock,
      markCompletedAndDismissed: markCompletedAndDismissedMock,
      resetCompletedTasks: resetCompletedTasksMock,
      refreshTasks: refreshTasksMock,
    }),
  },
}))

import { sessionsApi } from '../api/sessions'
import {
  type PerSessionState,
  sessionRuntimeSelection,
  useChatStore,
} from './chatStore'

const TEST_SESSION_ID = 'test-session-1'

function transcriptOf(items: UIMessage[], rest: Partial<SessionTranscript> = {}): SessionTranscript {
  return { items, agentNotifications: {}, lastTodos: null, hasMessagesAfterTaskCompletion: false, ...rest }
}
const initialState = useChatStore.getState()

function makeSession(overrides: Partial<PerSessionState> = {}): PerSessionState {
  return {
    messages: [],
    chatState: 'streaming',
    connectionState: 'connected',
    streamingText: '',
    streamingToolInput: '',
    activeToolUseId: null,
    activeToolName: null,
    activeThinkingId: null,
    pendingPermission: null,
    tokenUsage: { input_tokens: 0, output_tokens: 0 },
    statusVerb: '',
    apiRetry: null,
    slashCommands: [],
    agentTaskNotifications: {},
    backgroundAgentTasks: {},
    ...overrides,
  }
}

function mirrorState(overrides: Partial<SessionState> = {}): SessionState {
  return {
    id: TEST_SESSION_ID,
    version: 1,
    permission: { desired: 'default', effective: 'default' },
    runtime: { desired: null, effective: null },
    title: { text: null, source: null },
    workspace: { workDir: '/repo', projectRoot: '/repo', workDirExists: true },
    process: { phase: 'running', generation: 1 },
    turn: { phase: 'idle' },
    pendingPermissions: [],
    pendingBrowserGrants: [],
    browserActivity: null,
    artifactWait: null,
    slashCommands: [],
    activeGoal: null,
    backgroundTasks: [],
    uiPages: [],
    pendingReports: [],
    queuedMessages: [],
    team: null,
    clientCount: 1,
    ...overrides,
  }
}

function sendSnapshot(state: SessionState, sessionId = TEST_SESSION_ID) {
  useChatStore.getState().handleServerMessage(sessionId, { type: 'session_snapshot', state })
}

function sendPatch(version: number, changes: Partial<SessionState>, sessionId = TEST_SESSION_ID) {
  useChatStore.getState().handleServerMessage(sessionId, { type: 'session_patch', version, changes })
}

describe('chatStore history mapping', () => {
  beforeEach(() => {
    sendMock.mockReset()
    getMemberBySessionIdMock.mockReset()
    getMemberBySessionIdMock.mockReturnValue(null)
    sendMessageToMemberMock.mockReset()
    fetchSessionTasksMock.mockReset()
    clearTasksMock.mockReset()
    setTasksFromTodosMock.mockReset()
    markCompletedAndDismissedMock.mockReset()
    resetCompletedTasksMock.mockReset()
    refreshTasksMock.mockReset()
    notifyDesktopMock.mockReset()
    updateTabTitleMock.mockReset()
    updateTabStatusMock.mockReset()
    updateSessionTitleMock.mockReset()
    updateSessionWorkDirMock.mockReset()
    vi.mocked(sessionsApi.getTranscript).mockReset()
    vi.mocked(sessionsApi.getTranscript).mockResolvedValue(transcriptOf([]))
    sessionStoreSnapshot.sessions = []
    cliTaskStoreSnapshot.tasks = []
    cliTaskStoreSnapshot.sessionId = null
    useSessionRuntimeStore.setState({ selections: {} })
    localStorage.clear()
    useSettingsStore.setState({ locale: 'zh' })
    useChatStore.setState({
      ...initialState,
      sessions: {},
    })
  })

  it('keeps each session\'s own permission mode, as the server reports it', () => {
    useChatStore.setState({
      sessions: { [TEST_SESSION_ID]: makeSession(), other: makeSession() },
    })

    sendSnapshot(mirrorState({ permission: { desired: 'plan', effective: 'plan' } }))

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.permissionMode).toBe('plan')
    expect(useChatStore.getState().sessions.other?.permissionMode).toBeUndefined()
  })

  it('shows the chosen mode while a switch waits for the turn to end', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession() } })

    sendSnapshot(mirrorState({ permission: { desired: 'bypassPermissions', effective: 'default' } }))

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.permissionMode).toBe('bypassPermissions')
  })

  it('shows a picked permission mode at once and sends it for that session only', () => {
    useChatStore.setState({
      sessions: { [TEST_SESSION_ID]: makeSession({ permissionMode: 'default' }) },
    })

    useChatStore.getState().setSessionPermissionMode(TEST_SESSION_ID, 'acceptEdits')

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.permissionMode).toBe('acceptEdits')
    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, { type: 'set_permission_mode', mode: 'acceptEdits' })
  })

  it('restores completed /goal state from transcript history after app restart', async () => {
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(
      transcriptOf([
        { id: 'goal-command', type: 'user_text', content: '/goal ship the smoke test', timestamp: 1775433600000 },
        {
          id: 'goal-output',
          type: 'goal_event',
          action: 'created',
          status: 'active',
          objective: 'ship the smoke test',
          message: 'Goal set: ship the smoke test',
          timestamp: 1775433601000,
        },
        { id: 'goal-complete', type: 'goal_event', action: 'completed', message: 'Goal marked complete.', timestamp: 1775433602000 },
      ]),
    )

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ messages: [] }),
      },
    })

    await useChatStore.getState().loadHistory(TEST_SESSION_ID)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        id: 'goal-command',
        type: 'user_text',
        content: '/goal ship the smoke test',
      },
      {
        id: 'goal-output',
        type: 'goal_event',
        action: 'created',
        objective: 'ship the smoke test',
      },
      {
        id: 'goal-complete',
        type: 'goal_event',
        action: 'completed',
        message: 'Goal marked complete.',
      },
    ])
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.activeGoal).toMatchObject({
      action: 'completed',
      status: 'complete',
      objective: 'ship the smoke test',
    })
  })

  it('reloads history when the reply that was running at connect time ends', async () => {
    useChatStore.getState().connectToSession(TEST_SESSION_ID)
    await vi.waitFor(() => expect(sessionsApi.getTranscript).toHaveBeenCalledTimes(1))
    sendSnapshot(mirrorState({ turn: { phase: 'running', startedAt: 1, activity: 'streaming' } }))
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_start', blockType: 'text' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_delta', text: 'tail of the reply' })
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(transcriptOf([
      { id: 'u1', type: 'user_text', content: 'question', transcriptMessageId: 'u1', timestamp: 1 },
      { id: 'a1:0', type: 'assistant_text', content: 'whole reply, tail of the reply', transcriptMessageId: 'a1', timestamp: 2 },
    ]))

    sendPatch(2, { turn: { phase: 'idle' } })

    await vi.waitFor(() => expect(sessionsApi.getTranscript).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { id: 'u1', content: 'question' },
      { id: 'a1:0', content: 'whole reply, tail of the reply' },
    ]))

    sendPatch(3, { turn: { phase: 'running', startedAt: 5, activity: 'thinking' } })
    sendPatch(4, { turn: { phase: 'idle' } })
    await Promise.resolve()
    expect(sessionsApi.getTranscript).toHaveBeenCalledTimes(2)
  })

  it('reloads history after the connection drops and comes back', async () => {
    useChatStore.getState().connectToSession(TEST_SESSION_ID)
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'connected', sessionId: TEST_SESSION_ID })
    sendSnapshot(mirrorState({ version: 3 }))
    await vi.waitFor(() => expect(sessionsApi.getTranscript).toHaveBeenCalledTimes(1))
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(transcriptOf([
      { id: 'u1', type: 'user_text', content: 'sent during the gap', transcriptMessageId: 'u1', timestamp: 1 },
    ]))

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'connected', sessionId: TEST_SESSION_ID })
    sendPatch(9, { title: { text: 'stale patch', source: 'custom' } })
    sendSnapshot(mirrorState({ version: 8 }))

    await vi.waitFor(() => expect(sessionsApi.getTranscript).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { id: 'u1', content: 'sent during the gap' },
    ]))
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.mirror?.version).toBe(8)
  })

  it('restores messages, goal, background tasks and todos from a session transcript', async () => {
    const todos = [{ content: 'Write the summary', status: 'in_progress', activeForm: 'Writing the summary' }]
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(transcriptOf([
      { id: 'u1', type: 'user_text', content: 'Review the app', transcriptMessageId: 'u1', timestamp: 1 },
      {
        id: 'a1:0',
        type: 'tool_use',
        toolName: 'Agent',
        toolUseId: 'agent-tool-1',
        input: { description: 'Review app', prompt: 'Review the app', run_in_background: true },
        timestamp: 2,
      },
      { id: 'g1', type: 'goal_event', action: 'created', status: 'active', objective: 'ship it', timestamp: 3 },
      { id: 'a2:0', type: 'assistant_text', content: 'Started the review.', transcriptMessageId: 'a2', timestamp: 4 },
    ], {
      agentNotifications: {
        'agent-tool-1': {
          taskId: 'agent-task-1',
          toolUseId: 'agent-tool-1',
          status: 'completed',
          summary: 'Review finished',
        },
      },
      lastTodos: todos,
    }))
    cliTaskStoreSnapshot.sessionId = TEST_SESSION_ID
    cliTaskStoreSnapshot.tasks = []
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ messages: [] }),
      },
    })

    await useChatStore.getState().loadHistory(TEST_SESSION_ID)

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(sessionsApi.getTranscript).toHaveBeenCalledWith(TEST_SESSION_ID)
    expect(session?.messages).toMatchObject([
      { id: 'u1', type: 'user_text', content: 'Review the app' },
      { id: 'a1:0', type: 'tool_use', toolUseId: 'agent-tool-1' },
      { id: 'g1', type: 'goal_event', action: 'created' },
      { id: 'a2:0', type: 'assistant_text', content: 'Started the review.' },
      {
        id: 'background-task-agent-task-1',
        type: 'background_task',
        task: { taskId: 'agent-task-1', status: 'completed', summary: 'Review finished' },
      },
    ])
    expect(session?.activeGoal).toMatchObject({ status: 'active', objective: 'ship it' })
    expect(session?.agentTaskNotifications['agent-tool-1']).toMatchObject({ status: 'completed' })
    expect(session?.backgroundAgentTasks?.['agent-task-1']).toMatchObject({
      toolUseId: 'agent-tool-1',
      status: 'completed',
      summary: 'Review finished',
    })
    expect(setTasksFromTodosMock).toHaveBeenCalledWith(todos, TEST_SESSION_ID)
  })

  it('uses transcript terminal events to repair stale live goal and background task state', async () => {
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(
      transcriptOf([
        { id: 'goal-command', type: 'user_text', content: '/goal ship the smoke test', timestamp: 1775433600000 },
        {
          id: 'goal-output',
          type: 'goal_event',
          action: 'created',
          status: 'active',
          objective: 'ship the smoke test',
          message: 'Goal set: ship the smoke test',
          timestamp: 1775433601000,
        },
        { id: 'goal-complete', type: 'goal_event', action: 'completed', message: 'Goal marked complete.', timestamp: 1775433602000 },
      ], {
        agentNotifications: {
          'agent-tool-1': {
            taskId: 'agent-task-1',
            toolUseId: 'agent-tool-1',
            status: 'completed',
            summary: 'Agent completed',
            timestamp: '2026-04-06T00:00:03.000Z',
          },
        },
      }),
    )

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          messages: [{ id: 'visible-message', type: 'assistant_text', content: 'already rendered', timestamp: 1 }],
          activeGoal: {
            action: 'created',
            status: 'active',
            objective: 'ship the smoke test',
            updatedAt: 1,
          },
          backgroundAgentTasks: {
            'agent-tool-1': {
              taskId: 'agent-tool-1',
              toolUseId: 'agent-tool-1',
              status: 'running',
              taskType: 'local_agent',
              description: 'Review app',
              startedAt: 1,
              updatedAt: 2,
            },
          },
        }),
      },
    })

    await useChatStore.getState().loadHistory(TEST_SESSION_ID)

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(session?.messages).toMatchObject([
      { id: 'visible-message', type: 'assistant_text', content: 'already rendered' },
      { id: 'goal-command', type: 'user_text' },
      { id: 'goal-output', type: 'goal_event', action: 'created' },
      {
        id: 'goal-complete',
        type: 'goal_event',
        action: 'completed',
        message: 'Goal marked complete.',
      },
    ])
    expect(session?.activeGoal).toMatchObject({
      action: 'completed',
      status: 'complete',
      objective: 'ship the smoke test',
    })
    expect(session?.backgroundAgentTasks?.['agent-tool-1']).toBeUndefined()
    expect(session?.backgroundAgentTasks?.['agent-task-1']).toMatchObject({
      taskId: 'agent-task-1',
      toolUseId: 'agent-tool-1',
      status: 'completed',
      description: 'Review app',
      summary: 'Agent completed',
    })
  })

  it('tags live assistant text with the id the CLI gives the message', () => {
    vi.useFakeTimers()
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession() } })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_start', blockType: 'text' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_delta', text: 'live answer' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'message_id', id: 'cli-assistant-1' })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'assistant_text', content: 'live answer', transcriptMessageId: 'cli-assistant-1' },
    ])
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('drops what a retried reply already streamed and keeps the earlier turn', () => {
    vi.useFakeTimers()
    const earlier: UIMessage[] = [
      { id: 'u1', type: 'user_text', content: 'do it', timestamp: 1 },
      { id: 'a1', type: 'assistant_text', content: 'Reading the file.', transcriptMessageId: 'cli-a1', timestamp: 2 },
      { id: 't1', type: 'tool_use', toolName: 'Read', toolUseId: 'toolu_read', input: {}, timestamp: 3 },
      { id: 'r1', type: 'tool_result', toolUseId: 'toolu_read', content: 'file', isError: false, timestamp: 4 },
    ]
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ messages: earlier, chatState: 'streaming' }) } })
    const send = (msg: Parameters<ReturnType<typeof useChatStore.getState>['handleServerMessage']>[1]) =>
      useChatStore.getState().handleServerMessage(TEST_SESSION_ID, msg)

    send({ type: 'thinking', text: 'planning' })
    send({ type: 'content_start', blockType: 'text' })
    send({ type: 'content_delta', text: 'Now I write' })
    send({ type: 'message_id', id: 'cli-a2' })
    send({ type: 'content_start', blockType: 'tool_use', toolName: 'Write', toolUseId: 'toolu_write' })
    send({ type: 'content_delta', toolInput: '{"file_pa' })
    send({ type: 'content_start', blockType: 'tool_use', toolName: 'Grep', toolUseId: 'toolu_sub', parentToolUseId: 'toolu_agent' })
    send({ type: 'tool_use_complete', toolName: 'Grep', toolUseId: 'toolu_sub', input: { pattern: 'x' }, parentToolUseId: 'toolu_agent' })
    send({ type: 'content_start', blockType: 'text' })
    send({ type: 'content_delta', text: 'half a sen' })
    send({ type: 'content_start', blockType: 'tool_use', toolName: 'Edit', toolUseId: 'toolu_edit' })
    send({ type: 'content_delta', toolInput: '{"old_str' })
    vi.runOnlyPendingTimers()
    send({ type: 'thinking', text: 'checking again' })
    vi.runOnlyPendingTimers()
    send({ type: 'content_delta', text: 'and then' })
    vi.runOnlyPendingTimers()
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]).toMatchObject({
      activeToolUseId: 'toolu_edit',
      activeToolName: 'Edit',
      activeThinkingId: expect.any(String),
      streamingText: 'and then',
      streamingToolInput: '{"old_str',
    })

    send({ type: 'reply_retracted' })
    vi.runOnlyPendingTimers()

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]!
    expect(session.messages).toEqual([
      ...earlier,
      expect.objectContaining({ type: 'tool_use', toolUseId: 'toolu_sub', parentToolUseId: 'toolu_agent' }),
    ])
    expect(session).toMatchObject({
      chatState: 'thinking',
      streamingText: '',
      streamingToolInput: '',
      activeToolUseId: null,
      activeToolName: null,
      activeThinkingId: null,
    })
    vi.useRealTimers()
  })

  it('builds on history and keeps only live messages history does not have yet', async () => {
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(transcriptOf([
      { id: 'u1', type: 'user_text', content: 'prompt', transcriptMessageId: 'u1', timestamp: 1 },
      { id: 'a1:0', type: 'assistant_text', content: 'first answer', transcriptMessageId: 'a1', timestamp: 2 },
    ]))
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          messages: [
            { id: 'live-user', type: 'user_text', content: 'prompt', transcriptMessageId: 'u1', timestamp: 1 },
            { id: 'live-answer', type: 'assistant_text', content: 'first answer', transcriptMessageId: 'a1', timestamp: 2 },
            { id: 'live-tool', type: 'tool_use', toolName: 'Read', toolUseId: 'tool-1', input: {}, timestamp: 3 },
          ],
        }),
      },
    })

    await useChatStore.getState().loadHistory(TEST_SESSION_ID)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { id: 'u1', transcriptMessageId: 'u1' },
      { id: 'a1:0', transcriptMessageId: 'a1' },
      { id: 'live-tool', toolUseId: 'tool-1' },
    ])
  })

  it('sends a message from a page served over plain http, where randomUUID is missing', () => {
    const getRandomValues = globalThis.crypto.getRandomValues.bind(globalThis.crypto)
    vi.stubGlobal('crypto', { getRandomValues })
    try {
      useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
      useChatStore.getState().sendMessage(TEST_SESSION_ID, 'from phone')
    } finally {
      vi.unstubAllGlobals()
    }

    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, expect.objectContaining({
      type: 'user_message',
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      content: 'from phone',
    }))
  })

  it('shows a prompt sent from another client once, and not the echo of its own', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
    useChatStore.getState().sendMessage(TEST_SESSION_ID, 'from desktop')
    const ownId = (useChatStore.getState().sessions[TEST_SESSION_ID]?.messages[0] as Extract<UIMessage, { type: 'user_text' }>).transcriptMessageId

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id: ownId!, content: 'from desktop' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id: 'phone-1', content: 'from phone' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id: 'phone-1', content: 'from phone' })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages.filter((message) => message.type === 'user_text')).toMatchObject([
      { content: 'from desktop', transcriptMessageId: ownId },
      { content: 'from phone', transcriptMessageId: 'phone-1' },
    ])
  })

  it('sends a message into a running turn without touching it and keeps no bubble', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          chatState: 'streaming',
          streamingText: 'partial reply',
          messages: [{ id: 'm1', type: 'user_text', content: 'first', timestamp: 1 }],
        }),
      },
    })

    useChatStore.getState().sendMessage(TEST_SESSION_ID, 'second')

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]!
    expect(session.chatState).toBe('streaming')
    expect(session.streamingText).toBe('partial reply')
    expect(session.messages).toHaveLength(1)
    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, expect.objectContaining({
      type: 'user_message',
      content: 'second',
      id: expect.any(String),
    }))
  })

  it('leaves the title and the finished task list alone when a message waits for the running turn', () => {
    sessionStoreSnapshot.sessions = [{
      id: TEST_SESSION_ID,
      title: 'New Session',
      createdAt: '2026-11-06T00:00:00Z',
      modifiedAt: '2026-11-06T00:00:00Z',
      messageCount: 0,
      projectPath: '/repo',
      workDir: '/repo',
      workDirExists: true,
    }]
    cliTaskStoreSnapshot.sessionId = TEST_SESSION_ID
    cliTaskStoreSnapshot.tasks = [{ id: '1', subject: 'Done', status: 'completed' }]
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }) } })

    useChatStore.getState().sendMessage(TEST_SESSION_ID, 'Rename the module next')

    expect(updateSessionTitleMock).not.toHaveBeenCalled()
    expect(updateTabTitleMock).not.toHaveBeenCalled()
    expect(resetCompletedTasksMock).not.toHaveBeenCalled()
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]!.messages).toHaveLength(0)
  })

  it('shows a slash command sent during a running turn right away', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }) } })

    useChatStore.getState().sendMessage(TEST_SESSION_ID, '/compact')

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]!.messages).toMatchObject([
      { type: 'user_text', content: '/compact' },
    ])
  })

  it('sends to a team member during its running turn instead of queueing', () => {
    getMemberBySessionIdMock.mockReturnValue({ agentId: 'reviewer@team', role: 'reviewer', status: 'running' })
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }) } })

    useChatStore.getState().sendMessage(TEST_SESSION_ID, 'also check the tests')

    expect(sendMessageToMemberMock).toHaveBeenCalledWith(TEST_SESSION_ID, 'also check the tests')
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]!.messages).toMatchObject([
      { type: 'user_text', content: 'also check the tests', pending: true },
    ])
  })

  it('sends a command shown as a chip like a typed command, with an empty bubble and the title it is given', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }) } })

    useChatStore.getState().sendMessage(TEST_SESSION_ID, '/slides /repo/dc_artifacts/grove', [], {
      displayContent: '',
      displayAttachments: [{ type: 'artifact', name: 'Slides · Grove' }],
      title: 'Slides · Grove',
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]!.messages).toMatchObject([
      { type: 'user_text', content: '', modelContent: '/slides /repo/dc_artifacts/grove', attachments: [{ type: 'artifact', name: 'Slides · Grove' }] },
    ])
    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, expect.objectContaining({
      type: 'user_message',
      content: '/slides /repo/dc_artifacts/grove',
      title: 'Slides · Grove',
    }))
  })

  it('treats the session as idle when the server says so, even if the local state still streams', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
    sendSnapshot(mirrorState({ turn: { phase: 'idle' } }))
    useChatStore.setState((state) => ({
      sessions: { ...state.sessions, [TEST_SESSION_ID]: { ...state.sessions[TEST_SESSION_ID]!, chatState: 'streaming' } },
    }))

    useChatStore.getState().sendMessage(TEST_SESSION_ID, 'next step')

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]!
    expect(session.messages).toMatchObject([{ type: 'user_text', content: 'next step' }])
    expect(session.chatState).toBe('thinking')
  })

  it('removes the optimistic bubble of a message the server queued, and appends it when the turn starts it', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
    sendSnapshot(mirrorState({ version: 1 }))
    useChatStore.getState().sendMessage(TEST_SESSION_ID, 'later')
    const bubble = useChatStore.getState().sessions[TEST_SESSION_ID]!.messages[0] as Extract<UIMessage, { type: 'user_text' }>
    const id = bubble.transcriptMessageId!

    sendPatch(2, { queuedMessages: [{ id, content: 'later', attachmentCount: 0, createdAt: 1 }] })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]!.messages).toHaveLength(0)

    sendPatch(3, { queuedMessages: [] })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id, content: 'later' })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]!.messages).toMatchObject([
      { type: 'user_text', content: 'later', transcriptMessageId: id },
    ])
  })

  it('sends withdraw and send-now requests for the session', () => {
    useChatStore.getState().cancelQueuedMessage(TEST_SESSION_ID, 'q1')
    useChatStore.getState().sendQueuedNow(TEST_SESSION_ID)

    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, { type: 'cancel_queued_message', id: 'q1' })
    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, { type: 'send_queued_now' })
  })

  it('does not duplicate a hydrated assistant reply when live output replays after reconnect', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          messages: [
            {
              id: 'live-user',
              type: 'user_text',
              content: 'live prompt',
              transcriptMessageId: 'transcript-user-1',
              timestamp: 1,
            },
            {
              id: 'live-assistant',
              type: 'assistant_text',
              content: 'live answer',
              transcriptMessageId: 'transcript-assistant-1',
              timestamp: 2,
            },
          ],
          streamingText: 'live answer',
          chatState: 'streaming',
        }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 2 },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        id: 'live-user',
        type: 'user_text',
        transcriptMessageId: 'transcript-user-1',
      },
      {
        id: 'live-assistant',
        type: 'assistant_text',
        content: 'live answer',
        transcriptMessageId: 'transcript-assistant-1',
      },
    ])
    expect(notifyDesktopMock).not.toHaveBeenCalled()
  })

  it('keeps workspace reference chips visible while sending CLI attachment paths', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().sendMessage(
      TEST_SESSION_ID,
      'Referenced workspace context:\n@"src/App.tsx:L4":\nComment: tighten this\n```tsx\nconst value = 1\n```',
      [{
        type: 'file',
        name: 'App.tsx',
        path: '/repo/src/App.tsx',
        lineStart: 4,
        lineEnd: 4,
        note: 'tighten this',
        quote: 'const value = 1',
      }],
      {
        displayContent: '改这里',
        displayAttachments: [{
          type: 'file',
          name: 'App.tsx',
          path: 'src/App.tsx',
          lineStart: 4,
          lineEnd: 4,
          note: 'tighten this',
          quote: 'const value = 1',
        }],
      },
    )

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'user_text',
        content: '改这里',
        modelContent: '@"/repo/src/App.tsx#L4" Referenced workspace context:\n@"src/App.tsx:L4":\nComment: tighten this\n```tsx\nconst value = 1\n```',
        attachments: [{
          type: 'file',
          name: 'App.tsx',
          path: 'src/App.tsx',
          lineStart: 4,
          lineEnd: 4,
          note: 'tighten this',
          quote: 'const value = 1',
        }],
      },
    ])
    expect(sendMock).toHaveBeenCalledWith(
      TEST_SESSION_ID,
      {
        type: 'user_message',
        content: 'Referenced workspace context:\n@"src/App.tsx:L4":\nComment: tighten this\n```tsx\nconst value = 1\n```',
        attachments: [{
          type: 'file',
          name: 'App.tsx',
          path: '/repo/src/App.tsx',
          lineStart: 4,
          lineEnd: 4,
          note: 'tighten this',
          quote: 'const value = 1',
        }],
        id: expect.any(String),
      },
    )
  })

  it('writes a selection line range into modelContent, the text a rewind compares', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().sendMessage(
      TEST_SESSION_ID,
      '',
      [{ type: 'file', name: 'App.tsx', path: '/repo/src/App.tsx', lineStart: 10, lineEnd: 12 }],
      { displayContent: '这些行为什么没节流', displayAttachments: [{ type: 'file', name: 'App.tsx', path: 'src/App.tsx', lineStart: 10, lineEnd: 12 }] },
    )

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([{
      type: 'user_text',
      content: '这些行为什么没节流',
      modelContent: '@"/repo/src/App.tsx#L10-12" Please analyze the attached files.',
    }])
  })

  it('stores server-materialized attachment prefixes for rewind matching', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().sendMessage(
      TEST_SESSION_ID,
      '记一下这个文件讲了什么东西。',
      [{ type: 'file', name: 'conditions.py', path: '/repo/backend/conditions.py' }],
      {
        displayContent: '记一下这个文件讲了什么东西。',
        displayAttachments: [{ type: 'file', name: 'conditions.py', path: 'backend/conditions.py' }],
      },
    )

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'user_text',
        content: '记一下这个文件讲了什么东西。',
        modelContent: '@"/repo/backend/conditions.py" 记一下这个文件讲了什么东西。',
        attachments: [{
          type: 'file',
          name: 'conditions.py',
          path: 'backend/conditions.py',
        }],
      },
    ])
  })

  it('hydrates TodoWrite history into the currently tracked task store only', async () => {
    const todos = [{ content: 'Session task', status: 'in_progress' }]
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(transcriptOf([], { lastTodos: todos }))
    cliTaskStoreSnapshot.sessionId = TEST_SESSION_ID
    cliTaskStoreSnapshot.tasks = []

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ messages: [] }),
      },
    })

    await useChatStore.getState().loadHistory(TEST_SESSION_ID)

    expect(setTasksFromTodosMock).toHaveBeenCalledWith(todos, TEST_SESSION_ID)
  })

  it('marks history task completion dismissed when the user already continued', async () => {
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(
      transcriptOf([], { hasMessagesAfterTaskCompletion: true }),
    )

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ messages: [] }),
      },
    })

    await useChatStore.getState().loadHistory(TEST_SESSION_ID)

    expect(setTasksFromTodosMock).toHaveBeenCalledWith([], TEST_SESSION_ID)
    expect(markCompletedAndDismissedMock).toHaveBeenCalledWith(TEST_SESSION_ID)
  })

  it('reloads history task state for the requested session', async () => {
    const todos = [{ content: 'Reloaded task', status: 'pending' }]
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(transcriptOf([], { lastTodos: todos }))

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ messages: [{ id: 'old', type: 'assistant_text', content: 'old', timestamp: 1 }] }),
      },
    })

    await useChatStore.getState().reloadHistory(TEST_SESSION_ID)

    expect(setTasksFromTodosMock).toHaveBeenCalledWith(todos, TEST_SESSION_ID)
  })

  it('clears reloaded task state after completed history is followed by a user turn', async () => {
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(
      transcriptOf([], { hasMessagesAfterTaskCompletion: true }),
    )

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ messages: [{ id: 'old', type: 'assistant_text', content: 'old', timestamp: 1 }] }),
      },
    })

    await useChatStore.getState().reloadHistory(TEST_SESSION_ID)

    expect(setTasksFromTodosMock).toHaveBeenCalledWith([], TEST_SESSION_ID)
    expect(markCompletedAndDismissedMock).toHaveBeenCalledWith(TEST_SESSION_ID)
  })

  it('keeps parent tool linkage for live tool events', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [{ name: 'old-command', description: 'Old command' }],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'tool_use_complete',
      toolName: 'Read',
      toolUseId: 'tool-1',
      input: { file_path: 'src/App.tsx' },
      parentToolUseId: 'agent-1',
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'tool_result',
      toolUseId: 'tool-1',
      content: 'ok',
      isError: false,
      parentToolUseId: 'agent-1',
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'tool_use',
        toolUseId: 'tool-1',
        parentToolUseId: 'agent-1',
      },
      {
        type: 'tool_result',
        toolUseId: 'tool-1',
        parentToolUseId: 'agent-1',
      },
    ])
  })

  it('keeps the content_start parent when tool_use_complete omits it', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession(),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_start',
      blockType: 'tool_use',
      toolName: 'Read',
      toolUseId: 'tool-1',
      parentToolUseId: 'agent-1',
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'tool_use_complete',
      toolName: 'Read',
      toolUseId: 'tool-1',
      input: { file_path: 'src/App.tsx' },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'tool_result',
      toolUseId: 'tool-1',
      content: 'ok',
      isError: false,
      parentToolUseId: 'agent-1',
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'tool_use',
        toolUseId: 'tool-1',
        parentToolUseId: 'agent-1',
      },
      {
        type: 'tool_result',
        toolUseId: 'tool-1',
        parentToolUseId: 'agent-1',
      },
    ])
  })

  it('renders a pending tool call as soon as the tool stream starts', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession(),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_start',
      blockType: 'tool_use',
      toolName: 'Write',
      toolUseId: 'write-1',
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'tool_use',
        toolName: 'Write',
        toolUseId: 'write-1',
        input: {},
        isPending: true,
      },
    ])

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      toolInput: '{"file_path":"/private/tmp/ai-code-novel.md","content":"第一章',
    })
    vi.advanceTimersByTime(60)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'tool_use',
        toolName: 'Write',
        toolUseId: 'write-1',
        input: { file_path: '/private/tmp/ai-code-novel.md' },
        isPending: true,
        partialInput: '{"file_path":"/private/tmp/ai-code-novel.md","content":"第一章',
      },
    ])

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'tool_use_complete',
      toolName: 'Write',
      toolUseId: 'write-1',
      input: {
        file_path: '/private/tmp/ai-code-novel.md',
        content: '第一章\n正文',
      },
    })

    const messages = useChatStore.getState().sessions[TEST_SESSION_ID]?.messages ?? []
    const toolMessages = messages.filter((message) => message.type === 'tool_use')
    expect(toolMessages).toHaveLength(1)
    expect(toolMessages[0]).toMatchObject({
      type: 'tool_use',
      toolName: 'Write',
      toolUseId: 'write-1',
      input: {
        file_path: '/private/tmp/ai-code-novel.md',
        content: '第一章\n正文',
      },
      isPending: false,
    })
    expect(toolMessages[0]).not.toHaveProperty('partialInput')

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('batches streaming tool input deltas before updating the pending card', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession(),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_start',
      blockType: 'tool_use',
      toolName: 'Write',
      toolUseId: 'write-1',
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      toolInput: '{"file_path":"/private/tmp/story.md","content":"第一',
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      toolInput: '章\\n第二段',
    })

    const beforeFlush = useChatStore.getState().sessions[TEST_SESSION_ID]?.messages[0]
    expect(beforeFlush).toMatchObject({
      type: 'tool_use',
      isPending: true,
      input: {},
      partialInput: '',
    })

    vi.advanceTimersByTime(60)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages[0]).toMatchObject({
      type: 'tool_use',
      input: { file_path: '/private/tmp/story.md' },
      partialInput: '{"file_path":"/private/tmp/story.md","content":"第一章\\n第二段',
    })

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('refreshes merged slash commands when a live CLI update omits project commands', async () => {
    const cliCommand = { name: 'builtin-help', description: 'Built-in command' }
    const projectCommand = { name: 'project-probe', description: 'Project custom command' }

    vi.mocked(sessionsApi.getSlashCommands).mockClear()
    vi.mocked(sessionsApi.getSlashCommands).mockResolvedValueOnce({
      commands: [cliCommand, projectCommand],
    })

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          slashCommands: [projectCommand],
        }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'system_notification',
      subtype: 'slash_commands',
      data: [cliCommand],
    })

    await Promise.resolve()

    expect(sessionsApi.getSlashCommands).toHaveBeenCalledTimes(1)
    expect(sessionsApi.getSlashCommands).toHaveBeenCalledWith(TEST_SESSION_ID)
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.slashCommands).toEqual([
      cliCommand,
      projectCommand,
    ])
  })

  it('syncs live TodoWrite tool input into the task store for that session', () => {
    const todos = [{ content: 'Live todo', status: 'in_progress' }]
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'tool_executing' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'tool_use_complete',
      toolName: 'TodoWrite',
      toolUseId: 'todo-live',
      input: { todos },
    })

    expect(setTasksFromTodosMock).toHaveBeenCalledWith(todos, TEST_SESSION_ID)
  })

  it('shows the progress of a background task running in this turn above the input', () => {
    useChatStore.getState().connectToSession(TEST_SESSION_ID)
    sendSnapshot(mirrorState({
      turn: { phase: 'running', startedAt: 100, activity: 'thinking' },
      backgroundTasks: [
        { taskId: 'old', status: 'running', description: 'Old task', startedAt: 10, updatedAt: 50 },
      ],
    }))
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.statusVerb).toBe('')

    sendPatch(2, {
      turn: { phase: 'running', startedAt: 100, activity: 'tool' },
      backgroundTasks: [
        { taskId: 'old', status: 'running', description: 'Old task', startedAt: 10, updatedAt: 50 },
        { taskId: 'new', status: 'running', description: 'Indexing files', startedAt: 110, updatedAt: 120 },
      ],
    })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.statusVerb).toBe('Indexing files')

    sendPatch(3, { turn: { phase: 'running', startedAt: 100, activity: 'streaming' } })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.statusVerb).toBe('')

    sendPatch(4, {
      turn: { phase: 'running', startedAt: 100, activity: 'tool' },
      backgroundTasks: [
        { taskId: 'new', status: 'completed', description: 'Indexing files', startedAt: 110, updatedAt: 130 },
      ],
    })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.statusVerb).toBe('')
  })

  it('moves a selection saved on this device to the server once, before prewarming', () => {
    useSessionRuntimeStore.getState().setSelection(TEST_SESSION_ID, {
      providerId: 'provider-1',
      modelId: 'kimi-k2.6',
    })

    useChatStore.getState().connectToSession(TEST_SESSION_ID)
    expect(sendMock).not.toHaveBeenCalled()
    sendSnapshot(mirrorState({ version: 1 }))

    expect(sendMock.mock.calls).toEqual([
      [TEST_SESSION_ID, { type: 'set_runtime_config', providerId: 'provider-1', modelId: 'kimi-k2.6' }],
      [TEST_SESSION_ID, { type: 'prewarm_session' }],
    ])
    expect(useSessionRuntimeStore.getState().selections[TEST_SESSION_ID]).toBeUndefined()
  })

  it('drops a local selection when the server already has one for the session', () => {
    useSessionRuntimeStore.getState().setSelection(TEST_SESSION_ID, {
      providerId: 'provider-1',
      modelId: 'kimi-k2.6',
    })

    useChatStore.getState().connectToSession(TEST_SESSION_ID)
    sendSnapshot(mirrorState({ runtime: { desired: { providerId: 'provider-2', modelId: 'glm-5' }, effective: null } }))

    expect(sendMock).not.toHaveBeenCalledWith(TEST_SESSION_ID, expect.objectContaining({ type: 'set_runtime_config' }))
    expect(useSessionRuntimeStore.getState().selections[TEST_SESSION_ID]).toBeUndefined()
    expect(sessionRuntimeSelection(useChatStore.getState().sessions[TEST_SESSION_ID])).toEqual({
      providerId: 'provider-2',
      modelId: 'glm-5',
    })
  })

  it('prewarms regular desktop sessions once the first snapshot arrives', () => {
    useChatStore.getState().connectToSession(TEST_SESSION_ID)
    sendSnapshot(mirrorState())
    sendSnapshot(mirrorState({ version: 2 }))

    expect(sendMock.mock.calls.filter(([, message]) => message.type === 'prewarm_session')).toHaveLength(1)
  })

  it('connects a session without prewarming it when asked to', () => {
    useChatStore.getState().connectToSession(TEST_SESSION_ID, { prewarm: false })
    sendSnapshot(mirrorState())

    expect(sendMock).not.toHaveBeenCalledWith(TEST_SESSION_ID, { type: 'prewarm_session' })
  })

  it('prewarms a session on request, once its snapshot has arrived or right away when it already has', () => {
    useChatStore.getState().connectToSession(TEST_SESSION_ID, { prewarm: false })
    useChatStore.getState().prewarmSession(TEST_SESSION_ID)
    expect(sendMock).not.toHaveBeenCalledWith(TEST_SESSION_ID, { type: 'prewarm_session' })

    sendSnapshot(mirrorState())
    expect(sendMock.mock.calls.filter(([, message]) => message.type === 'prewarm_session')).toHaveLength(1)

    useChatStore.getState().prewarmSession(TEST_SESSION_ID)
    expect(sendMock.mock.calls.filter(([, message]) => message.type === 'prewarm_session')).toHaveLength(2)
  })

  it('does not prewarm team member sessions', () => {
    getMemberBySessionIdMock.mockReturnValue({
      agentId: 'reviewer@test-team',
      role: 'reviewer',
      status: 'running',
    })

    useChatStore.getState().connectToSession(TEST_SESSION_ID)
    sendSnapshot(mirrorState())

    expect(sendMock).not.toHaveBeenCalledWith(TEST_SESSION_ID, {
      type: 'prewarm_session',
    })
  })

  it('does not prewarm synthetic app tabs', () => {
    useChatStore.getState().connectToSession('__settings__')
    sendSnapshot(mirrorState({ id: '__settings__' }), '__settings__')

    expect(sendMock).not.toHaveBeenCalledWith('__settings__', {
      type: 'prewarm_session',
    })
  })

  it('sends explicit runtime overrides over websocket', () => {
    useChatStore.getState().setSessionRuntime(TEST_SESSION_ID, {
      providerId: null,
      modelId: 'claude-opus-4-7',
    })

    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, {
      type: 'set_runtime_config',
      providerId: null,
      modelId: 'claude-opus-4-7',
    })
  })

  it('carries the per-session effort in runtime overrides and on reconnect', () => {
    useChatStore.getState().setSessionRuntime(TEST_SESSION_ID, {
      providerId: 'provider-1',
      modelId: 'kimi-k2.6',
      effort: 'high',
    })

    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, {
      type: 'set_runtime_config',
      providerId: 'provider-1',
      modelId: 'kimi-k2.6',
      effort: 'high',
    })

    sendMock.mockClear()
    useChatStore.getState().connectToSession(TEST_SESSION_ID)
    sendSnapshot(mirrorState({
      runtime: { desired: { providerId: 'provider-1', modelId: 'kimi-k2.6', effort: 'high' }, effective: null },
    }))

    expect(sendMock).not.toHaveBeenCalledWith(TEST_SESSION_ID, expect.objectContaining({ type: 'set_runtime_config' }))
  })

  it('keeps AskUserQuestion permission requests out of the message list while tracking the pending request', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [
            {
              id: 'ask-1',
              type: 'tool_use',
              toolName: 'AskUserQuestion',
              toolUseId: 'tool-ask-1',
              input: {
                questions: [
                  {
                    question: 'Should we persist data?',
                    options: [{ label: 'No' }, { label: 'Yes' }],
                  },
                ],
              },
              timestamp: 1,
            },
          ],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    sendSnapshot(mirrorState({
      turn: { phase: 'awaiting_permission', startedAt: 1 },
      pendingPermissions: [{
        requestId: 'perm-ask-1',
        toolName: 'AskUserQuestion',
        toolUseId: 'tool-ask-1',
        input: {
          questions: [
            {
              question: 'Should we persist data?',
              options: [{ label: 'No' }, { label: 'Yes' }],
            },
          ],
        },
      }],
    }))

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(session?.pendingPermission).toMatchObject({
      requestId: 'perm-ask-1',
      toolName: 'AskUserQuestion',
      toolUseId: 'tool-ask-1',
    })
    expect(session?.messages).toHaveLength(1)
    expect(session?.messages[0]).toMatchObject({
      type: 'tool_use',
      toolUseId: 'tool-ask-1',
    })
    expect(notifyDesktopMock).toHaveBeenCalledWith({
      dedupeKey: 'permission:perm-ask-1',
      cooldownScope: 'permission-prompt',
      requestAttention: true,
      title: 'DreamCoder 需要你的确认',
      body: 'AskUserQuestion 请求执行，正在等待允许。',
      target: { type: 'session', sessionId: TEST_SESSION_ID },
    })
  })

  it('keeps ChooseDesignTemplate permission requests out of the message list like AskUserQuestion', () => {
    const input = { candidates: [{ id: 'saas', reason: 'a landing page' }, { id: 'app-a', reason: 'an app' }] }
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [{ id: 'pick-1', type: 'tool_use', toolName: 'ChooseDesignTemplate', toolUseId: 'tool-pick-1', input, timestamp: 1 }],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    sendSnapshot(mirrorState({
      turn: { phase: 'awaiting_permission', startedAt: 1 },
      pendingPermissions: [{ requestId: 'perm-pick-1', toolName: 'ChooseDesignTemplate', toolUseId: 'tool-pick-1', input }],
    }))

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(session?.pendingPermission).toMatchObject({ requestId: 'perm-pick-1', toolName: 'ChooseDesignTemplate', toolUseId: 'tool-pick-1' })
    expect(session?.messages).toHaveLength(1)
    expect(session?.messages[0]).toMatchObject({ type: 'tool_use', toolUseId: 'tool-pick-1' })
  })

  it('sends permission mode updates to the active session only', () => {
    useChatStore.getState().setSessionPermissionMode('nonexistent-session', 'acceptEdits')
    expect(sendMock).not.toHaveBeenCalled()

    useChatStore.setState({
      sessions: {
        'session-1': {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })
    useChatStore.getState().setSessionPermissionMode('session-1', 'acceptEdits')

    expect(sendMock).toHaveBeenCalledWith('session-1', {
      type: 'set_permission_mode',
      mode: 'acceptEdits',
    })
  })

  it('stores terminal task notifications for agent tool cards', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'background_task',
      event: { taskId: 'agent-task-1', toolUseId: 'agent-tool-1', status: 'completed', summary: 'Agent "修复异常处理" completed', outputFile: '/tmp/agent-output.txt' },
      notification: {
        taskId: 'agent-task-1',
        toolUseId: 'agent-tool-1',
        status: 'completed',
        summary: 'Agent "修复异常处理" completed',
        result: '修复了异常处理并补充了回归覆盖。',
        outputFile: '/tmp/agent-output.txt',
      },
    })

    expect(
      useChatStore.getState().sessions[TEST_SESSION_ID]?.agentTaskNotifications[
        'agent-tool-1'
      ],
    ).toMatchObject({
      taskId: 'agent-task-1',
      toolUseId: 'agent-tool-1',
      status: 'completed',
      summary: 'Agent "修复异常处理" completed',
      result: '修复了异常处理并补充了回归覆盖。',
      outputFile: '/tmp/agent-output.txt',
    })
  })

  it('tracks background agent task lifecycle without duplicating transcript cards', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-06T00:00:01.000Z'))

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          chatState: 'tool_executing',
        }),
      },
    })

    vi.setSystemTime(new Date('2026-04-06T00:00:02.000Z'))

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'background_task',
      event: { taskId: 'agent-task-1', toolUseId: 'agent-tool-1', status: 'running', description: 'Verify the todo app', taskType: 'local_agent', prompt: 'Run E2E verification' },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.backgroundAgentTasks?.['agent-task-1']).toMatchObject({
      taskId: 'agent-task-1',
      toolUseId: 'agent-tool-1',
      status: 'running',
      description: 'Verify the todo app',
      taskType: 'local_agent',
      prompt: 'Run E2E verification',
    })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toHaveLength(0)

    vi.setSystemTime(new Date('2026-04-06T00:00:03.000Z'))

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'background_task',
      event: {
        taskId: 'agent-task-1',
        toolUseId: 'agent-tool-1',
        status: 'running',
        description: 'Verify the todo app',
        summary: 'Running Playwright checks',
        lastToolName: 'Bash',
        usage: { totalTokens: 1200, toolUses: 4, durationMs: 45000 },
      },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.backgroundAgentTasks?.['agent-task-1']).toMatchObject({
      status: 'running',
      summary: 'Running Playwright checks',
      lastToolName: 'Bash',
      usage: {
        totalTokens: 1200,
        toolUses: 4,
        durationMs: 45000,
      },
    })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toHaveLength(0)

    vi.setSystemTime(new Date('2026-04-06T00:00:04.000Z'))

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'background_task',
      event: {
        taskId: 'agent-task-1',
        toolUseId: 'agent-tool-1',
        status: 'completed',
        summary: 'Found and fixed localStorage corruption.',
        outputFile: '/tmp/agent-output.txt',
        usage: { totalTokens: 2400, toolUses: 9, durationMs: 120000 },
      },
      notification: {
        taskId: 'agent-task-1',
        toolUseId: 'agent-tool-1',
        status: 'completed',
        summary: 'Found and fixed localStorage corruption.',
        result: 'Root cause was a stale session cache entry.',
        outputFile: '/tmp/agent-output.txt',
        usage: { totalTokens: 2400, toolUses: 9, durationMs: 120000 },
      },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.backgroundAgentTasks?.['agent-task-1']).toMatchObject({
      status: 'completed',
      summary: 'Found and fixed localStorage corruption.',
      outputFile: '/tmp/agent-output.txt',
      usage: {
        totalTokens: 2400,
        toolUses: 9,
        durationMs: 120000,
      },
    })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.agentTaskNotifications['agent-tool-1']).toMatchObject({
      status: 'completed',
      summary: 'Found and fixed localStorage corruption.',
      result: 'Root cause was a stale session cache entry.',
      outputFile: '/tmp/agent-output.txt',
    })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toHaveLength(0)
    vi.useRealTimers()
  })

  it('keeps non-agent background tasks visible and updates the existing transcript card', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-06T00:00:01.000Z'))

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession(),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'background_task',
      event: { taskId: 'shell-task-1', toolUseId: 'shell-tool-1', status: 'running', description: 'Run desktop checks', taskType: 'local_bash' },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'background_task',
        task: {
          taskId: 'shell-task-1',
          toolUseId: 'shell-tool-1',
          status: 'running',
          taskType: 'local_bash',
          description: 'Run desktop checks',
        },
      },
    ])
    const insertedTaskTimestamp = useChatStore.getState().sessions[TEST_SESSION_ID]?.messages[0]?.timestamp

    vi.setSystemTime(new Date('2026-04-06T00:00:02.000Z'))

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'background_task',
      event: {
        taskId: 'shell-task-1',
        toolUseId: 'shell-tool-1',
        status: 'running',
        description: 'Run desktop checks',
        summary: 'Running Vitest',
        lastToolName: 'Bash',
        taskType: 'local_bash',
      },
    })

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(session?.messages).toHaveLength(1)
    expect(session?.messages[0]).toMatchObject({
      type: 'background_task',
      task: {
        taskId: 'shell-task-1',
        status: 'running',
        summary: 'Running Vitest',
        lastToolName: 'Bash',
      },
    })
    expect(session?.messages[0]?.timestamp).toBe(insertedTaskTimestamp)
    vi.useRealTimers()
  })

  it('marks a background shell task stopped when TaskStop returns before a task notification', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-19T13:34:19.000Z'))

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession(),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'background_task',
      event: { taskId: 'shell-task-1', toolUseId: 'shell-tool-1', status: 'running', description: 'Start tap proxy', taskType: 'local_bash' },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'tool_use_complete',
      toolName: 'TaskStop',
      toolUseId: 'task-stop-1',
      input: { task_id: 'shell-task-1' },
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'tool_result',
      toolUseId: 'task-stop-1',
      isError: false,
      content: JSON.stringify({
        message: 'Successfully stopped task: shell-task-1 (tap proxy)',
        task_id: 'shell-task-1',
        task_type: 'local_bash',
        command: 'tap proxy',
      }),
    })

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(session?.backgroundAgentTasks?.['shell-task-1']).toMatchObject({
      status: 'stopped',
      taskType: 'local_bash',
      description: 'tap proxy',
    })
    expect(session?.messages.find((message) => message.type === 'background_task')).toMatchObject({
      type: 'background_task',
      task: {
        taskId: 'shell-task-1',
        status: 'stopped',
        taskType: 'local_bash',
        description: 'tap proxy',
      },
    })

    vi.useRealTimers()
  })

  it('removes stale agent task transcript cards by matching tool use id', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          messages: [{
            id: 'background-task-old-agent-task',
            type: 'background_task',
            timestamp: 1,
            task: {
              taskId: 'old-agent-task',
              toolUseId: 'agent-tool-1',
              status: 'running',
              taskType: 'local_agent',
              startedAt: 1,
              updatedAt: 1,
            },
          }],
        }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'background_task',
      event: { taskId: 'new-agent-task', toolUseId: 'agent-tool-1', status: 'running', taskType: 'local_agent', description: 'Review app' },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toHaveLength(0)
  })

  it('clears local desktop chat state when the server confirms /clear', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [
            { id: 'u1', type: 'user_text', content: '/clear', timestamp: Date.now() },
            { id: 'a1', type: 'assistant_text', content: 'old context', timestamp: Date.now() },
          ],
          chatState: 'thinking',
          connectionState: 'connected',
          streamingText: 'pending',
          streamingToolInput: 'tool',
          activeToolUseId: 'tool-1',
          activeToolName: 'Read',
          activeThinkingId: 'thinking-1',
          pendingPermission: null,
          tokenUsage: { input_tokens: 12, output_tokens: 34 },
          statusVerb: 'Thinking',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      text: 'stale throttled delta',
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'system_notification',
      subtype: 'session_cleared',
      message: 'Conversation cleared',
    })

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(session?.messages).toEqual([])
    expect(session?.streamingText).toBe('')
    expect(session?.chatState).toBe('idle')
    expect(session?.tokenUsage).toEqual({ input_tokens: 0, output_tokens: 0 })
    expect(session?.slashCommands).toEqual([])
    expect(clearTasksMock).toHaveBeenCalledWith(TEST_SESSION_ID)

    vi.advanceTimersByTime(60)
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.streamingText).toBe('')
    vi.useRealTimers()
  })

  it('clears local message state for only the requested session', () => {
    useChatStore.setState({
      sessions: {
        'session-a': makeSession({
          messages: [{ id: 'a1', type: 'assistant_text', content: 'A old', timestamp: 1 }],
          streamingText: 'A pending',
        }),
        'session-b': makeSession({
          messages: [{ id: 'b1', type: 'assistant_text', content: 'B old', timestamp: 1 }],
          streamingText: 'B pending',
        }),
      },
    })

    useChatStore.getState().clearMessages('session-a')

    expect(useChatStore.getState().sessions['session-a']?.messages).toEqual([])
    expect(useChatStore.getState().sessions['session-a']?.streamingText).toBe('')
    expect(useChatStore.getState().sessions['session-b']?.messages).toMatchObject([
      { content: 'B old' },
    ])
  })

  it('renders compact boundary notifications as compact summary cards', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [
            { id: 'old-user', type: 'user_text', content: 'Build the billing import flow', timestamp: 1 },
            { id: 'old-assistant', type: 'assistant_text', content: 'Implemented the flow.', timestamp: 2 },
          ],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'transcript_item',
      item: { id: 'compact-boundary', type: 'compact_summary', title: 'Context compacted', phase: 'complete', trigger: 'auto', preTokens: 120000, timestamp: 3 },
    })

    const messages = useChatStore.getState().sessions[TEST_SESSION_ID]?.messages ?? []
    expect(messages).toHaveLength(3)
    expect(messages).toMatchObject([
      { id: 'old-user', type: 'user_text', content: 'Build the billing import flow' },
      { id: 'old-assistant', type: 'assistant_text', content: 'Implemented the flow.' },
      {
        type: 'compact_summary',
        title: 'Context compacted',
        trigger: 'auto',
        preTokens: 120000,
      },
    ])
  })

  it('attaches compact summary content to the latest compact card', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'compacting',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: 'Compacting conversation',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'transcript_item',
      item: { id: 'compact-boundary', type: 'compact_summary', title: 'Context compacted', phase: 'complete', trigger: 'manual', timestamp: 3 },
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'transcript_item',
      item: {
        id: 'compact-summary',
        type: 'compact_summary',
        title: 'Context compacted',
        phase: 'complete',
        summary: 'Implemented the billing report and verified export behavior.',
        timestamp: 4,
      },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.chatState).toBe('thinking')
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'compact_summary',
        trigger: 'manual',
        summary: 'Implemented the billing report and verified export behavior.',
      },
    ])
  })

  it('tracks compacting status as an active chat state', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [
            { id: 'old-user', type: 'user_text', content: 'old context', timestamp: 1 },
          ],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    sendSnapshot(mirrorState({ turn: { phase: 'running', startedAt: 1, activity: 'thinking' } }))
    sendPatch(2, { turn: { phase: 'running', startedAt: 1, activity: 'compacting' } })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.chatState).toBe('compacting')
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.statusVerb).toBe('Compacting conversation')
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        id: 'old-user',
        type: 'user_text',
        content: 'old context',
      },
      {
        type: 'compact_summary',
        phase: 'compacting',
      },
    ])
    expect(updateTabStatusMock).toHaveBeenLastCalledWith(TEST_SESSION_ID, 'running')
  })

  it('removes the transient compacting card when compaction is canceled', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [
            { id: 'old-user', type: 'user_text', content: 'old context', timestamp: 1 },
          ],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    sendSnapshot(mirrorState({ turn: { phase: 'running', startedAt: 1, activity: 'thinking' } }))
    sendPatch(2, { turn: { phase: 'running', startedAt: 1, activity: 'compacting' } })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'error',
      message: 'Compaction canceled.',
      code: 'aborted',
    })

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(session?.statusVerb).toBe('')
    expect(session?.messages).toMatchObject([
      {
        id: 'old-user',
        type: 'user_text',
        content: 'old context',
      },
      {
        type: 'error',
        message: 'Compaction canceled.',
      },
    ])
    expect(session?.messages.some((message) => message.type === 'compact_summary' && message.phase === 'compacting')).toBe(false)
    expect(updateTabStatusMock).toHaveBeenLastCalledWith(TEST_SESSION_ID, 'error')
  })

  it('removes the transient compacting card when compacting status ends without a boundary', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [
            { id: 'old-user', type: 'user_text', content: 'old context', timestamp: 1 },
          ],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    sendSnapshot(mirrorState({ turn: { phase: 'running', startedAt: 1, activity: 'thinking' } }))
    sendPatch(2, { turn: { phase: 'running', startedAt: 1, activity: 'compacting' } })
    sendPatch(3, { turn: { phase: 'running', startedAt: 1, activity: 'thinking' } })

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(session?.chatState).toBe('thinking')
    expect(session?.messages).toMatchObject([
      {
        id: 'old-user',
        type: 'user_text',
        content: 'old context',
      },
    ])
    expect(session?.messages.some((message) => message.type === 'compact_summary' && message.phase === 'compacting')).toBe(false)
    expect(updateTabStatusMock).toHaveBeenLastCalledWith(TEST_SESSION_ID, 'running')
  })

  it('tracks API retry status until the request finishes', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          messages: [],
          chatState: 'thinking',
          statusVerb: 'Thinking',
        }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'api_retry',
      attempt: 1,
      maxRetries: 10,
      retryDelayMs: 2500,
      errorStatus: 503,
      errorType: 'server_error',
    })

    const retryingSession = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(retryingSession?.chatState).toBe('thinking')
    expect(retryingSession?.statusVerb).toBe('')
    expect(retryingSession?.apiRetry).toMatchObject({
      attempt: 1,
      maxRetries: 10,
      retryDelayMs: 2500,
      errorStatus: 503,
      errorType: 'server_error',
    })
    expect(updateTabStatusMock).toHaveBeenLastCalledWith(TEST_SESSION_ID, 'running')

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 0 },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.apiRetry).toBeNull()
  })

  it('renders memory saved notifications as chat memory events', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          messages: [],
          chatState: 'idle',
        }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'transcript_item',
      item: {
        id: 'memory-1',
        type: 'memory_event',
        event: 'saved',
        files: [
          { path: '/Users/test/.claude/projects/example/memory/preferences.md', action: 'saved' },
          { path: '/Users/test/.claude/projects/example/memory/team/MEMORY.md', action: 'saved' },
        ],
        message: 'Saved 2 memories',
        teamCount: 1,
        timestamp: 1,
      },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'memory_event',
        event: 'saved',
        message: 'Saved 2 memories',
        teamCount: 1,
        files: [
          { path: '/Users/test/.claude/projects/example/memory/preferences.md', action: 'saved' },
          { path: '/Users/test/.claude/projects/example/memory/team/MEMORY.md', action: 'saved' },
        ],
      },
    ])
  })

  it('renders live goal notifications as visible goal events', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          messages: [],
          chatState: 'idle',
        }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'transcript_item',
      item: {
        id: 'goal-1',
        type: 'goal_event',
        action: 'created',
        status: 'active',
        objective: 'ship the smoke test',
        budget: '0 / 2,000 tokens',
        continuations: '0',
        message: 'Goal set: ship the smoke test',
        timestamp: 1,
      },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'goal_event',
        action: 'created',
        status: 'active',
        objective: 'ship the smoke test',
        budget: '0 / 2,000 tokens',
        continuations: '0',
      },
    ])
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.activeGoal).toMatchObject({
      action: 'created',
      status: 'active',
      objective: 'ship the smoke test',
      budget: '0 / 2,000 tokens',
      continuations: '0',
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'transcript_item',
      item: {
        id: 'goal-2',
        type: 'goal_event',
        action: 'created',
        status: 'active',
        objective: 'ship the replacement target',
        budget: '0 / unlimited tokens',
        continuations: '0',
        message: 'Goal set: ship the replacement target',
        timestamp: 2,
      },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.activeGoal).toMatchObject({
      action: 'created',
      status: 'active',
      objective: 'ship the replacement target',
      budget: '0 / unlimited tokens',
      continuations: '0',
    })
  })

  it('keeps the active goal panel state in sync with /goal lifecycle events', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({
          messages: [],
          activeGoal: {
            action: 'created',
            status: 'active',
            objective: 'ship the smoke test',
            budget: '0 / 2,000 tokens',
            continuations: '0',
            updatedAt: 1,
          },
        }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'transcript_item',
      item: { id: 'goal-3', type: 'goal_event', action: 'paused', status: 'paused', timestamp: 3 },
    })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.activeGoal).toMatchObject({
      action: 'paused',
      status: 'paused',
      objective: 'ship the smoke test',
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'transcript_item',
      item: { id: 'goal-4', type: 'goal_event', action: 'completed', message: 'Goal marked complete.', timestamp: 4 },
    })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.activeGoal).toMatchObject({
      action: 'completed',
      status: 'complete',
      objective: 'ship the smoke test',
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'transcript_item',
      item: { id: 'goal-5', type: 'goal_event', action: 'cleared', message: 'Goal cleared.', timestamp: 5 },
    })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.activeGoal).toBeNull()
  })

  it('flushes the previous assistant draft before starting a new user turn', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '上一次分析结果 **还在流式区域**',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().sendMessage(TEST_SESSION_ID, '你是什么模型？')

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'assistant_text',
        content: '上一次分析结果 **还在流式区域**',
      },
      {
        type: 'user_text',
        content: '你是什么模型？',
      },
    ])
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.streamingText).toBe('')
  })

  it('resets completed CLI tasks before continuing the next user turn', () => {
    cliTaskStoreSnapshot.sessionId = TEST_SESSION_ID
    cliTaskStoreSnapshot.tasks = [
      { id: '1', subject: 'Existing completed task', status: 'completed' },
      { id: '2', subject: 'Another completed task', status: 'completed' },
    ]

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().sendMessage(TEST_SESSION_ID, '继续下一轮')

    expect(resetCompletedTasksMock).toHaveBeenCalledWith(TEST_SESSION_ID)
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'task_summary',
        tasks: [
          { id: '1', subject: 'Existing completed task', status: 'completed' },
          { id: '2', subject: 'Another completed task', status: 'completed' },
        ],
      },
      {
        type: 'user_text',
        content: '继续下一轮',
      },
    ])
  })

  it('does not attach completed tasks from another tracked session to a new user turn', () => {
    cliTaskStoreSnapshot.sessionId = 'session-b'
    cliTaskStoreSnapshot.tasks = [
      { id: '1', subject: 'Session B completed task', status: 'completed' },
    ]

    useChatStore.setState({
      sessions: {
        'session-a': makeSession({ chatState: 'idle' }),
        'session-b': makeSession({ chatState: 'idle' }),
      },
    })

    useChatStore.getState().sendMessage('session-a', '继续 A 会话')

    expect(resetCompletedTasksMock).not.toHaveBeenCalled()
    expect(useChatStore.getState().sessions['session-a']?.messages).toMatchObject([
      {
        type: 'user_text',
        content: '继续 A 会话',
      },
    ])
  })

  it('tracks task tool results independently per session even when tool IDs collide', () => {
    useChatStore.setState({
      sessions: {
        'session-a': makeSession({
          activeToolUseId: 'tool-same',
          activeToolName: 'TaskCreate',
        }),
        'session-b': makeSession({
          activeToolUseId: 'tool-same',
          activeToolName: 'TaskCreate',
        }),
      },
    })

    for (const sessionId of ['session-a', 'session-b']) {
      useChatStore.getState().handleServerMessage(sessionId, {
        type: 'tool_use_complete',
        toolName: 'TaskCreate',
        toolUseId: 'tool-same',
        input: { subject: sessionId },
      })
    }

    useChatStore.getState().handleServerMessage('session-a', {
      type: 'tool_result',
      toolUseId: 'tool-same',
      content: 'created A',
      isError: false,
    })
    useChatStore.getState().handleServerMessage('session-b', {
      type: 'tool_result',
      toolUseId: 'tool-same',
      content: 'created B',
      isError: false,
    })

    expect(refreshTasksMock).toHaveBeenCalledTimes(2)
    expect(refreshTasksMock).toHaveBeenNthCalledWith(1, 'session-a')
    expect(refreshTasksMock).toHaveBeenNthCalledWith(2, 'session-b')
  })

  it('keeps delayed text blocks from one streamed assistant turn in a single message', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_start',
      blockType: 'text',
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      text: '第一段：先到达。',
    })
    vi.advanceTimersByTime(60)

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_start',
      blockType: 'text',
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      text: '\r\n第二段：稍后到达，但仍属于同一轮回复。',
    })
    vi.advanceTimersByTime(60)

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 2 },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'assistant_text',
        content: '第一段：先到达。\r\n第二段：稍后到达，但仍属于同一轮回复。',
      },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('keeps throttled streaming deltas isolated per session', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        'session-a': makeSession(),
        'session-b': makeSession(),
      },
    })

    useChatStore.getState().handleServerMessage('session-a', {
      type: 'content_start',
      blockType: 'text',
    })
    useChatStore.getState().handleServerMessage('session-a', {
      type: 'content_delta',
      text: 'A-only response',
    })
    useChatStore.getState().handleServerMessage('session-b', {
      type: 'content_start',
      blockType: 'text',
    })
    useChatStore.getState().handleServerMessage('session-b', {
      type: 'content_delta',
      text: 'B-only response',
    })

    useChatStore.getState().handleServerMessage('session-a', {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 1 },
    })
    useChatStore.getState().handleServerMessage('session-b', {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 1 },
    })

    expect(useChatStore.getState().sessions['session-a']?.messages).toMatchObject([
      { type: 'assistant_text', content: 'A-only response' },
    ])
    expect(useChatStore.getState().sessions['session-b']?.messages).toMatchObject([
      { type: 'assistant_text', content: 'B-only response' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('marks the tab idle when a message completes', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'thinking' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 2 },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.chatState).toBe('idle')
    expect(updateTabStatusMock).toHaveBeenCalledWith(TEST_SESSION_ID, 'idle')
  })

  it('flushes pending text before appending a thinking block', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      text: 'visible answer before thinking',
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'thinking',
      text: 'internal note',
    })
    vi.advanceTimersByTime(60)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'assistant_text', content: 'visible answer before thinking' },
      { type: 'thinking', content: 'internal note' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('batches thinking deltas into one store update per window', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    let updates = 0
    const unsubscribe = useChatStore.subscribe(() => {
      updates += 1
    })

    for (const chunk of ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']) {
      useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: chunk })
    }

    expect(updates).toBe(0)
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toHaveLength(0)

    vi.advanceTimersByTime(60)
    unsubscribe()

    expect(updates).toBe(1)
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'thinking', content: 'onetwothreefourfivesixseveneightnineten' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('flushes thinking at content_start so the text keeps the streaming state', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toHaveLength(0)
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.activeThinkingId).toBeNull()

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_start', blockType: 'text' })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.chatState).toBe('streaming')
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.activeThinkingId).toBeNull()
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'thinking', content: 'internal note' },
    ])

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_delta', text: 'the answer' })
    vi.advanceTimersByTime(60)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.chatState).toBe('streaming')
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.activeThinkingId).toBeNull()
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.streamingText).toBe('the answer')

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 2 },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'thinking', content: 'internal note' },
      { type: 'assistant_text', content: 'the answer' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('flushes thinking before a message from another client lands', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id: 'phone-1', content: 'from phone' })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'thinking', content: 'internal note' },
      { type: 'user_text', content: 'from phone' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('does not restore text a thinking flush already wrote when content_start repeats it', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_start', blockType: 'text' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_delta', text: 'abc' })
    vi.advanceTimersByTime(60)

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'hmm' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_start', blockType: 'text' })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'assistant_text', content: 'abc' },
      { type: 'thinking', content: 'hmm' },
    ])
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.streamingText).toBe('')

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_delta', text: 'def' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 2 },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'assistant_text', content: 'abc' },
      { type: 'thinking', content: 'hmm' },
      { type: 'assistant_text', content: 'def' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('does not duplicate text a thinking flush wrote when content_start opens a tool block', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_start', blockType: 'text' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_delta', text: 'abc' })
    vi.advanceTimersByTime(60)

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'hmm' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_start',
      blockType: 'tool_use',
      toolUseId: 'tool-1',
      toolName: 'Read',
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'assistant_text', content: 'abc' },
      { type: 'thinking', content: 'hmm' },
      { type: 'tool_use', toolName: 'Read' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('keeps a flushed thinking block when message_complete follows it', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_start', blockType: 'text' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'content_delta', text: 'abc' })
    vi.advanceTimersByTime(60)
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'hmm' })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 2 },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'assistant_text', content: 'abc' },
      { type: 'thinking', content: 'hmm' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('flushes buffered thinking before a message from this client lands', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })
    useChatStore.getState().sendMessage(TEST_SESSION_ID, 'from desktop')

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'thinking', content: 'internal note' },
      { type: 'user_text', content: 'from desktop' },
    ])
  })

  it('flushes buffered thinking before an error message', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'error',
      message: 'provider failed',
      code: 'provider_error',
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'thinking', content: 'internal note' },
      { type: 'error', message: 'provider failed' },
    ])
  })

  it('flushes buffered thinking before a tool use completes', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'tool_use_complete',
      toolName: 'Read',
      toolUseId: 'tool-1',
      input: {},
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'thinking', content: 'internal note' },
      { type: 'tool_use', toolName: 'Read' },
    ])
  })

  it('flushes buffered thinking when the user stops generation', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })
    useChatStore.getState().stopGeneration(TEST_SESSION_ID)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'thinking', content: 'internal note' },
    ])
  })

  it('drops buffered thinking when the session disconnects', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })
    useChatStore.getState().disconnectSession(TEST_SESSION_ID)
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession() } })
    vi.advanceTimersByTime(60)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toHaveLength(0)

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('drops buffered thinking when the messages are cleared', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })
    useChatStore.getState().clearMessages(TEST_SESSION_ID)
    vi.advanceTimersByTime(60)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toHaveLength(0)

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('drops buffered thinking when the server clears the session', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'system_notification',
      subtype: 'session_cleared',
      message: 'Conversation cleared',
    })
    vi.advanceTimersByTime(60)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toHaveLength(0)

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('folds buffered text and thinking when a snapshot reports the turn idle', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming', streamingText: 'visible answer' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'thinking', text: 'internal note' })
    sendSnapshot(mirrorState())

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'assistant_text', content: 'visible answer' },
      { type: 'thinking', content: 'internal note' },
    ])
  })

  it('flushes pending text before appending an error message', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: makeSession({ chatState: 'streaming' }),
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      text: 'partial answer before error',
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'error',
      message: 'provider failed',
      code: 'provider_error',
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { type: 'assistant_text', content: 'partial answer before error' },
      { type: 'error', message: 'provider failed' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('flushes throttled deltas only for the stopped session', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        'session-a': makeSession(),
        'session-b': makeSession(),
      },
    })

    useChatStore.getState().handleServerMessage('session-a', {
      type: 'content_delta',
      text: 'A-only response',
    })
    useChatStore.getState().handleServerMessage('session-b', {
      type: 'content_delta',
      text: 'B-only response',
    })

    useChatStore.getState().stopGeneration('session-a')

    expect(useChatStore.getState().sessions['session-a']?.streamingText).toBe('A-only response')
    expect(useChatStore.getState().sessions['session-b']?.streamingText).toBe('')

    useChatStore.getState().handleServerMessage('session-b', {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 1 },
    })

    expect(useChatStore.getState().sessions['session-b']?.messages).toMatchObject([
      { type: 'assistant_text', content: 'B-only response' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('does not flush one session throttled delta into another disconnected session', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        'session-a': makeSession(),
        'session-b': makeSession(),
      },
    })

    useChatStore.getState().handleServerMessage('session-a', {
      type: 'content_delta',
      text: 'A-only response',
    })
    useChatStore.getState().handleServerMessage('session-b', {
      type: 'content_delta',
      text: 'B-only response',
    })

    useChatStore.getState().disconnectSession('session-a')

    expect(useChatStore.getState().sessions['session-a']).toBeUndefined()
    expect(useChatStore.getState().sessions['session-b']?.streamingText).toBe('')

    useChatStore.getState().handleServerMessage('session-b', {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 1 },
    })

    expect(useChatStore.getState().sessions['session-b']?.messages).toMatchObject([
      { type: 'assistant_text', content: 'B-only response' },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('ignores late throttled deltas after a session has disconnected', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        'session-a': makeSession(),
      },
    })

    useChatStore.getState().handleServerMessage('session-a', {
      type: 'content_delta',
      text: 'before disconnect',
    })
    useChatStore.getState().disconnectSession('session-a')

    useChatStore.getState().handleServerMessage('session-a', {
      type: 'content_delta',
      text: 'late stale delta',
    })
    useChatStore.setState({
      sessions: {
        'session-a': makeSession({ chatState: 'idle' }),
      },
    })

    useChatStore.getState().sendMessage('session-a', 'fresh turn')

    expect(useChatStore.getState().sessions['session-a']?.messages).toMatchObject([
      { type: 'user_text', content: 'fresh turn' },
    ])

    vi.runOnlyPendingTimers()
    expect(useChatStore.getState().sessions['session-a']?.streamingText).toBe('')
    vi.useRealTimers()
  })

  it('does not split one streamed markdown reply when task progress arrives mid-stream', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    sendSnapshot(mirrorState({ turn: { phase: 'running', startedAt: 1, activity: 'thinking' } }))
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_start',
      blockType: 'text',
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      text: '1. **`core/audio/waveform.py:19-31`** — 同步阻塞 I/O。',
    })
    vi.advanceTimersByTime(60)

    sendPatch(2, { turn: { phase: 'running', startedAt: 1, activity: 'tool' } })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      text: ' 建议直接用 `subprocess.PIPE` 流式处理。',
    })
    vi.advanceTimersByTime(60)

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 2 },
    })

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      {
        type: 'assistant_text',
        content:
          '1. **`core/audio/waveform.py:19-31`** — 同步阻塞 I/O。 建议直接用 `subprocess.PIPE` 流式处理。',
      },
    ])

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('leaves the store unchanged while a turn runs', () => {
    vi.useFakeTimers()
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
    sendSnapshot(mirrorState())

    useChatStore.getState().sendMessage(TEST_SESSION_ID, 'hello')
    sendPatch(2, { turn: { phase: 'running', startedAt: Date.now(), activity: 'thinking' } })
    const sessions = useChatStore.getState().sessions

    vi.advanceTimersByTime(5000)

    expect(useChatStore.getState().sessions).toBe(sessions)
    vi.useRealTimers()
  })

  it('shows worktree creation while the CLI starts and clears it once it runs', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })

    sendSnapshot(mirrorState({ process: { phase: 'stopped', generation: 0, detail: 'creating_worktree' } }))
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.statusVerb).toBe('Creating worktree')

    sendPatch(2, { process: { phase: 'running', generation: 1 } })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.statusVerb).toBe('')
  })

  it('asks for a fresh snapshot when a patch skips a version', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
    sendSnapshot(mirrorState({ version: 4 }))
    sendMock.mockClear()

    sendPatch(6, { clientCount: 3 })

    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, { type: 'request_snapshot' })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.mirror?.clientCount).toBe(1)

    sendPatch(5, { clientCount: 2 })
    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.mirror?.clientCount).toBe(2)
  })

  it('ends a turn shown as running when a reconnect snapshot says the session is idle', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'thinking', streamingText: 'partial' }) } })

    sendSnapshot(mirrorState({ turn: { phase: 'idle' } }))

    const session = useChatStore.getState().sessions[TEST_SESSION_ID]
    expect(session?.chatState).toBe('idle')
    expect(session?.messages).toMatchObject([{ type: 'assistant_text', content: 'partial' }])
    expect(updateTabStatusMock).toHaveBeenLastCalledWith(TEST_SESSION_ID, 'idle')
  })

  it('updates the session title from state changes', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
    sendSnapshot(mirrorState())

    sendPatch(2, { title: { text: 'Fix the login bug', source: 'ai' } })

    expect(updateSessionTitleMock).toHaveBeenCalledWith(TEST_SESSION_ID, 'Fix the login bug')
    expect(updateTabTitleMock).toHaveBeenCalledWith(TEST_SESSION_ID, 'Fix the login bug')
  })

  it('moves the session to the worktree directory the server reports', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
    sendSnapshot(mirrorState())
    updateSessionWorkDirMock.mockClear()

    sendPatch(2, { workspace: { workDir: '/repo/.claude/worktrees/try', projectRoot: '/repo', workDirExists: true } })

    expect(updateSessionWorkDirMock).toHaveBeenCalledWith(
      TEST_SESSION_ID,
      '/repo/.claude/worktrees/try',
      true,
    )
  })

  it('leaves the session directory alone when a patch does not move the workspace', () => {
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
    sendSnapshot(mirrorState())
    updateSessionWorkDirMock.mockClear()

    sendPatch(2, { title: { text: 'Fix the login bug', source: 'ai' } })
    sendPatch(3, { workspace: { workDir: '/repo', projectRoot: '/repo', workDirExists: true } })

    expect(updateSessionWorkDirMock).not.toHaveBeenCalled()
  })

  it('sends a desktop notification when the agent finishes a markdown reply', () => {
    vi.useFakeTimers()

    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [
            { id: 'user-1', type: 'user_text', content: '总结一下', timestamp: Date.now() },
          ],
          chatState: 'streaming',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_start',
      blockType: 'text',
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'content_delta',
      text: '## 结果\n\n- **修复完成**\n- `bun test` 已通过',
    })
    vi.advanceTimersByTime(60)
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 2 },
    })

    expect(notifyDesktopMock).toHaveBeenCalledWith(expect.objectContaining({
      cooldownScope: 'agent-completion',
      title: 'DreamCoder 已完成回复',
      body: '结果 修复完成 bun test 已通过',
      target: { type: 'session', sessionId: TEST_SESSION_ID },
    }))
    expect(notifyDesktopMock.mock.calls[0]?.[0].dedupeKey).toMatch(
      /^agent-completion:test-session-1:msg-/,
    )

    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('does not notify when completion has no assistant text', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'thinking',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 0 },
    })

    expect(notifyDesktopMock).not.toHaveBeenCalled()
  })

  it('does not notify when a completion arrives after the session is already idle', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '用户已停止后的残余文本',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 1 },
    })

    expect(notifyDesktopMock).not.toHaveBeenCalled()
  })

  it('routes member-session messages through team mailbox delivery instead of websocket', async () => {
    const memberSessionId = 'team-member:security-reviewer@test-team'
    getMemberBySessionIdMock.mockReturnValue({
      agentId: 'security-reviewer@test-team',
      role: 'security-reviewer',
      status: 'running',
    })

    useChatStore.setState({
      sessions: {
        [memberSessionId]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().sendMessage(memberSessionId, 'Check the latest regression')
    await Promise.resolve()

    expect(sendMessageToMemberMock).toHaveBeenCalledWith(
      memberSessionId,
      'Check the latest regression',
    )
    expect(sendMock).not.toHaveBeenCalled()
    const sessionMessages = useChatStore.getState().sessions[memberSessionId]?.messages ?? []

    expect(sessionMessages[sessionMessages.length - 1]).toMatchObject({
      type: 'user_text',
      content: 'Check the latest regression',
      pending: true,
    })
  })

  it('refreshes CLI tasks when switching to an already-connected session', () => {
    useChatStore.setState({
      sessions: {
        [TEST_SESSION_ID]: {
          messages: [],
          chatState: 'idle',
          connectionState: 'connected',
          streamingText: '',
          streamingToolInput: '',
          activeToolUseId: null,
          activeToolName: null,
          activeThinkingId: null,
          pendingPermission: null,
          tokenUsage: { input_tokens: 0, output_tokens: 0 },
          statusVerb: '',
          slashCommands: [],
          agentTaskNotifications: {},
        },
      },
    })

    useChatStore.getState().connectToSession(TEST_SESSION_ID)

    expect(fetchSessionTasksMock).toHaveBeenCalledWith(TEST_SESSION_ID)
  })

  it('optimistically titles a new placeholder session from the first user message', () => {
    sessionStoreSnapshot.sessions = [{
      id: TEST_SESSION_ID,
      title: 'New Session',
      createdAt: '2026-05-07T00:00:00.000Z',
      modifiedAt: '2026-05-07T00:00:00.000Z',
      messageCount: 0,
      projectPath: '',
      workDir: '/workspace/project',
      workDirExists: true,
    }]

    useChatStore.getState().sendMessage(TEST_SESSION_ID, '开始优化UI')

    expect(updateSessionTitleMock).toHaveBeenCalledWith(TEST_SESSION_ID, '开始优化UI')
    expect(updateTabTitleMock).toHaveBeenCalledWith(TEST_SESSION_ID, '开始优化UI')
    expect(sendMock).toHaveBeenCalledWith(TEST_SESSION_ID, {
      type: 'user_message',
      content: '开始优化UI',
      attachments: undefined,
      id: expect.any(String),
    })
  })

  it('titles a new placeholder session from the title it is given, not from the command', () => {
    sessionStoreSnapshot.sessions = [{
      id: TEST_SESSION_ID,
      title: 'New Session',
      createdAt: '2026-05-07T00:00:00.000Z',
      modifiedAt: '2026-05-07T00:00:00.000Z',
      messageCount: 0,
      projectPath: '',
      workDir: '/workspace/project',
      workDirExists: true,
    }]

    useChatStore.getState().sendMessage(TEST_SESSION_ID, '/slides /workspace/project/dc_artifacts/grove', [], { displayContent: '', title: 'Slides · Grove' })

    expect(updateSessionTitleMock).toHaveBeenCalledWith(TEST_SESSION_ID, 'Slides · Grove')
    expect(updateTabTitleMock).toHaveBeenCalledWith(TEST_SESSION_ID, 'Slides · Grove')
  })
})

describe('chatStore permission requests shared across clients', () => {
  const request = {
    requestId: 'perm-shared-1',
    toolName: 'Bash',
    toolUseId: 'tool-shared-1',
    input: { command: 'ls' },
  }

  beforeEach(() => {
    sendMock.mockReset()
    notifyDesktopMock.mockReset()
    useChatStore.setState({ ...initialState, sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'thinking' }) } })
    sendSnapshot(mirrorState({ turn: { phase: 'running', startedAt: 1, activity: 'tool' } }))
  })

  function session() {
    return useChatStore.getState().sessions[TEST_SESSION_ID]!
  }

  function openRequest() {
    sendPatch(2, { pendingPermissions: [request], turn: { phase: 'awaiting_permission', startedAt: 1, activity: 'tool' } })
  }

  it('shows an open request once, also after a reconnect snapshot', () => {
    openRequest()
    sendSnapshot(mirrorState({ version: 2, pendingPermissions: [request], turn: { phase: 'awaiting_permission', startedAt: 1 } }))

    expect(session().messages.filter((message) => message.type === 'permission_request')).toHaveLength(1)
    expect(notifyDesktopMock).toHaveBeenCalledTimes(1)
    expect(session().pendingPermission?.requestId).toBe('perm-shared-1')
    expect(session().chatState).toBe('permission_pending')
  })

  it('closes the dialog and records who answered when another client replies', () => {
    openRequest()
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'permission_resolved',
      requestId: 'perm-shared-1',
      allowed: false,
      by: 'h5',
    })
    sendPatch(3, { pendingPermissions: [], turn: { phase: 'running', startedAt: 1, activity: 'tool' } })

    expect(session().pendingPermission).toBeNull()
    expect(session().messages.find((message) => message.type === 'permission_request')).toMatchObject({
      resolution: { outcome: 'denied', remote: true, by: 'h5' },
    })
  })

  it('keeps its own answer when the server echoes it back', () => {
    openRequest()
    useChatStore.getState().respondToPermission(TEST_SESSION_ID, 'perm-shared-1', true)
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'permission_resolved',
      requestId: 'perm-shared-1',
      allowed: true,
      by: 'desktop',
    })
    sendPatch(3, { pendingPermissions: [], turn: { phase: 'running', startedAt: 1, activity: 'tool' } })

    expect(session().messages.find((message) => message.type === 'permission_request')).toMatchObject({
      resolution: { outcome: 'allowed', remote: false },
    })
  })

  it('shows the answer that won when another client answered first', () => {
    openRequest()
    useChatStore.getState().respondToPermission(TEST_SESSION_ID, 'perm-shared-1', true)
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'permission_resolved',
      requestId: 'perm-shared-1',
      allowed: false,
      by: 'h5',
    })

    expect(session().messages.find((message) => message.type === 'permission_request')).toMatchObject({
      resolution: { outcome: 'denied', remote: true, by: 'h5' },
    })
  })

  it('closes the dialog when the request goes away without an answer', () => {
    openRequest()
    sendPatch(3, { pendingPermissions: [], turn: { phase: 'idle' } })

    expect(session().pendingPermission).toBeNull()
    expect(session().messages.find((message) => message.type === 'permission_request')).toMatchObject({
      resolution: { outcome: 'withdrawn', remote: true },
    })
  })

  it('does not show an error card for a reply that lost the race', () => {
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'error',
      message: 'This permission request was already answered.',
      code: 'PERMISSION_ALREADY_RESOLVED',
    })

    expect(session().messages).toEqual([])
    expect(session().chatState).toBe('tool_executing')
  })
})

describe('chatStore artifact activity', () => {
  beforeEach(() => {
    noteArtifactActivityMock.mockClear()
    useChatStore.setState({ ...initialState, sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'thinking' }) } })
  })

  it('tells the artifact store when the CLI reports a written artifact', () => {
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'artifact_written',
      path: '/repo/dc_artifacts/report/index.html',
      toolName: 'Write',
    })

    expect(noteArtifactActivityMock).toHaveBeenCalledTimes(1)
  })

  it('tells the artifact store when a turn completes, to catch files written by Bash', () => {
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, {
      type: 'message_complete',
      usage: { input_tokens: 1, output_tokens: 1 },
    })

    expect(noteArtifactActivityMock).toHaveBeenCalledTimes(1)
  })
})

describe('chatStore messages from other sessions', () => {
  const origin = { kind: 'session', sessionId: 'child-1', name: 'docs-reorg', purpose: 'report' } as const

  beforeEach(() => {
    fetchSessionsMock.mockClear()
    refreshAllMock.mockClear()
    useChatStore.setState({ ...initialState, sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle' }) } })
  })

  it('keeps the origin of a live user message and leaves a human message without one', () => {
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id: 'm-1', content: 'done', origin })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id: 'm-2', content: 'hello' })

    const [fromSession, fromHuman] = useChatStore.getState().sessions[TEST_SESSION_ID]!.messages as Array<Extract<UIMessage, { type: 'user_text' }>>
    expect(fromSession).toMatchObject({ content: 'done', origin })
    expect(fromHuman?.content).toBe('hello')
    expect('origin' in fromHuman!).toBe(false)
  })

  it('places reports delivered for a turn the user just started before the pending prompt', () => {
    const store = useChatStore.getState()
    store.sendMessage(TEST_SESSION_ID, 'next step')
    const prompt = store.getSession(TEST_SESSION_ID).messages.at(-1) as Extract<UIMessage, { type: 'user_text' }>
    store.handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id: 'r-1', content: 'first report', origin })
    store.handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id: 'r-2', content: 'second report', origin })

    const contents = (useChatStore.getState().sessions[TEST_SESSION_ID]!.messages as Array<Extract<UIMessage, { type: 'user_text' }>>).map((message) => message.content)
    expect(contents).toEqual(['first report', 'second report', prompt.content])
  })

  it('appends a report in order when the last message is not a pending prompt', () => {
    useChatStore.setState({
      sessions: { [TEST_SESSION_ID]: makeSession({ chatState: 'idle', messages: [{ id: 'a-1', type: 'assistant_text', content: 'earlier reply', timestamp: 1 }] }) },
    })
    useChatStore.getState().handleServerMessage(TEST_SESSION_ID, { type: 'user_message', id: 'r-1', content: 'a report', origin })

    const messages = useChatStore.getState().sessions[TEST_SESSION_ID]!.messages
    expect(messages.map((message) => message.id === 'a-1' ? 'assistant' : (message as Extract<UIMessage, { type: 'user_text' }>).content)).toEqual(['assistant', 'a report'])
  })

  it('keeps the origin of a user message loaded from the transcript', async () => {
    vi.mocked(sessionsApi.getTranscript).mockResolvedValueOnce(
      transcriptOf([
        { id: 'u-1', type: 'user_text', content: 'brief text', origin: { ...origin, purpose: 'brief' }, timestamp: 1 },
        { id: 'u-2', type: 'user_text', content: 'human text', timestamp: 2 },
      ]),
    )
    useChatStore.setState({ sessions: { [TEST_SESSION_ID]: makeSession({ messages: [] }) } })

    await useChatStore.getState().loadHistory(TEST_SESSION_ID)

    expect(useChatStore.getState().sessions[TEST_SESSION_ID]?.messages).toMatchObject([
      { id: 'u-1', origin: { kind: 'session', purpose: 'brief' } },
      { id: 'u-2' },
    ])
  })

  it('refreshes the session list and the boards when StartSession returns, and not for other tools or failures', () => {
    const store = useChatStore.getState()
    store.handleServerMessage(TEST_SESSION_ID, { type: 'tool_use_complete', toolName: 'StartSession', toolUseId: 'start-1', input: {} })
    store.handleServerMessage(TEST_SESSION_ID, { type: 'tool_use_complete', toolName: 'Read', toolUseId: 'read-1', input: {} })
    store.handleServerMessage(TEST_SESSION_ID, { type: 'tool_use_complete', toolName: 'StartSession', toolUseId: 'start-2', input: {} })
    expect(fetchSessionsMock).not.toHaveBeenCalled()

    store.handleServerMessage(TEST_SESSION_ID, { type: 'tool_result', toolUseId: 'read-1', content: 'ok', isError: false })
    store.handleServerMessage(TEST_SESSION_ID, { type: 'tool_result', toolUseId: 'start-2', content: 'denied', isError: true })
    expect(fetchSessionsMock).not.toHaveBeenCalled()

    store.handleServerMessage(TEST_SESSION_ID, { type: 'tool_result', toolUseId: 'start-1', content: 'started', isError: false })
    expect(fetchSessionsMock).toHaveBeenCalledTimes(1)
    expect(refreshAllMock).toHaveBeenCalledTimes(1)
  })

  it('reloads the boards when a session adds a card, which can create its board', () => {
    const store = useChatStore.getState()
    store.handleServerMessage(TEST_SESSION_ID, { type: 'tool_use_complete', toolName: 'KanbanCreate', toolUseId: 'card-1', input: { title: 'Plan' } })
    expect(refreshAllMock).not.toHaveBeenCalled()

    store.handleServerMessage(TEST_SESSION_ID, { type: 'tool_result', toolUseId: 'card-1', content: 'created', isError: false })

    expect(refreshAllMock).toHaveBeenCalledTimes(1)
    expect(fetchSessionsMock).not.toHaveBeenCalled()
  })
})
