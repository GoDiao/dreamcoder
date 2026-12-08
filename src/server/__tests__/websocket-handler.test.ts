import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import type { ServerWebSocket } from 'bun'
import * as fs from 'fs/promises'
import * as os from 'os'
import * as path from 'path'
import {
  __resetWebSocketHandlerStateForTests,
  deliverUserTurn,
  getActiveSessionIds,
  getSessionState,
  getSlashCommands,
  getTitleInputForUserMessage,
  handleRawCliMessage,
  handleWebSocket,
  resolveSessionPermissionMode,
  translateCliMessage,
  updateSessionSlashCommands,
  type WebSocketData,
} from '../ws/handler.js'
import { getBrowserRuntime } from '../browserHost/runtime.js'
import { conversationService } from '../services/conversationService.js'
import { closeSessionConnection } from '../services/sessionLinksService.js'
import { sessionService } from '../services/sessionService.js'
import { SettingsService } from '../services/settingsService.js'
import { getSessionRuntime, setServerEndpoint } from '../ws/sessionRuntime.js'
import { sessionStateStore } from '../session/state/store.js'
import { parseSlashCommand } from '../../utils/slashCommandParsing.js'

function makeClientSocket(sessionId: string) {
  const sent: string[] = []
  return {
    data: {
      sessionId,
      connectedAt: Date.now(),
      channel: 'client',
      clientKind: 'desktop',
      sdkToken: null,
    },
    send: mock((payload: string) => {
      sent.push(payload)
    }),
    close: mock(() => {}),
    sent,
  } as unknown as ServerWebSocket<WebSocketData> & { sent: string[] }
}

describe('WebSocket handler session isolation', () => {
  afterEach(() => {
    __resetWebSocketHandlerStateForTests()
    mock.restore()
  })

  it('ignores stale disconnects from an older socket for the same session', () => {
    const sessionId = `duplicate-${crypto.randomUUID()}`
    const first = makeClientSocket(sessionId)
    const second = makeClientSocket(sessionId)
    const clearCallbacks = spyOn(conversationService, 'clearOutputCallbacks')

    handleWebSocket.open(first)
    handleWebSocket.open(second)
    clearCallbacks.mockClear()

    handleWebSocket.close(first, 1000, 'stale tab closed')

    expect(getActiveSessionIds()).toContain(sessionId)
    expect(clearCallbacks).not.toHaveBeenCalled()
  })

  it('applies a title the session sets on itself as a custom title in the session state', async () => {
    const sessionId = `self-rename-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    handleWebSocket.open(ws)
    sessionStateStore.apply(sessionId, { type: 'title_changed', text: 'Old', source: 'ai' })
    const rename = spyOn(sessionService, 'renameSession').mockResolvedValue(undefined)
    const replies: unknown[] = []
    spyOn(conversationService, 'respondToHostRequest').mockImplementation((_id, _requestId, result) => {
      replies.push(result)
      return true
    })

    handleRawCliMessage(sessionId, {
      type: 'control_request',
      request_id: 'rename-1',
      request: { subtype: 'session_rename', title: 'Project manager' },
    })
    await waitFor(() => replies.length > 0)

    expect(rename).toHaveBeenCalledWith(sessionId, 'Project manager')
    expect(replies[0]).toEqual({ response: { title: 'Project manager' } })
    expect(getSessionState(sessionId)?.title).toEqual({ text: 'Project manager', source: 'custom' })
  })

  it('closes and removes an active client socket when a session is deleted', () => {
    const sessionId = `delete-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)

    handleWebSocket.open(ws)

    expect(closeSessionConnection(sessionId, 'session deleted')).toBe(true)

    expect(getActiveSessionIds()).not.toContain(sessionId)
    expect(ws.close).toHaveBeenCalledWith(1000, 'session deleted')
    expect(getSessionState(sessionId)).toBeUndefined()
  })

  it('replays pending permission requests when a client reconnects', async () => {
    const sessionId = `permission-reconnect-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    spyOn(conversationService, 'hasSession').mockReturnValue(true)
    spyOn(conversationService, 'onOutput').mockImplementation(() => {})
    spyOn(conversationService, 'removeOutputCallback').mockImplementation(() => {})
    spyOn(sessionService, 'getSessionRestoreInfo').mockResolvedValue(null)
    sessionStateStore.apply(sessionId, {
      type: 'permission_request_opened',
      at: 1,
      request: {
        requestId: 'request-ask-1',
        toolName: 'AskUserQuestion',
        toolUseId: 'tool-ask-1',
        input: {
          questions: [
            {
              header: 'Scope',
              question: 'Which scope?',
              options: [{ label: 'A', description: 'First' }, { label: 'B', description: 'Second' }],
            },
          ],
        },
        description: 'Answer questions?',
      },
    })

    handleWebSocket.open(ws)
    await waitFor(() => ws.sent.some((payload) => JSON.parse(payload).type === 'session_snapshot'))

    const snapshot = ws.sent.map((payload) => JSON.parse(payload)).find((msg) => msg.type === 'session_snapshot')
    expect(snapshot.state.pendingPermissions).toContainEqual({
      requestId: 'request-ask-1',
      toolName: 'AskUserQuestion',
      toolUseId: 'tool-ask-1',
      input: {
        questions: [
          {
            header: 'Scope',
            question: 'Which scope?',
            options: [{ label: 'A', description: 'First' }, { label: 'B', description: 'Second' }],
          },
        ],
      },
      description: 'Answer questions?',
    })
  })

  it('keeps disconnected sessions alive longer while user input is pending', () => {
    const sessionId = `permission-disconnect-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    const setTimeoutSpy = spyOn(globalThis, 'setTimeout').mockImplementation((() => 0) as unknown as typeof setTimeout)
    sessionStateStore.apply(sessionId, {
      type: 'permission_request_opened',
      at: 1,
      request: { requestId: 'request-ask-1', toolName: 'AskUserQuestion', toolUseId: 'tool-ask-1', input: { questions: [] } },
    })

    handleWebSocket.open(ws)
    setTimeoutSpy.mockClear()

    handleWebSocket.close(ws, 1006, 'renderer reconnecting')

    expect(setTimeoutSpy).toHaveBeenCalled()
    expect(setTimeoutSpy.mock.calls[0]?.[1]).toBeGreaterThan(30_000)
  })
})

