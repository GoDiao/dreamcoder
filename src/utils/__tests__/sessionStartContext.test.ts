import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { randomUUID, type UUID } from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'

import {
  getLastEmittedDate,
  getOriginalCwd,
  getSessionId,
  getSessionStartContext,
  regenerateSessionId,
  setLastEmittedDate,
  setOriginalCwd,
  setSessionStartContext,
} from '../../bootstrap/state.js'
import { getLocalISODate } from '../../constants/common.js'
import {
  getSystemContext,
  getUserContext,
  getUserContextDate,
} from '../../context.js'
import { QueryEngine } from '../../QueryEngine.js'
import * as claudeApi from '../../services/api/claude.js'
import { getDefaultAppState } from '../../state/AppStateStore.js'
import type { SessionStartContext } from '../../types/logs.js'
import { resetGetMemoryFilesCache } from '../claudemd.js'
import { createFileStateCacheWithSizeLimit } from '../fileStateCache.js'
import { createAssistantMessage } from '../messages.js'
import {
  flushSessionStorage,
  getTranscriptPath,
  loadTranscriptFile,
  reAppendSessionMetadata,
  resetProjectForTesting,
  restoreSessionMetadata,
  saveSessionStartContext,
  setSessionFileForTesting,
} from '../sessionStorage.js'
import {
  clearContextCachesAfterRestore,
  processResumedConversation,
} from '../sessionRestore.js'
import { runPostCompactCleanup } from '../../services/compact/postCompactCleanup.js'

const GIT_STATUS = 'Current branch: main\n\nStatus:\n M src/context.ts'
const CLAUDE_MD = '# CLAUDE.md\n\nrecorded instruction files'
const RECORDED_DATE = '2001-02-03'

const recorded: SessionStartContext = {
  gitStatus: GIT_STATUS,
  claudeMd: CLAUDE_MD,
  isoDate: RECORDED_DATE,
}

async function contextEntries(
  filePath: string,
): Promise<SessionStartContext[]> {
  const content = await fs.readFile(filePath, 'utf-8').catch(() => '')
  return content
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { type: string; context?: SessionStartContext })
    .filter((entry) => entry.type === 'session-start-context')
    .map((entry) => entry.context!)
}

function resetSessionState(): void {
  resetProjectForTesting()
  setSessionStartContext(null)
  setLastEmittedDate(null)
  getSystemContext.cache.clear?.()
  getUserContext.cache.clear?.()
}

async function appendCompactBoundary(filePath: string): Promise<void> {
  await fs.appendFile(
    filePath,
    JSON.stringify({
      type: 'system',
      subtype: 'compact_boundary',
      content: 'Conversation compacted',
      isMeta: false,
      timestamp: new Date().toISOString(),
      uuid: randomUUID(),
      parentUuid: null,
      sessionId: getSessionId(),
      cwd: process.cwd(),
      userType: 'external',
      entrypoint: 'cli',
      version: '0.0.0',
      gitBranch: 'main',
      level: 'info',
      compactMetadata: { trigger: 'manual', preTokens: 0 },
    }) + '\n',
  )
}

function reply(content: string) {
  const message = createAssistantMessage({ content })
  message.message.model = 'claude-sonnet-4-5'
  return message
}

let tmpDir: string

describe('saveSessionStartContext', () => {
  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'session-start-context-'))
    resetSessionState()
  })

  afterEach(async () => {
    resetSessionState()
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  test('writes the recorded context once and skips an unchanged repeat', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)

    saveSessionStartContext(recorded)
    saveSessionStartContext({ ...recorded })

    expect(await contextEntries(filePath)).toEqual([recorded])
  })

  test('appends again when the context changes', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)

    saveSessionStartContext(recorded)
    const later = { ...recorded, gitStatus: 'Current branch: main\n\nStatus:\n(clean)' }
    saveSessionStartContext(later)

    expect(await contextEntries(filePath)).toEqual([recorded, later])
  })

  test('writes a context recorded before the file exists once the file is materialized', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')

    saveSessionStartContext(recorded)
    setSessionFileForTesting(filePath)
    reAppendSessionMetadata()
    reAppendSessionMetadata()

    expect(await contextEntries(filePath)).toEqual([recorded])
  })

  test('does not append the record again when metadata is re-appended', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)

    saveSessionStartContext(recorded)
    reAppendSessionMetadata()
    reAppendSessionMetadata()

    expect(await contextEntries(filePath)).toEqual([recorded])
  })

  test('reads the recorded context back for resume', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)

    saveSessionStartContext(recorded)

    const { sessionStartContexts } = await loadTranscriptFile(filePath)
    expect(sessionStartContexts.get(getSessionId() as UUID)).toEqual(recorded)
  })
})

