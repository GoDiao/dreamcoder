import { createPortal } from 'react-dom'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'
import { describe, expect, it, vi } from 'vitest'
import { ActionMenu, RowActionMenu } from './ActionMenu'

function Harness({ disabled, onRename = () => undefined, onBatch = () => undefined }: { disabled?: boolean; onRename?: () => void; onBatch?: () => void }) {
  return (
    <RowActionMenu disabled={disabled} triggerLabel="Actions" actions={[
      { id: 'rename', label: 'Rename', onSelect: onRename, afterClose: true },
      { id: 'copy', label: 'Copy', onSelect: () => undefined },
      { id: 'batch', label: 'Batch manage', onSelect: onBatch },
    ]}>
      {(trigger) => <div><button>Open row</button>{trigger}</div>}
    </RowActionMenu>
  )
}

describe('RowActionMenu', () => {
  it('opens a context menu with Shift+F10 and restores the row focus on Escape', async () => {
    render(<Harness />)
    const row = screen.getByRole('button', { name: 'Open row' })
    act(() => row.focus())
    fireEvent.keyDown(row, { key: 'F10', shiftKey: true })
    const rename = await screen.findByRole('menuitem', { name: 'Rename' })
    await waitFor(() => expect(rename).toHaveFocus())
    fireEvent.keyDown(rename, { key: 'Escape' })
    await waitFor(() => expect(row).toHaveFocus())
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('returns focus before running an action selected from the dropdown', async () => {
    const focusAtAction = vi.fn()
    render(<Harness onRename={() => focusAtAction(document.activeElement)} />)
    const trigger = screen.getByRole('button', { name: 'Actions' })
    act(() => trigger.focus())
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    const rename = await screen.findByRole('menuitem', { name: 'Rename' })
    await waitFor(() => expect(rename).toHaveFocus())
    fireEvent.keyDown(rename, { key: 'Enter' })
    await waitFor(() => expect(focusAtAction).toHaveBeenCalledExactlyOnceWith(trigger))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('provides the same actions for a pointer context menu', () => {
    render(<Harness />)
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Open row' }), { clientX: 500, clientY: 300 })
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Rename', 'Copy', 'Batch manage'])
  })

  it.each(['dropdown', 'context'])('selects a multiword action from the %s menu', async (entry) => {
    const onBatch = vi.fn()
    render(<Harness onBatch={onBatch} />)
    if (entry === 'dropdown') {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Actions' }), { key: 'ArrowDown' })
    } else {
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Open row' }))
    }
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Batch manage' }))
    expect(onBatch).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('keeps standalone operation labels accessible and selects them with the keyboard', async () => {
    const onSelect = vi.fn()
    render(<ActionMenu label="Project actions" trigger={<button>Project actions</button>} actions={[
      { id: 'existing', label: 'Use existing folder', onSelect },
    ]} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Project actions' }), { key: 'ArrowDown' })
    const item = await screen.findByRole('menuitem', { name: 'Use existing folder' })
    await waitFor(() => expect(item).toHaveFocus())
    fireEvent.keyDown(item, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it('shows a single-choice submenu with the current choice checked and reports a new choice', async () => {
    const onChange = vi.fn()
    const onSelect = vi.fn()
    render(<ActionMenu label="Browser actions" trigger={<button>Browser actions</button>} actions={[
      { id: 'engine', label: 'Search engine', value: 'google', onChange, options: [
        { value: 'bing', label: 'Bing' },
        { value: 'google', label: 'Google' },
      ] },
      { id: 'clear', label: 'Clear data', separatorBefore: true, onSelect },
    ]} />)
    const trigger = screen.getByRole('button', { name: 'Browser actions' })
    act(() => trigger.focus())
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    const parent = await screen.findByRole('menuitem', { name: 'Search engine' })
    await waitFor(() => expect(parent).toHaveFocus())
    fireEvent.keyDown(parent, { key: 'ArrowRight' })

    expect(await screen.findByRole('menuitemradio', { name: 'Google' })).toHaveAttribute('aria-checked', 'true')
    const bing = screen.getByRole('menuitemradio', { name: 'Bing' })
    expect(bing).toHaveAttribute('aria-checked', 'false')
    fireEvent.keyDown(bing, { key: 'Enter' })

    expect(onChange).toHaveBeenCalledExactlyOnceWith('bing')
    expect(onSelect).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
  })

  it('disables both menu entry points during batch selection', () => {
    render(<Harness disabled />)
    expect(screen.queryByRole('button', { name: 'Actions' })).not.toBeInTheDocument()
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Open row' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('anchors keyboard-opened menus on a selectable region to the active text selection', async () => {
    render(
      <RowActionMenu
        selectable
        actions={[{ id: 'copy', label: 'Copy', onSelect: () => undefined }]}
      >
        {() => <div tabIndex={0}>Selectable paragraph text</div>}
      </RowActionMenu>,
    )

    const region = screen.getByText('Selectable paragraph text')
    vi.spyOn(region, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 200, 40))

    act(() => region.focus())

    const textNode = region.firstChild as Text
    const range = document.createRange()
    range.setStart(textNode, 0)
    range.setEnd(textNode, 10)
    const selectionRect = new DOMRect(320, 140, 90, 24)
    Object.assign(range, {
      getClientRects: () => [selectionRect],
      getBoundingClientRect: () => selectionRect,
    })
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)

    const dispatched: Array<{ clientX: number; clientY: number }> = []
    region.addEventListener('contextmenu', (event) => {
      dispatched.push({ clientX: event.clientX, clientY: event.clientY })
    })

    fireEvent.keyDown(region, { key: 'ContextMenu' })

    expect(await screen.findByRole('menuitem', { name: 'Copy' })).toBeInTheDocument()
    expect(dispatched).toEqual([{ clientX: 320, clientY: 164 }])
    selection?.removeAllRanges()
  })

  it('ignores pointer and keyboard context menu events bubbling from a portal', async () => {
    render(
      <RowActionMenu
        selectable
        actions={[{ id: 'copy', label: 'Copy', onSelect: () => undefined }]}
      >
        {() => (
          <div tabIndex={0}>
            <span>Inside region</span>
            {createPortal(<button type="button">Portaled control</button>, document.body)}
          </div>
        )}
      </RowActionMenu>,
    )

    const portaled = screen.getByRole('button', { name: 'Portaled control' })
    fireEvent.contextMenu(portaled, { clientX: 40, clientY: 40 })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.keyDown(portaled, { key: 'ContextMenu' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.keyDown(portaled, { key: 'F10', shiftKey: true })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    const inside = screen.getByText('Inside region')
    fireEvent.contextMenu(inside, { clientX: 100, clientY: 100 })
    expect(await screen.findByRole('menuitem', { name: 'Copy' })).toBeInTheDocument()

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Copy' }), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())

    const region = inside.parentElement as HTMLElement
    act(() => region.focus())
    fireEvent.keyDown(region, { key: 'ContextMenu' })
    expect(await screen.findByRole('menuitem', { name: 'Copy' })).toBeInTheDocument()
  })
})