describe('WebSocket handler session runtime lifetime', () => {
  let tmpDir: string
  let originalConfigDir: string | undefined

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-session-runtime-'))
    originalConfigDir = process.env.DREAMCODER_CONFIG_DIR
    process.env.DREAMCODER_CONFIG_DIR = tmpDir
    setServerEndpoint({ serverHost: '127.0.0.1', serverPort: 3456 })
  })

  afterEach(async () => {
    setServerEndpoint(null)
    __resetWebSocketHandlerStateForTests()
    mock.restore()
    if (originalConfigDir === undefined) delete process.env.DREAMCODER_CONFIG_DIR
    else process.env.DREAMCODER_CONFIG_DIR = originalConfigDir
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('forgets a pending stop request once the session is closed', () => {
    const sessionId = `stop-close-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    spyOn(conversationService, 'hasSession').mockReturnValue(false)

    handleWebSocket.open(ws)
    handleWebSocket.message(ws, JSON.stringify({ type: 'stop_generation' }))
    closeSessionConnection(sessionId, 'session deleted')

    expect(translateCliMessage({ type: 'result', is_error: true, result: 'boom' }, sessionId))
      .toContainEqual({ type: 'error', message: 'boom', code: 'CLI_ERROR' })
  })

  it('stops browser control for the session on stop_generation and resumes it on the next user message', async () => {
    const sessionId = `browser-stop-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    const { service } = getBrowserRuntime()
    const stop = spyOn(service, 'stop').mockImplementation(() => {})
    const resume = spyOn(service, 'resume').mockImplementation(() => {})
    const hasSession = spyOn(conversationService, 'hasSession').mockReturnValue(false)
    try {
      handleWebSocket.open(ws)
      handleWebSocket.message(ws, JSON.stringify({ type: 'stop_generation' }))
      expect(stop).toHaveBeenCalledTimes(1)
      expect(stop).toHaveBeenCalledWith(sessionId)
      expect(resume).not.toHaveBeenCalled()

      handleWebSocket.message(ws, JSON.stringify({ type: 'user_message', content: '/clear extra' }))
      await waitFor(() => ws.sent.some((payload) => payload.includes('INVALID_SLASH_COMMAND_ARGS')))
      expect(resume).toHaveBeenCalledTimes(1)
      expect(resume).toHaveBeenCalledWith(sessionId)
      expect(stop).toHaveBeenCalledTimes(1)
    } finally {
      stop.mockRestore()
      resume.mockRestore()
      hasSession.mockRestore()
    }
  })

  it('sends a tool call that arrives only in the final message after a stream fell back to a non-streaming request', () => {
    const sessionId = `fallback-${crypto.randomUUID()}`
    translateCliMessage({ type: 'stream_event', event: { type: 'message_start' } }, sessionId)
    translateCliMessage({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'thinking' } } }, sessionId)

    const messages = translateCliMessage({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 'call-1', name: 'ShowUI', input: { pageId: 'p' } }] },
    }, sessionId)

    expect(messages).toContainEqual({ type: 'tool_use_complete', toolName: 'ShowUI', toolUseId: 'call-1', input: { pageId: 'p' }, parentToolUseId: undefined })
  })

  it('test reset clears every per-session runtime state', () => {
    const sessionId = `reset-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    spyOn(conversationService, 'hasSession').mockReturnValue(false)
    handleWebSocket.open(ws)
    handleWebSocket.message(ws, JSON.stringify({ type: 'stop_generation' }))
    updateSessionSlashCommands(sessionId, ['review'], { notifyClient: false })

    __resetWebSocketHandlerStateForTests()

    expect(getSlashCommands(sessionId)).toEqual([])
    expect(translateCliMessage({ type: 'result', is_error: true, result: 'boom' }, sessionId))
      .toContainEqual({ type: 'error', message: 'boom', code: 'CLI_ERROR' })
  })

  it('keeps session runtime state across a disconnect and reconnect', () => {
    const sessionId = `reconnect-${crypto.randomUUID()}`
    const setTimeoutSpy = spyOn(globalThis, 'setTimeout').mockImplementation((() => 0) as any)
    const stopSession = spyOn(conversationService, 'stopSession').mockImplementation(() => {})
    const first = makeClientSocket(sessionId)
    handleWebSocket.open(first)
    updateSessionSlashCommands(sessionId, ['review'], { notifyClient: false })

    handleWebSocket.close(first, 1006, 'renderer reconnecting')

    expect(getActiveSessionIds()).not.toContain(sessionId)
    expect(getSlashCommands(sessionId)).toEqual([{ name: 'review', description: '' }])

    const second = makeClientSocket(sessionId)
    handleWebSocket.open(second)

    expect(getActiveSessionIds()).toContain(sessionId)
    expect(getSlashCommands(sessionId)).toEqual([{ name: 'review', description: '' }])

    handleWebSocket.close(second, 1006, 'renderer closed')
    const expireGracePeriod = setTimeoutSpy.mock.calls.at(-1)?.[0] as () => void
    expireGracePeriod()

    expect(stopSession).toHaveBeenCalledWith(sessionId)
    expect(getSlashCommands(sessionId)).toEqual([])
  })

  it('/clear resets conversation state but keeps the runtime override', async () => {
    const sessionId = `clear-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    spyOn(conversationService, 'hasSession').mockReturnValue(true)
    spyOn(conversationService, 'onOutput').mockImplementation(() => {})
    spyOn(conversationService, 'removeOutputCallback').mockImplementation(() => {})
    spyOn(conversationService, 'clearOutputCallbacks').mockImplementation(() => {})
    spyOn(conversationService, 'getSessionWorkDir').mockReturnValue(tmpDir)
    const stopSession = spyOn(conversationService, 'stopSession').mockImplementation(() => {})
    const startSession = spyOn(conversationService, 'startSession').mockResolvedValue(undefined as any)
    spyOn(sessionService, 'clearSessionTranscript').mockResolvedValue(undefined)

    handleWebSocket.open(ws)
    const runtimeConfig = JSON.stringify({ type: 'set_runtime_config', providerId: null, modelId: 'model-a' })
    handleWebSocket.message(ws, runtimeConfig)
    await waitFor(() => startSession.mock.calls.length === 1)
    updateSessionSlashCommands(sessionId, ['review'], { notifyClient: false })
    translateCliMessage({ type: 'assistant', error: 'boom' }, sessionId)

    handleWebSocket.message(ws, JSON.stringify({ type: 'user_message', content: '/clear' }))
    await waitFor(() => ws.sent.some((payload) => payload.includes('session_cleared')))

    expect(getSlashCommands(sessionId)).toEqual([])
    // A fresh stream state no longer treats this error as a duplicate of the pre-/clear one.
    expect(translateCliMessage({ type: 'result', is_error: true, result: 'boom' }, sessionId))
      .toContainEqual({ type: 'error', message: 'boom', code: 'CLI_ERROR' })
    // Resending the kept override is a no-op. A lost override would queue a
    // restart, which calls stopSession before its first I/O await.
    const stopCallsBefore = stopSession.mock.calls.length
    handleWebSocket.message(ws, runtimeConfig)
    await Bun.sleep(0)
    expect(stopSession).toHaveBeenCalledTimes(stopCallsBefore)
    expect(startSession).toHaveBeenCalledTimes(1)
  })
})