describe('context restored from the transcript', () => {
  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'session-start-context-'))
    resetSessionState()
  })

  afterEach(async () => {
    resetSessionState()
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  test('reuses the recorded git status instead of reading the repository again', async () => {
    setSessionStartContext(recorded)

    const systemContext = await getSystemContext()

    expect(systemContext.gitStatus).toBe(GIT_STATUS)
  })

  test('reuses the recorded instruction files and date in the user context', async () => {
    setSessionStartContext(recorded)

    const userContext = await getUserContext()

    expect(userContext.claudeMd).toBe(CLAUDE_MD)
    expect(userContext.currentDate).toBe(`Today's date is ${RECORDED_DATE}.`)
  })

  test('provides the recorded ISO date for the user context', async () => {
    setSessionStartContext(recorded)

    expect(getUserContextDate()).toBe(RECORDED_DATE)
    expect((await getUserContext()).currentDate).toBe(
      `Today's date is ${RECORDED_DATE}.`,
    )
  })

  test('provides the fresh ISO date when nothing is recorded', async () => {
    expect(getUserContextDate()).toBe(getLocalISODate())
  })

  test('hands the recorded context to the context getters on resume', async () => {
    restoreSessionMetadata({ sessionStartContext: recorded })

    expect(getSessionStartContext()).toEqual(recorded)
    expect(getLastEmittedDate()).toBe(RECORDED_DATE)
    const systemContext = await getSystemContext()
    expect(systemContext.gitStatus).toBe(GIT_STATUS)
  })

  test('a restarted process sends the same session-start context', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)
    const beforeSystem = await getSystemContext()
    const beforeUser = await getUserContext()
    saveSessionStartContext({
      gitStatus: beforeSystem.gitStatus ?? null,
      claudeMd: beforeUser.claudeMd ?? null,
      isoDate: getLocalISODate(),
    })

    resetSessionState()
    const { sessionStartContexts } = await loadTranscriptFile(filePath)
    restoreSessionMetadata({
      sessionStartContext: sessionStartContexts.get(getSessionId() as UUID),
    })

    expect((await getSystemContext()).gitStatus).toEqual(beforeSystem.gitStatus)
    expect((await getUserContext()).currentDate).toBe(beforeUser.currentDate)
    expect((await getUserContext()).claudeMd).toBe(beforeUser.claudeMd)
  })

  test('a resumed process reads the recorded context even after prefetching the fresh one', async () => {
    await getSystemContext()
    await getUserContext()

    restoreSessionMetadata({ sessionStartContext: recorded })
    clearContextCachesAfterRestore()

    expect((await getSystemContext()).gitStatus).toBe(GIT_STATUS)
    expect((await getUserContext()).claudeMd).toBe(CLAUDE_MD)
    expect((await getUserContext()).currentDate).toBe(`Today's date is ${RECORDED_DATE}.`)
  })

  test('drops the cached and in-process context on compaction so the next turn records afresh', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)
    saveSessionStartContext(recorded)

    runPostCompactCleanup('repl_main_thread')

    expect(getSessionStartContext()).toBeNull()
    saveSessionStartContext(recorded)
    expect(await contextEntries(filePath)).toEqual([recorded, recorded])
  })

  test('drops the restored record on compaction so a re-append and reload do not bring it back', async () => {
    const filePath = path.join(tmpDir, 'session.jsonl')
    setSessionFileForTesting(filePath)
    saveSessionStartContext(recorded)

    resetSessionState()
    const loaded = await loadTranscriptFile(filePath)
    restoreSessionMetadata({
      sessionStartContext: loaded.sessionStartContexts.get(getSessionId() as UUID),
    })
    setSessionFileForTesting(filePath)
    await appendCompactBoundary(filePath)

    runPostCompactCleanup('repl_main_thread')
    reAppendSessionMetadata()

    expect(await contextEntries(filePath)).toEqual([recorded])
    const { sessionStartContexts } = await loadTranscriptFile(filePath)
    expect(sessionStartContexts.get(getSessionId() as UUID)).toBeUndefined()
  })

  test('restoring through processResumedConversation clears the prefetched fresh context', async () => {
    await getSystemContext()
    await getUserContext()

    await processResumedConversation(
      {
        messages: [],
        sessionId: getSessionId() as UUID,
        sessionStartContext: recorded,
      },
      { forkSession: true },
      {
        modeApi: null,
        mainThreadAgentDefinition: undefined,
        agentDefinitions: { activeAgents: [], allAgents: [] },
        currentCwd: process.cwd(),
        cliAgents: [],
        initialState: getDefaultAppState(),
      },
    )

    expect(getSessionStartContext()).toEqual(recorded)
    expect((await getSystemContext()).gitStatus).toBe(GIT_STATUS)
    expect((await getUserContext()).claudeMd).toBe(CLAUDE_MD)
    expect((await getUserContext()).currentDate).toBe(
      `Today's date is ${RECORDED_DATE}.`,
    )
  })

  test('takes the last date-change in history over the recorded start date', () => {
    restoreSessionMetadata({
      sessionStartContext: recorded,
      messages: [
        { type: 'attachment', attachment: { type: 'date_change', newDate: '2001-02-04' } },
        { type: 'attachment', attachment: { type: 'date_change', newDate: '2001-02-06' } },
      ],
    })

    expect(getLastEmittedDate()).toBe('2001-02-06')
  })

  test('falls back to the fresh values when nothing was recorded', async () => {
    const systemContext = await getSystemContext()
    const userContext = await getUserContext()

    expect(systemContext.gitStatus).toBeUndefined()
    expect(userContext.claudeMd).not.toBe(recorded.claudeMd)
    expect(userContext.currentDate).toBe(`Today's date is ${getLocalISODate()}.`)
    expect(getSessionStartContext()).toBeNull()
  })
})

