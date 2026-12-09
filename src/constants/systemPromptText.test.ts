import { describe, expect, test } from 'bun:test'
import { AGENT_TOOL_NAME } from '../tools/AgentTool/constants.js'
import { ASK_USER_QUESTION_TOOL_NAME } from '../tools/AskUserQuestionTool/prompt.js'
import { TASK_CREATE_TOOL_NAME } from '../tools/TaskCreateTool/constants.js'
import { TASK_UPDATE_TOOL_NAME } from '../tools/TaskUpdateTool/constants.js'
import { restoreWorktreeSession } from '../utils/worktree.js'
import {
  computeEnvInfo,
  computeSimpleEnvInfo,
  getSessionSpecificGuidanceSection,
  getSimpleDoingTasksSection,
  getSimpleSystemSection,
  getSimpleToneAndStyleSection,
  getUsingYourToolsSection,
} from './prompts.js'

describe('system prompt text for DreamCoder', () => {
  test('help and feedback point to DreamCoder', () => {
    const text = getSimpleDoingTasksSection()

    expect(text).not.toContain('Claude Code')
    expect(text).toContain('/help')
    expect(text).toContain('https://github.com/GoDiao/dreamcoder/issues')
  })

  test('describes how replies are shown without a terminal font or clickable-link promises', () => {
    const text = `${getSimpleSystemSection()}\n${getSimpleToneAndStyleSection()}`

    expect(text).not.toContain('monospace')
    expect(text).not.toContain('CommonMark')
    expect(text).not.toContain('anthropics/claude-code')
    expect(text).not.toContain('clickable')
    expect(text).not.toContain('may not be shown directly')
    expect(text).toContain('GitHub-flavored Markdown')
  })

  test('lists the git line as a top-level environment bullet', async () => {
    const env = await computeSimpleEnvInfo('glm-5.1')

    expect(env).toContain('\n - Is a git repository: ')
    expect(env).not.toContain('  - Is a git repository')
    expect(env).toContain('You have been invoked in the following environment:\n')
  })

  test('names the git repository the same way in the sub-agent environment', async () => {
    const env = await computeEnvInfo('glm-5.1')

    expect(env).toContain('Is a git repository: ')
    expect(env).not.toContain('Is directory a git repo')
  })

  test('tells a sub-agent it runs in a worktree', async () => {
    restoreWorktreeSession({
      originalCwd: '/repo',
      worktreePath: '/repo-wt',
      worktreeName: 'wt',
      sessionId: 'test-session',
    })

    try {
      expect(await computeEnvInfo('glm-5.1')).toContain('Is a git worktree: Yes')
    } finally {
      restoreWorktreeSession(null)
    }
  })

  test('names the tool that marks a task complete', () => {
    const text = getUsingYourToolsSection(
      new Set([TASK_CREATE_TOOL_NAME, TASK_UPDATE_TOOL_NAME]),
    )

    expect(text).toContain('with the TaskCreate tool')
    expect(text).toContain('Mark each task as completed with the TaskUpdate tool')
  })

  test('names the AskUserQuestion and Glob or Grep tools', () => {
    const text =
      getSessionSpecificGuidanceSection(
        new Set([ASK_USER_QUESTION_TOOL_NAME, AGENT_TOOL_NAME]),
        [],
      ) ?? ''

    expect(text).toContain('use the AskUserQuestion tool to ask them')
    expect(text).toContain('the Glob or Grep tool directly')
  })
})