async function waitFor(condition: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition')
    await Bun.sleep(5)
  }
}

describe('WebSocket permission mode updates', () => {
  beforeEach(() => {
    setServerEndpoint({ serverHost: '127.0.0.1', serverPort: 3456 })
  })

  afterEach(() => {
    setServerEndpoint(null)
    __resetWebSocketHandlerStateForTests()
    mock.restore()
  })

  it('rejects an unknown permission mode instead of forwarding it to the CLI', () => {
    const ws = makeClientSocket(`permission-mode-${crypto.randomUUID()}`)
    const setPermissionMode = spyOn(conversationService, 'setPermissionMode').mockReturnValue('request-1')

    handleWebSocket.message(ws, JSON.stringify({ type: 'set_permission_mode', mode: 'yolo' }))

    expect(setPermissionMode).not.toHaveBeenCalled()
    expect(ws.sent.map((payload) => JSON.parse(payload))).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'INVALID_PERMISSION_MODE' }),
    )
  })

  it('forwards a known mode to a running CLI without touching the default for new sessions', async () => {
    const ws = makeClientSocket(`permission-mode-${crypto.randomUUID()}`)
    spyOn(conversationService, 'hasSession').mockReturnValue(true)
    sessionStateStore.apply(ws.data.sessionId, { type: 'permission_effective_reported', mode: 'default' })
    const setPermissionMode = spyOn(conversationService, 'setPermissionMode').mockReturnValue('request-1')
    const save = spyOn(sessionService, 'appendSessionPermissionMode').mockResolvedValue()
    const setDefault = spyOn(SettingsService.prototype, 'setPermissionMode')

    handleWebSocket.open(ws)
    handleWebSocket.message(ws, JSON.stringify({ type: 'set_permission_mode', mode: 'plan' }))
    await Bun.sleep(0)

    expect(setPermissionMode).toHaveBeenCalledWith(ws.data.sessionId, 'plan')
    expect(save).toHaveBeenCalledWith(ws.data.sessionId, 'plan')
    expect(setDefault).not.toHaveBeenCalled()
    expect(ws.sent.map((payload) => JSON.parse(payload))).toContainEqual(expect.objectContaining({
      type: 'session_patch',
      changes: { permission: { desired: 'plan', effective: 'default' } },
    }))
  })

  it('saves the mode of a session whose CLI is not running, for its next start', async () => {
    const ws = makeClientSocket(`permission-mode-${crypto.randomUUID()}`)
    const setPermissionMode = spyOn(conversationService, 'setPermissionMode').mockReturnValue('request-1')
    const save = spyOn(sessionService, 'appendSessionPermissionMode').mockResolvedValue()
    spyOn(sessionService, 'getSessionRestoreInfo').mockResolvedValue(null)

    handleWebSocket.message(ws, JSON.stringify({ type: 'set_permission_mode', mode: 'acceptEdits' }))
    await Bun.sleep(0)

    expect(setPermissionMode).not.toHaveBeenCalled()
    expect(save).toHaveBeenCalledWith(ws.data.sessionId, 'acceptEdits')
    expect(await resolveSessionPermissionMode(ws.data.sessionId)).toBe('acceptEdits')
  })

  it('keeps a mode picked while the transcript is still being read', async () => {
    const ws = makeClientSocket(`permission-mode-${crypto.randomUUID()}`)
    let finishRead: (info: Awaited<ReturnType<typeof sessionService.getSessionRestoreInfo>>) => void = () => {}
    spyOn(sessionService, 'getSessionRestoreInfo').mockReturnValue(
      new Promise((resolve) => { finishRead = resolve }),
    )
    spyOn(sessionService, 'appendSessionPermissionMode').mockResolvedValue()

    const resolving = resolveSessionPermissionMode(ws.data.sessionId)
    handleWebSocket.message(ws, JSON.stringify({ type: 'set_permission_mode', mode: 'plan' }))
    finishRead({ permissionMode: 'default', title: null, workDir: '/tmp', projectRoot: null, workDirExists: true, pendingReports: [] })

    expect(await resolving).toBe('plan')
    expect(await resolveSessionPermissionMode(ws.data.sessionId)).toBe('plan')
  })

  it('applies a mode picked while the CLI is restarting once the restart is done', async () => {
    const ws = makeClientSocket(`permission-mode-${crypto.randomUUID()}`)
    const hasSession = spyOn(conversationService, 'hasSession').mockReturnValue(false)
    sessionStateStore.apply(ws.data.sessionId, { type: 'permission_effective_reported', mode: 'default' })
    const setPermissionMode = spyOn(conversationService, 'setPermissionMode').mockReturnValue('request-1')
    spyOn(sessionService, 'appendSessionPermissionMode').mockResolvedValue()
    let finishRestart: () => void = () => {}
    getSessionRuntime(ws.data.sessionId).runtimeTransition = new Promise<void>((resolve) => { finishRestart = resolve })

    handleWebSocket.message(ws, JSON.stringify({ type: 'set_permission_mode', mode: 'plan' }))
    await Bun.sleep(0)
    expect(setPermissionMode).not.toHaveBeenCalled()

    hasSession.mockReturnValue(true)
    finishRestart()
    await waitFor(() => setPermissionMode.mock.calls.length > 0)
    expect(setPermissionMode).toHaveBeenCalledWith(ws.data.sessionId, 'plan')
  })

  it('reads a session\'s mode from its transcript before the default for new sessions', async () => {
    const sessionId = `permission-mode-${crypto.randomUUID()}`
    spyOn(sessionService, 'getSessionRestoreInfo').mockResolvedValue({
      permissionMode: 'plan', title: null, workDir: '/tmp', projectRoot: null, workDirExists: true,
      pendingReports: [],
    })
    spyOn(SettingsService.prototype, 'getPermissionMode').mockResolvedValue('acceptEdits')

    expect(await resolveSessionPermissionMode(sessionId)).toBe('plan')
  })

  it('falls back to the default for new sessions when the transcript has no mode', async () => {
    const sessionId = `permission-mode-${crypto.randomUUID()}`
    spyOn(sessionService, 'getSessionRestoreInfo').mockResolvedValue(null)
    spyOn(SettingsService.prototype, 'getPermissionMode').mockResolvedValue('acceptEdits')

    expect(await resolveSessionPermissionMode(sessionId)).toBe('acceptEdits')
  })

  it('tells a connecting client the session\'s mode', async () => {
    const ws = makeClientSocket(`permission-mode-${crypto.randomUUID()}`)
    spyOn(sessionService, 'getSessionRestoreInfo').mockResolvedValue({
      permissionMode: 'plan', title: null, workDir: '/tmp', projectRoot: null, workDirExists: true,
      pendingReports: [],
    })

    handleWebSocket.open(ws)
    await waitFor(() => ws.sent.some((payload) => JSON.parse(payload).type === 'session_snapshot'))

    const snapshot = ws.sent.map((payload) => JSON.parse(payload)).find((msg) => msg.type === 'session_snapshot')
    expect(snapshot.state.permission.desired).toBe('plan')
  })

  it('records a mode change the CLI reports and tells clients, instead of reporting thinking', () => {
    const ws = makeClientSocket(`permission-mode-${crypto.randomUUID()}`)
    const sessionId = ws.data.sessionId
    handleWebSocket.open(ws)
    sessionStateStore.apply(sessionId, { type: 'permission_effective_reported', mode: 'default' })
    ws.sent.length = 0

    expect(
      translateCliMessage({ type: 'system', subtype: 'status', status: null, permissionMode: 'acceptEdits' }, sessionId),
    ).toEqual([])
    expect(getSessionState(sessionId)?.permission).toEqual({ desired: 'acceptEdits', effective: 'acceptEdits' })
    expect(ws.sent.map((payload) => JSON.parse(payload))).toContainEqual(expect.objectContaining({
      type: 'session_patch',
      changes: { permission: { desired: 'acceptEdits', effective: 'acceptEdits' } },
    }))
  })

  it('still treats a bare null status as the end of compaction', () => {
    const sessionId = `permission-mode-${crypto.randomUUID()}`

    sessionStateStore.apply(sessionId, { type: 'turn_started', at: 1 })
    sessionStateStore.apply(sessionId, { type: 'turn_activity_reported', activity: 'compacting' })

    expect(translateCliMessage({ type: 'system', subtype: 'status', status: null }, sessionId)).toEqual([])
    expect(getSessionState(sessionId)?.turn.activity).toBe('thinking')
  })
})