describe('QueryEngine session-start context recording', () => {
  let modelSpy: ReturnType<typeof spyOn> | undefined
  const envKeys = ['ANTHROPIC_API_KEY', 'TEST_ENABLE_SESSION_PERSISTENCE'] as const
  let savedEnv: Partial<Record<(typeof envKeys)[number], string>>
  let savedOriginalCwd: string

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'session-start-context-'))
    resetSessionState()
    regenerateSessionId()
    savedOriginalCwd = getOriginalCwd()
    setOriginalCwd(tmpDir)
    resetGetMemoryFilesCache('session_start')
    savedEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]))
    process.env.ANTHROPIC_API_KEY = 'sk-test'
    process.env.TEST_ENABLE_SESSION_PERSISTENCE = '1'
    await fs.writeFile(
      path.join(tmpDir, 'CLAUDE.md'),
      '# CLAUDE.md\n\nrecorded instruction files',
    )
  })

  afterEach(async () => {
    modelSpy?.mockRestore()
    modelSpy = undefined
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) delete process.env[key]
      else process.env[key] = savedEnv[key]
    }
    setOriginalCwd(savedOriginalCwd)
    resetGetMemoryFilesCache('session_start')
    resetSessionState()
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  test('records the session-start context with the date the first request uses', async () => {
    modelSpy = spyOn(claudeApi, 'queryModelWithStreaming').mockImplementation(
      async function* () {
        yield reply('Done.')
      } as never,
    )
    let appState = getDefaultAppState()
    const engine = new QueryEngine({
      cwd: tmpDir,
      tools: [],
      commands: [],
      mcpClients: [],
      agents: [],
      canUseTool: async () => ({ behavior: 'allow' }) as never,
      getAppState: () => appState,
      setAppState: update => {
        appState = update(appState)
      },
      readFileCache: createFileStateCacheWithSizeLimit(10),
      userSpecifiedModel: 'claude-sonnet-4-5',
      maxTurns: 1,
    })

    for await (const message of engine.submitMessage('hello')) {
      void message
    }
    await flushSessionStorage()

    const { sessionStartContexts } = await loadTranscriptFile(getTranscriptPath())
    const saved = sessionStartContexts.get(getSessionId() as UUID)
    expect(saved?.isoDate).toBe(getLocalISODate())
    expect(saved?.claudeMd).toContain('recorded instruction files')
    expect(saved?.gitStatus).toBeNull()
    expect((await getUserContext()).currentDate).toBe(
      `Today's date is ${saved?.isoDate}.`,
    )
  })
})
