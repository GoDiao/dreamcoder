import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getCwdState, getIsInteractive, getOriginalCwd, setCwdState, setIsInteractive, setOriginalCwd } from '../../bootstrap/state.js'
import { drainSdkEvents } from '../../utils/sdkEventQueue.js'
import type { WorktreeSession } from '../../utils/worktree.js'

const state = {
  current: null as WorktreeSession | null,
  createdPath: '',
  keepCalled: false,
}

mock.module('../../utils/worktree.js', () => ({
  createWorktreeForSession: async (sessionId: string, slug: string): Promise<WorktreeSession> => ({
    originalCwd: state.current?.originalCwd ?? '',
    worktreePath: state.createdPath,
    worktreeName: slug,
    worktreeBranch: `worktree-${slug}`,
    sessionId,
  }),
  getCurrentWorktreeSession: () => state.current,
  validateWorktreeSlug: () => {},
  keepWorktree: async () => {
    state.keepCalled = true
  },
  cleanupWorktree: async () => {},
  killTmuxSession: async () => {},
}))

mock.module('../../utils/sessionStorage.js', () => ({
  saveWorktreeState: () => {},
}))

import { EnterWorktreeTool } from './EnterWorktreeTool.js'
import { ExitWorktreeTool } from '../ExitWorktreeTool/ExitWorktreeTool.js'

let originalDir: string
let worktreeDir: string
let wasInteractive: boolean
let savedProcessCwd: string
let savedCwdState: string
let savedOriginalCwd: string

function reportedDirectories(): string[] {
  return drainSdkEvents()
    .filter((event) => event.subtype === 'workspace_changed')
    .map((event) => (event as { cwd: string }).cwd)
}

beforeEach(() => {
  wasInteractive = getIsInteractive()
  savedProcessCwd = process.cwd()
  savedCwdState = getCwdState()
  savedOriginalCwd = getOriginalCwd()
  setIsInteractive(false)
  drainSdkEvents()
  state.current = null
  state.keepCalled = false
  originalDir = mkdtempSync(join(tmpdir(), 'dc-original-'))
  worktreeDir = mkdtempSync(join(tmpdir(), 'dc-worktree-'))
  state.createdPath = worktreeDir
  process.chdir(originalDir)
})

afterEach(() => {
  process.chdir(savedProcessCwd)
  setCwdState(savedCwdState)
  setOriginalCwd(savedOriginalCwd)
  rmSync(originalDir, { recursive: true, force: true })
  rmSync(worktreeDir, { recursive: true, force: true })
  drainSdkEvents()
  setIsInteractive(wasInteractive)
})

describe('the worktree tools report the directory they move the session to', () => {
  test('EnterWorktree reports the worktree path the server and desktop have to follow', async () => {
    const tool = EnterWorktreeTool as unknown as { call(input: { name?: string }): Promise<unknown> }

    await tool.call({ name: 'try' })

    expect(reportedDirectories()).toEqual([worktreeDir])
  })

  test('ExitWorktree reports the original directory the session returns to', async () => {
    state.current = {
      originalCwd: originalDir,
      worktreePath: worktreeDir,
      worktreeName: 'try',
      worktreeBranch: 'worktree-try',
      sessionId: 'session-1',
    }

    const tool = ExitWorktreeTool as unknown as { call(input: { action: 'keep' | 'remove' }): Promise<unknown> }
    await tool.call({ action: 'keep' })

    expect(state.keepCalled).toBe(true)
    expect(reportedDirectories()).toEqual([originalDir])
  })
})