describe('the title input of a user message', () => {
  it('takes the title the client gives over the message, so a command with a folder path is not the title', () => {
    const content = '/slides /repo/dc_artifacts/grove Q3 results'
    expect(getTitleInputForUserMessage(content, parseSlashCommand(content), 'Q3 results')).toBe('Q3 results')
    expect(getTitleInputForUserMessage('/slides', parseSlashCommand('/slides'), 'Slides · Grove')).toBe('Slides · Grove')
  })

  it('falls back to the message without a title, and still reads a goal from its arguments', () => {
    expect(getTitleInputForUserMessage('fix the login', null, undefined)).toBe('fix the login')
    expect(getTitleInputForUserMessage('/goal ship it', parseSlashCommand('/goal ship it'), '  ')).toBe('ship it')
  })
})

describe('deliverUserTurn during CLI startup', () => {
  afterEach(() => {
    __resetWebSocketHandlerStateForTests()
    setServerEndpoint(null)
    mock.restore()
  })

  function setupStartupMocks(sessionId: string) {
    setServerEndpoint({ serverHost: '127.0.0.1', serverPort: 19999 })
    let running = false
    let outputCallback: ((msg: unknown) => void) | null = null
    let resolveStart: (() => void) | undefined
    let rejectStart: ((err: Error) => void) | undefined

    spyOn(sessionService, 'getSessionWorkDir').mockResolvedValue('/tmp/startup-test')
    spyOn(sessionService, 'getSessionRestoreInfo').mockResolvedValue(null)
    spyOn(sessionService, 'getSessionLaunchInfo').mockResolvedValue(null)
    spyOn(sessionService, 'getPendingReports').mockResolvedValue([])
    spyOn(conversationService, 'hasSession').mockImplementation((id) => id === sessionId && running)
    spyOn(conversationService, 'getGeneration').mockImplementation((id) => (id === sessionId && running ? 1 : 0))
    spyOn(conversationService, 'onOutput').mockImplementation((id, cb) => {
      if (id === sessionId) outputCallback = cb
    })
    spyOn(conversationService, 'removeOutputCallback').mockImplementation((id) => {
      if (id === sessionId) outputCallback = null
    })
    const startSession = spyOn(conversationService, 'startSession').mockImplementation((id) => {
      sessionStateStore.apply(id, { type: 'process_phase_changed', phase: 'starting', generation: 1 })
      return new Promise<number>((resolve, reject) => {
        resolveStart = () => {
          running = true
          sessionStateStore.apply(id, { type: 'process_phase_changed', phase: 'running', generation: 1 })
          resolve(1)
        }
        rejectStart = (err: Error) => {
          sessionStateStore.apply(id, { type: 'process_phase_changed', phase: 'failed', generation: 1 })
          reject(err)
        }
      })
    })
    const sentMessages: Array<{ content: string; priority?: string; origin?: unknown }> = []
    const sendMessage = spyOn(conversationService, 'sendMessage').mockImplementation(
      (_id, content, _attachments, _messageId, origin, _reports, priority) => {
        sentMessages.push({ content, priority, origin })
        return true
      },
    )
    const sendInterrupt = spyOn(conversationService, 'sendInterrupt').mockReturnValue(true)
    const stopSession = spyOn(conversationService, 'stopSession').mockImplementation(() => {})

    return {
      startSession,
      sendMessage,
      sendInterrupt,
      stopSession,
      sentMessages,
      emitCliOutput: (msg: unknown) => outputCallback?.(msg),
      finishStart: () => resolveStart?.(),
      failStart: (err: Error) => rejectStart?.(err),
    }
  }

  it('keeps turn in starting while CLI starts and preserves startedAt once running', async () => {
    const sessionId = `startup-phase-${crypto.randomUUID()}`
    const harness = setupStartupMocks(sessionId)

    const delivery = deliverUserTurn(sessionId, 'hello')
    await waitFor(() => harness.startSession.mock.calls.length === 1)

    const duringStartup = getSessionState(sessionId)?.turn
    expect(duringStartup?.phase).toBe('starting')
    expect(typeof duringStartup?.startedAt).toBe('number')

    harness.finishStart()
    const result = await delivery

    expect(result).toEqual({ ok: true })
    expect(getSessionState(sessionId)?.turn).toEqual({
      phase: 'running',
      startedAt: duringStartup?.startedAt,
      activity: 'thinking',
    })
  })

  it('returns turn to idle when CLI startup fails or sending reports CLI_NOT_RUNNING', async () => {
    const failedId = `startup-fail-${crypto.randomUUID()}`
    const failedHarness = setupStartupMocks(failedId)
    const failedDelivery = deliverUserTurn(failedId, 'hello')
    await waitFor(() => failedHarness.startSession.mock.calls.length === 1)
    expect(getSessionState(failedId)?.turn.phase).toBe('starting')

    failedHarness.failStart(new Error('spawn failed'))
    const failedResult = await failedDelivery
    expect(failedResult.ok).toBe(false)
    expect(getSessionState(failedId)?.turn.phase).toBe('idle')

    mock.restore()
    __resetWebSocketHandlerStateForTests()

    const notRunningId = `startup-not-running-${crypto.randomUUID()}`
    const notRunningHarness = setupStartupMocks(notRunningId)
    notRunningHarness.sendMessage.mockReturnValue(false)
    const notRunningDelivery = deliverUserTurn(notRunningId, 'hello')
    await waitFor(() => notRunningHarness.startSession.mock.calls.length === 1)
    notRunningHarness.finishStart()
    const notRunningResult = await notRunningDelivery

    expect(notRunningResult.ok).toBe(false)
    expect(notRunningResult.code).toBe('CLI_NOT_RUNNING')
    expect(getSessionState(notRunningId)?.turn.phase).toBe('idle')
  })

  it('stops cleanly during startup without killing the process or flashing back to running', async () => {
    const sessionId = `startup-stop-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    handleWebSocket.open(ws)
    const harness = setupStartupMocks(sessionId)

    const delivery = deliverUserTurn(sessionId, 'stop me')
    await waitFor(() => harness.startSession.mock.calls.length === 1)
    expect(getSessionState(sessionId)?.turn.phase).toBe('starting')

    handleWebSocket.message(ws, JSON.stringify({ type: 'stop_generation' }))
    expect(getSessionState(sessionId)?.turn.phase).toBe('idle')
    expect(harness.stopSession).not.toHaveBeenCalled()
    expect(harness.sendInterrupt).not.toHaveBeenCalled()

    harness.finishStart()
    const result = await delivery
    expect(result).toEqual({ ok: true })
    expect(harness.sentMessages).toHaveLength(1)
    expect(harness.sentMessages[0]?.content).toBe('stop me')
    expect(harness.sendInterrupt).toHaveBeenCalledWith(sessionId)
    expect(getSessionState(sessionId)?.turn.phase).toBe('idle')

    harness.emitCliOutput({ type: 'system', subtype: 'session_state_changed', state: 'running' })
    expect(getSessionState(sessionId)?.turn.phase).toBe('idle')

    harness.emitCliOutput({ type: 'result', is_error: true, result: 'Interrupted' })
    expect(getSessionState(sessionId)?.turn.phase).toBe('idle')
  })

  it('queues a second message sent during startup and delivers it after the first message', async () => {
    const sessionId = `startup-queue-${crypto.randomUUID()}`
    const harness = setupStartupMocks(sessionId)

    const first = deliverUserTurn(sessionId, 'first message')
    await waitFor(() => harness.startSession.mock.calls.length === 1)
    expect(getSessionState(sessionId)?.turn.phase).toBe('starting')

    const second = deliverUserTurn(sessionId, 'second message')
    harness.finishStart()

    expect(await first).toEqual({ ok: true })
    expect(await second).toEqual({ ok: true })
    expect(harness.sentMessages.map((entry) => [entry.content, entry.priority])).toEqual([
      ['first message', undefined],
      ['second message', 'later'],
    ])
  })

  it('discards a follow-up queued during startup when Stop is clicked', async () => {
    const sessionId = `startup-queue-stop-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    handleWebSocket.open(ws)
    const harness = setupStartupMocks(sessionId)

    const first = deliverUserTurn(sessionId, 'first message')
    await waitFor(() => harness.startSession.mock.calls.length === 1)
    expect(getSessionState(sessionId)?.turn.phase).toBe('starting')

    const second = deliverUserTurn(sessionId, 'follow-up message')
    handleWebSocket.message(ws, JSON.stringify({ type: 'stop_generation' }))
    expect(getSessionState(sessionId)?.turn.phase).toBe('idle')

    harness.finishStart()
    expect(await first).toEqual({ ok: true })
    expect(await second).toEqual({ ok: true })

    expect(harness.sentMessages.map((entry) => entry.content)).toEqual(['first message'])
    expect(harness.sendInterrupt).toHaveBeenCalledWith(sessionId)
    expect(getSessionState(sessionId)?.queuedMessages).toEqual([])
    expect(getSessionState(sessionId)?.turn.phase).toBe('idle')
  })

  it('does not re-trigger startup or duplicate errors for a follow-up queued during a failed startup', async () => {
    const sessionId = `startup-queue-fail-${crypto.randomUUID()}`
    const ws = makeClientSocket(sessionId)
    handleWebSocket.open(ws)
    const harness = setupStartupMocks(sessionId)

    const first = deliverUserTurn(sessionId, 'first message')
    await waitFor(() => harness.startSession.mock.calls.length === 1)
    expect(getSessionState(sessionId)?.turn.phase).toBe('starting')

    const second = deliverUserTurn(sessionId, 'follow-up message')
    harness.failStart(new Error('spawn failed'))

    expect((await first).ok).toBe(false)
    expect((await second).ok).toBe(false)
    expect(harness.startSession).toHaveBeenCalledTimes(1)
    expect(harness.sentMessages).toEqual([])
    expect(getSessionState(sessionId)?.queuedMessages).toEqual([])
    expect(getSessionState(sessionId)?.turn.phase).toBe('idle')
    const errorMessages = ws.sent.map((payload) => JSON.parse(payload)).filter((msg) => msg.type === 'error')
    expect(errorMessages).toHaveLength(1)
  })

  it('handles messages with origin set the same way during startup', async () => {
    const sessionId = `startup-origin-${crypto.randomUUID()}`
    const harness = setupStartupMocks(sessionId)
    const origin = { kind: 'session' as const, sessionId: 'parent-1', name: 'Parent', purpose: 'message' as const, summary: 'hi' }

    const delivery = deliverUserTurn(sessionId, 'from parent', { origin })
    await waitFor(() => harness.startSession.mock.calls.length === 1)
    expect(getSessionState(sessionId)?.turn.phase).toBe('starting')

    harness.finishStart()
    expect(await delivery).toEqual({ ok: true })
    expect(getSessionState(sessionId)?.turn.phase).toBe('running')
    expect(harness.sentMessages[0]?.origin).toEqual(origin)
  })
})
