import { describe, expect, it, vi } from 'vitest'
import { buildEditableContextMenuTemplate, installEditableContextMenu, type EditableContextMenuParams } from './editContextMenu'

function makeParams(
  isEditable: boolean,
  overrides: Partial<EditableContextMenuParams['editFlags']> = {},
): EditableContextMenuParams {
  return {
    isEditable,
    editFlags: {
      canUndo: true,
      canRedo: false,
      canCut: true,
      canCopy: true,
      canPaste: true,
      canDelete: false,
      canSelectAll: true,
      canEditRichly: false,
      ...overrides,
    },
  }
}

describe('editContextMenu', () => {
  it('returns the native edit menu template with enabled flags for editable targets', () => {
    const template = buildEditableContextMenuTemplate(
      makeParams(true, { canUndo: false, canRedo: true, canCut: false, canCopy: true, canPaste: false, canSelectAll: true }),
    )
    expect(template).toEqual([
      { role: 'undo', enabled: false },
      { role: 'redo', enabled: true },
      { type: 'separator' },
      { role: 'cut', enabled: false },
      { role: 'copy', enabled: true },
      { role: 'paste', enabled: false },
      { type: 'separator' },
      { role: 'selectAll', enabled: true },
    ])
  })

  it('returns null for non-editable targets', () => {
    expect(buildEditableContextMenuTemplate(makeParams(false))).toBeNull()
  })

  it('pops up the menu only when webContents context-menu target is editable', () => {
    let listener: ((_event: unknown, params: EditableContextMenuParams) => void) | undefined
    const contents = {
      on: (_event: 'context-menu', cb: (_event: unknown, params: EditableContextMenuParams) => void) => {
        listener = cb
      },
    }
    const popupMenu = vi.fn()
    installEditableContextMenu(contents, popupMenu)

    listener?.({}, makeParams(false))
    expect(popupMenu).not.toHaveBeenCalled()

    listener?.({}, makeParams(true, { canUndo: true, canRedo: false, canCut: true, canCopy: false, canPaste: true, canSelectAll: false }))
    expect(popupMenu).toHaveBeenCalledOnce()
    expect(popupMenu).toHaveBeenCalledWith([
      { role: 'undo', enabled: true },
      { role: 'redo', enabled: false },
      { type: 'separator' },
      { role: 'cut', enabled: true },
      { role: 'copy', enabled: false },
      { role: 'paste', enabled: true },
      { type: 'separator' },
      { role: 'selectAll', enabled: false },
    ])
  })
})
