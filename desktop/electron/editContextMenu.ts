import type { ContextMenuParams, MenuItemConstructorOptions } from 'electron'

export type EditableContextMenuParams = Pick<ContextMenuParams, 'isEditable' | 'editFlags'>

export function buildEditableContextMenuTemplate(
  params: EditableContextMenuParams,
): MenuItemConstructorOptions[] | null {
  if (!params.isEditable) return null
  const { editFlags } = params
  return [
    { role: 'undo', enabled: editFlags.canUndo },
    { role: 'redo', enabled: editFlags.canRedo },
    { type: 'separator' },
    { role: 'cut', enabled: editFlags.canCut },
    { role: 'copy', enabled: editFlags.canCopy },
    { role: 'paste', enabled: editFlags.canPaste },
    { type: 'separator' },
    { role: 'selectAll', enabled: editFlags.canSelectAll },
  ]
}

export function installEditableContextMenu(
  contents: {
    on: (
      event: 'context-menu',
      listener: (_event: unknown, params: EditableContextMenuParams) => void,
    ) => void
  },
  popupMenu: (template: MenuItemConstructorOptions[]) => void,
) {
  contents.on('context-menu', (_event, params) => {
    const template = buildEditableContextMenuTemplate(params)
    if (!template) return
    popupMenu(template)
  })
}
