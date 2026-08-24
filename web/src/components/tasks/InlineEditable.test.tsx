import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import InlineEditable from './InlineEditable'

afterEach(cleanup)

describe('InlineEditable', () => {
  it('wraps a single-line value while keeping Enter as commit', () => {
    const onCommit = vi.fn()

    render(
      <InlineEditable
        value="A deliberately long title"
        ariaLabel="Task title"
        onCommit={onCommit}
        wrap
      />,
    )

    const field = screen.getByRole('textbox', { name: 'Task title' })
    expect(field.tagName).toBe('TEXTAREA')
    expect(field).toHaveAttribute('aria-multiline', 'false')

    field.focus()
    fireEvent.change(field, { target: { value: 'A changed\ntitle' } })
    expect(field).toHaveValue('A changed title')
    fireEvent.keyDown(field, { key: 'Enter' })

    expect(onCommit).toHaveBeenCalledWith('A changed title')
  })

  it('discards a draft on Escape without closing a parent inspector', () => {
    const onCommit = vi.fn()
    const onParentKeyDown = vi.fn()

    render(
      <div onKeyDown={onParentKeyDown}>
        <InlineEditable
          value="Committed title"
          ariaLabel="Task title"
          onCommit={onCommit}
        />
      </div>,
    )

    const field = screen.getByRole('textbox', { name: 'Task title' })
    fireEvent.change(field, { target: { value: 'Discarded draft' } })
    fireEvent.keyDown(field, { key: 'Escape' })

    expect(field).toHaveValue('Committed title')
    expect(onCommit).not.toHaveBeenCalled()
    expect(onParentKeyDown).not.toHaveBeenCalled()
  })
})
