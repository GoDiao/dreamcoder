import { describe, expect, test } from 'bun:test'
import { formatUserContext } from '../api.js'
import { getClaudeMds, getClaudeMdsForSubagent, type MemoryFileInfo } from '../claudemd.js'

const projectFile = { path: '/repo/CLAUDE.md', type: 'Project', content: 'Commit messages in English.' } as MemoryFileInfo
const memoryIndex = { path: '/mem/MEMORY.md', type: 'AutoMem', content: '- [Uses npm](npm.md)' } as MemoryFileInfo
const managedFile = { path: '/etc/claude-code/CLAUDE.md', type: 'Managed', content: 'Follow organization policy.' } as MemoryFileInfo

describe('context attached to the first user message', () => {
  test('is presented as automatic context, not as possibly irrelevant', () => {
    const text = formatUserContext({ claudeMd: getClaudeMds([projectFile]), currentDate: "Today's date is 2026-11-18." })

    expect(text).not.toContain('may or may not be relevant')
    expect(text).not.toContain('should not respond to this context')
    expect(text).toContain('attached automatically')
    expect(text).toContain("It is not part of the user's message")
    expect(text).toStartWith('<system-reminder>\n')
    expect(text).toEndWith('\n</system-reminder>\n')
    expect(text).not.toMatch(/\n {2,}\S/)
  })

  test('instruction files in subdirectories are announced', () => {
    const nestedFile = {
      path: '/repo/packages/api/CLAUDE.md',
      type: 'Project',
      content: 'Queries go through the query builder.',
    } as MemoryFileInfo

    const text = getClaudeMds([projectFile, nestedFile])
    const announcement = text.match(
      /Instruction files may also sit in subdirectories[^.]*\./,
    )

    expect(announcement).not.toBeNull()
    expect(text.indexOf(announcement![0])).toBeLessThan(
      text.indexOf('Queries go through the query builder.'),
    )
  })

  test("instruction files yield to the user's own messages", () => {
    const text = getClaudeMds([projectFile])

    expect(text).toContain("the user's messages take precedence")
    expect(text).not.toContain('follow them exactly as written')
  })

  test('the memory index is not placed under the instruction preface', () => {
    const text = getClaudeMds([projectFile, memoryIndex])
    const memoryAt = text.indexOf('/mem/MEMORY.md')
    const indexPrefaceAt = text.indexOf('The memory index below is not an instruction file')

    expect(indexPrefaceAt).toBeGreaterThan(text.indexOf('Commit messages in English.'))
    expect(indexPrefaceAt).toBeLessThan(memoryAt)
  })

  test('with only a memory index there is no instruction preface', () => {
    const text = getClaudeMds([memoryIndex])

    expect(text).not.toContain('Codebase and user instructions')
    expect(text).toContain('/mem/MEMORY.md')
  })

  test('managed instruction files are labeled as organization-managed', () => {
    const text = getClaudeMds([managedFile])

    expect(text).toContain('(organization-managed instructions)')
    expect(text).not.toContain("user's private global instructions")
  })

  test('subagents get the instruction files without the memory index', () => {
    const text = getClaudeMdsForSubagent([projectFile, memoryIndex])

    expect(text).toContain('Commit messages in English.')
    expect(text).not.toContain('MEMORY.md')
  })
})
