import type { MouseEvent } from 'react'
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getSelectionAnchor, isPointInRange, readComposedRange, useQuoteSelection } from './selectionPopover'

afterEach(() => vi.restoreAllMocks())

describe('chat selection anchor', () => {
  it('anchors to the first visible selected line instead of the multiline bounding box', () => {
    const range = document.createRange()
    Object.assign(range, {
      getClientRects: () => [new DOMRect(), new DOMRect(90, 120, 180, 20), new DOMRect(40, 160, 600, 20)],
      getBoundingClientRect: () => new DOMRect(40, 120, 600, 60),
    })
    expect(getSelectionAnchor(range, { clientX: 620, clientY: 180 })).toEqual({ x: 90, y: 120, width: 180, height: 60 })
  })

  it('uses the range bounds when individual line rectangles are unavailable', () => {
    const range = document.createRange()
    Object.assign(range, { getBoundingClientRect: () => new DOMRect(80, 60, 150, 20) })
    expect(getSelectionAnchor(range, { clientX: 200, clientY: 80 })).toEqual({ x: 80, y: 60, width: 150, height: 20 })
  })

  it('falls back to the selection gesture position when the range has no geometry', () => {
    const range = document.createRange()
    Object.assign(range, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() })
    expect(getSelectionAnchor(range, { clientX: 70, clientY: 90 })).toEqual({ x: 70, y: 90, width: 0, height: 0 })
  })
})

describe('quote selection', () => {
  function shadowSurface() {
    const root = document.createElement('div')
    const host = document.createElement('diffs-container')
    const shadow = host.attachShadow({ mode: 'open' })
    root.append(host)
    document.body.append(root)
    return { root, shadow }
  }

  it('stays open while the selection lives inside a shadow root', () => {
    const { root, shadow } = shadowSurface()
    Object.defineProperty(shadow, 'getSelection', { value: () => ({ isCollapsed: false }) })
    vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: true } as Selection)
    const { result } = renderHook(() => useQuoteSelection(() => ({ text: 'quoted' }), 'key'))
    act(() => result.current.onMouseDown({ button: 0, currentTarget: root } as unknown as MouseEvent<HTMLElement>))
    act(() => { document.dispatchEvent(new MouseEvent('mouseup')) })
    act(() => { document.dispatchEvent(new Event('selectionchange')) })
    expect(result.current.selection).toEqual({ text: 'quoted' })
    root.remove()
  })

  it('closes once the selection collapses', () => {
    const { root, shadow } = shadowSurface()
    Object.defineProperty(shadow, 'getSelection', { value: () => ({ isCollapsed: true }) })
    vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: true } as Selection)
    const { result } = renderHook(() => useQuoteSelection(() => ({ text: 'quoted' }), 'key'))
    act(() => result.current.onMouseDown({ button: 0, currentTarget: root } as unknown as MouseEvent<HTMLElement>))
    act(() => { document.dispatchEvent(new MouseEvent('mouseup')) })
    act(() => { document.dispatchEvent(new Event('selectionchange')) })
    expect(result.current.selection).toBeNull()
    root.remove()
  })

  it('reads the selection when the drag that started inside ends outside the surface', () => {
    const root = document.createElement('div')
    const outside = document.createElement('div')
    document.body.append(root, outside)
    const { result } = renderHook(() => useQuoteSelection(() => ({ text: 'quoted' }), 'key'))
    act(() => result.current.onMouseDown({ button: 0, currentTarget: root } as unknown as MouseEvent<HTMLElement>))
    act(() => { outside.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })
    expect(result.current.selection).toEqual({ text: 'quoted' })
    root.remove()
    outside.remove()
  })

  it('ignores a mouseup whose press did not start inside the surface', () => {
    const outside = document.createElement('div')
    document.body.append(outside)
    const { result } = renderHook(() => useQuoteSelection(() => ({ text: 'quoted' }), 'key'))
    act(() => { outside.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })
    expect(result.current.selection).toBeNull()
    outside.remove()
  })

  it('ignores Ctrl+click so macOS context-menu clicks do not reopen the selection popover', () => {
    const root = document.createElement('div')
    document.body.append(root)
    const { result } = renderHook(() => useQuoteSelection(() => ({ text: 'quoted' }), 'key'))
    act(() => result.current.onMouseDown({ button: 0, ctrlKey: true, currentTarget: root } as unknown as MouseEvent<HTMLElement>))
    act(() => { document.dispatchEvent(new MouseEvent('mouseup')) })
    expect(result.current.selection).toBeNull()
    root.remove()
  })
})

describe('isPointInRange', () => {
  it('matches points inside any visible client rect and rejects points outside', () => {
    const range = document.createRange()
    Object.assign(range, {
      getClientRects: () => [new DOMRect(100, 50, 80, 20), new DOMRect(40, 72, 120, 20)],
      getBoundingClientRect: () => new DOMRect(40, 50, 140, 42),
    })
    expect(isPointInRange(range, { clientX: 120, clientY: 60 })).toBe(true)
    expect(isPointInRange(range, { clientX: 60, clientY: 80 })).toBe(true)
    expect(isPointInRange(range, { clientX: 50, clientY: 60 })).toBe(false)
    expect(isPointInRange(range, { clientX: 250, clientY: 60 })).toBe(false)
  })

  it('falls back to bounding rect when client rects are empty', () => {
    const range = document.createRange()
    Object.assign(range, {
      getClientRects: () => [],
      getBoundingClientRect: () => new DOMRect(10, 20, 50, 16),
    })
    expect(isPointInRange(range, { clientX: 30, clientY: 28 })).toBe(true)
    expect(isPointInRange(range, { clientX: 70, clientY: 28 })).toBe(false)
  })
})

describe('readComposedRange', () => {
  it('reads a composed range inside a diffs-container shadow root', () => {
    const root = document.createElement('div')
    const host = document.createElement('diffs-container')
    const shadow = host.attachShadow({ mode: 'open' })
    const code = document.createElement('span')
    code.textContent = 'const answer = 42'
    shadow.append(code)
    root.append(host)
    document.body.append(root)

    const textNode = code.firstChild!
    vi.spyOn(window, 'getSelection').mockReturnValue({
      isCollapsed: false,
      rangeCount: 0,
      getComposedRanges: () => [{
        startContainer: textNode,
        startOffset: 6,
        endContainer: textNode,
        endOffset: 12,
        collapsed: false,
      }],
    } as unknown as Selection)

    const range = readComposedRange(root)
    expect(range?.toString()).toBe('answer')
    root.remove()
  })
})
