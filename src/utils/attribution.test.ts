import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getSimplePrompt } from '../tools/BashTool/prompt.js'
import { getAttributionTexts } from './attribution.js'
import { resetSettingsCache } from './settings/settingsCache.js'

const ATTRIBUTION = '🤖 Generated with DreamCoder'

let configDir: string
let savedConfigDir: string | undefined
let savedGitInstructions: string | undefined

function writeUserSettings(settings: Record<string, unknown>): void {
  writeFileSync(join(configDir, 'settings.json'), JSON.stringify(settings))
  resetSettingsCache()
}

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), 'dreamcoder-attribution-'))
  savedConfigDir = process.env.DREAMCODER_CONFIG_DIR
  savedGitInstructions = process.env.CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS
  process.env.DREAMCODER_CONFIG_DIR = configDir
  delete process.env.CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS
  resetSettingsCache()
})

afterEach(() => {
  if (savedConfigDir === undefined) delete process.env.DREAMCODER_CONFIG_DIR
  else process.env.DREAMCODER_CONFIG_DIR = savedConfigDir
  if (savedGitInstructions === undefined) delete process.env.CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS
  else process.env.CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS = savedGitInstructions
  rmSync(configDir, { recursive: true, force: true })
  resetSettingsCache()
})

describe('commit and pull request attribution', () => {
  test('defaults to DreamCoder for every commit and pull request', () => {
    const texts = getAttributionTexts()

    expect(texts).toEqual({ commit: ATTRIBUTION, pr: ATTRIBUTION })
    expect(texts.commit).not.toContain('Co-Authored-By')
    expect(texts.commit).not.toContain('Claude')
    expect(texts.pr).not.toContain('Claude')
  })

  test('is empty when the attribution setting is off', () => {
    writeUserSettings({ attribution: { commit: '', pr: '' } })

    expect(getAttributionTexts()).toEqual({ commit: '', pr: '' })
  })

  test('falls back to the DreamCoder text for a field the setting leaves unset', () => {
    writeUserSettings({ attribution: { commit: '' } })

    expect(getAttributionTexts()).toEqual({ commit: '', pr: ATTRIBUTION })
  })
})

describe('Bash tool description', () => {
  test('shows the DreamCoder attribution while it is on', () => {
    const prompt = getSimplePrompt()

    expect(prompt).toContain(ATTRIBUTION)
    expect(prompt).not.toContain('Co-Authored-By')
    expect(prompt).not.toContain('Generated with Claude Code')
  })

  test('shows no attribution while it is off', () => {
    writeUserSettings({ attribution: { commit: '', pr: '' } })

    const prompt = getSimplePrompt()

    expect(prompt).not.toContain('Generated with DreamCoder')
    expect(prompt).not.toContain('Co-Authored-By')
    expect(prompt).not.toContain('Generated with Claude Code')
  })
})
