import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { getDefaultAppState } from '../state/AppStateStore.js'
import type { ToolUseContext } from '../Tool.js'
import { processAtMentionedFiles } from './attachments.js'

const workDir = mkdtempSync(join(tmpdir(), 'at-mention-'))
const target = join(workDir, 'App.tsx')
const lines = Array.from({ length: 12 }, (_, index) => `const line${index + 1} = ${index + 1}`)
writeFileSync(target, `${lines.join('\n')}\n`)

function context(): ToolUseContext {
  return {
    abortController: new AbortController(),
    readFileState: new Map(),
    getAppState: () => getDefaultAppState(),
    setAppState: () => {},
    options: {
      commands: [],
      debug: false,
      mainLoopModel: 'test-model',
      tools: [],
      verbose: false,
      thinkingConfig: { type: 'disabled' },
      mcpClients: [],
      mcpResources: {},
      isNonInteractiveSession: true,
      agentDefinitions: { activeAgents: [], allAgents: [] },
    },
  } as unknown as ToolUseContext
}

function textOf(attachment: unknown): string {
  const file = (attachment as { content?: { file?: { content?: string } } }).content?.file
  return file?.content ?? ''
}

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true })
})

describe('processAtMentionedFiles', () => {
  test('reads only the lines a mention asks for', async () => {
    const attachments = await processAtMentionedFiles(`look at @"${target}#L10-12" please`, context())

    expect(attachments).toHaveLength(1)
    const file = (attachments[0] as { content: { file: { content: string; numLines: number; startLine: number } } })
      .content.file
    expect(file.startLine).toBe(10)
    expect(file.numLines).toBe(3)
    expect(file.content).toBe('const line10 = 10\nconst line11 = 11\nconst line12 = 12')
  })

  test('reads a single selected line as one line', async () => {
    const attachments = await processAtMentionedFiles(`look at @"${target}#L4" please`, context())

    expect(attachments).toHaveLength(1)
    const file = (attachments[0] as { content: { file: { content: string; numLines: number; startLine: number } } })
      .content.file
    expect(file.startLine).toBe(4)
    expect(file.numLines).toBe(1)
    expect(file.content).toBe('const line4 = 4')
  })

  test('reads the whole file when the mention has no range', async () => {
    const attachments = await processAtMentionedFiles(`look at @"${target}" please`, context())

    expect(attachments).toHaveLength(1)
    const text = textOf(attachments[0])
    expect(text).toContain('const line1 = 1')
    expect(text).toContain('const line12 = 12')
  })
})
