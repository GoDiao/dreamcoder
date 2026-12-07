import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { getGitStatus, getSystemContext } from '../../context.js'
import { runPostCompactCleanup } from '../../services/compact/postCompactCleanup.js'
import * as execFileNoThrowModule from '../execFileNoThrow.js'
import * as gitModule from '../git.js'

// getGitStatus() bails out under NODE_ENV === 'test'. These tests exercise the
// real builder, so run it as a normal process and restore afterwards.
const originalNodeEnv = process.env.NODE_ENV

let branch = 'main'
let status = ''

const isGitSpy = spyOn(gitModule, 'getIsGit').mockResolvedValue(true)
const branchSpy = spyOn(gitModule, 'getBranch').mockImplementation(async () => branch)
const defaultBranchSpy = spyOn(gitModule, 'getDefaultBranch').mockResolvedValue('main')
const gitExeSpy = spyOn(gitModule, 'gitExe').mockReturnValue('git')

const execSpy = spyOn(execFileNoThrowModule, 'execFileNoThrow').mockImplementation(
  async (_file: string, args: string[]) => {
    if (args.includes('status')) {
      return { stdout: status, stderr: '', code: 0 }
    }
    if (args.includes('log')) {
      return { stdout: 'abc1234 Initial commit', stderr: '', code: 0 }
    }
    if (args.includes('config')) {
      return { stdout: 'Test User', stderr: '', code: 0 }
    }
    return { stdout: '', stderr: '', code: 0 }
  },
)

beforeEach(() => {
  branch = 'main'
  status = ''
  process.env.NODE_ENV = 'development'
  getGitStatus.cache.clear?.()
  getSystemContext.cache.clear?.()
})

afterEach(() => {
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV
  } else {
    process.env.NODE_ENV = originalNodeEnv
  }
})

afterAll(() => {
  for (const spy of [isGitSpy, branchSpy, defaultBranchSpy, gitExeSpy, execSpy]) {
    spy.mockRestore()
  }
})

describe('git status after compaction', () => {
  test('a main-thread compaction recomputes the git status in the system context', async () => {
    const before = await getSystemContext()
    expect(before.gitStatus).toContain('Current branch: main')
    expect(before.gitStatus).toContain('(clean)')

    branch = 'fix/compact-git-status'
    status = ' M src/context.ts'

    runPostCompactCleanup('repl_main_thread')

    const after = await getSystemContext()
    expect(after.gitStatus).toContain('Current branch: fix/compact-git-status')
    expect(after.gitStatus).toContain('M src/context.ts')
    expect(after.gitStatus).not.toBe(before.gitStatus)
  })

  test('a non-compaction turn keeps the cached snapshot', async () => {
    const before = await getSystemContext()
    expect(before.gitStatus).toContain('Current branch: main')

    branch = 'unrelated/branch'
    status = ' D src/old.ts'

    const after = await getSystemContext()
    expect(after).toBe(before)
    expect(after.gitStatus).toContain('Current branch: main')
  })

  test('a subagent compaction leaves the main thread snapshot alone', async () => {
    const before = await getSystemContext()

    branch = 'unrelated/branch'
    status = ' D src/old.ts'
    runPostCompactCleanup('agent:custom')

    const after = await getSystemContext()
    expect(after.gitStatus).toBe(before.gitStatus)
  })
})
