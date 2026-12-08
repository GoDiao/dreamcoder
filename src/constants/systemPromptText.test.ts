import { describe, expect, test } from 'bun:test'
import {
  getSimpleDoingTasksSection,
  getSimpleSystemSection,
  getSimpleToneAndStyleSection,
  getSummarizeToolResultsSection,
  getSystemPrompt,
} from './prompts.js'
import { clearSystemPromptSectionState } from '../bootstrap/state.js'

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
  }, 30000)

  test('the section stays for builds whose cached microcompact clears old results', () => {
    expect(getSummarizeToolResultsSection(false)).toBeNull()
    expect(getSummarizeToolResultsSection(true)).toContain('original tool result may be cleared later')
  })
})
