import { describe, expect, test } from 'bun:test'
import { AGENT_TOOL_NAME } from '../tools/AgentTool/constants.js'
import { ASK_USER_QUESTION_TOOL_NAME } from '../tools/AskUserQuestionTool/prompt.js'
import { TASK_CREATE_TOOL_NAME } from '../tools/TaskCreateTool/constants.js'
import { TASK_UPDATE_TOOL_NAME } from '../tools/TaskUpdateTool/constants.js'
import { clearSystemPromptSectionState } from '../bootstrap/state.js'
import {
  getCurrentWorktreeSession,
  restoreWorktreeSession,
} from '../utils/worktree.js'
import {
  computeEnvInfo,
  getSessionSpecificGuidanceSection,
  getSimpleDoingTasksSection,
  getSimpleSystemSection,
  getSimpleToneAndStyleSection,
  getSystemPrompt,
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

  test('an external build does not send the summarize_tool_results section', async () => {
    const previousKey = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = 'sk-test'
    try {
      const sections = await getSystemPrompt([], 'glm-5.1')

      expect(sections.join('\n\n')).not.toContain('original tool result may be cleared later')
    } finally {
      if (previousKey === undefined) delete process.env.ANTHROPIC_API_KEY
      else process.env.ANTHROPIC_API_KEY = previousKey
      clearSystemPromptSectionState()
    }
  })

  test('lists the git line as a top-level environment bullet', async () => {
    const env = await computeEnvInfo('glm-5.1', undefined, {
      includeAppHostLine: true,
    })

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
      expect(await computeEnvInfo('glm-5.1')).toContain('This is a git worktree')
    } finally {
      restoreWorktreeSession(null)
    }
  })

  test('tells a sub-agent about the worktree its caller isolated it in', async () => {
    const env = await computeEnvInfo('glm-5.1', undefined, {
      worktreePath: '/repo-wt',
    })

    expect(env).toContain(
      'This is a git worktree — an isolated copy of the repository. Run all commands from this directory. Do NOT `cd` to the original repository root.',
    )
  })

  test('says nothing about a worktree when no session is in one', async () => {
    const previous = getCurrentWorktreeSession()
    restoreWorktreeSession(null)

    try {
      expect(await computeEnvInfo('glm-5.1')).not.toContain('git worktree')
    } finally {
      restoreWorktreeSession(previous)
    }
  })

  test('names the tool that marks a task complete', () => {
    const text = getUsingYourToolsSection(
      new Set([TASK_CREATE_TOOL_NAME, TASK_UPDATE_TOOL_NAME]),
    )

    expect(text).toContain('with the TaskCreate tool')
    expect(text).toContain('Mark each task as completed with the TaskUpdate tool')
  })

  test('points TaskCreate at TaskUpdate when only TaskCreate is enabled', () => {
    const text = getUsingYourToolsSection(new Set([TASK_CREATE_TOOL_NAME]))

    expect(text).toContain('with the TaskCreate tool')
    expect(text).toContain('Mark each task as completed with the TaskUpdate tool')
  })

  test('names the Bash tool in the dedicated-tool guidance', () => {
    const text = getUsingYourToolsSection(
      new Set([TASK_CREATE_TOOL_NAME, TASK_UPDATE_TOOL_NAME]),
    )

    expect(text).toContain('Do NOT use the Bash tool to run commands')
    expect(text).toContain('Reserve using the Bash tool exclusively')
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
