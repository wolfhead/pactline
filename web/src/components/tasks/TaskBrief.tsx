import { useEffect, useState, type KeyboardEvent } from 'react'
import { UserRound } from 'lucide-react'
import MarkdownComposer from '@/components/markdown/MarkdownComposer'
import MarkdownContent from '@/components/markdown/MarkdownContent'
import type { UserRef } from '@/task-types'

interface BriefFieldProps {
  label: string
  value: string
  placeholder: string
  required?: boolean
  onCommit: (value: string) => void
}

function BriefField({
  label,
  value,
  placeholder,
  required = false,
  onCommit,
}: BriefFieldProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    setDraft(value)
  }, [value])

  function cancel() {
    setDraft(value)
    setEditing(false)
  }

  function save() {
    if (required && !draft.trim()) return
    setEditing(false)
    if (draft !== value) onCommit(draft)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    cancel()
  }

  return (
    <section role="region" aria-label={label} data-brief-field className="min-w-0 py-5 first:pt-0 last:pb-0">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-fg">{label}</h3>
        {!editing && (
          <button
            type="button"
            aria-label={`编辑${label}`}
            onClick={() => {
              setDraft(value)
              setEditing(true)
            }}
            className="rounded-md px-2.5 py-1.5 text-xs font-medium text-fg-muted hover:bg-surface-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          >
            编辑
          </button>
        )}
      </div>

      {editing ? (
        <div className="mt-3 grid gap-3" onKeyDown={handleKeyDown}>
          <MarkdownComposer
            value={draft}
            onChange={setDraft}
            ariaLabel={`${label} Markdown`}
            placeholder={placeholder}
            rows={Math.max(5, draft.split('\n').length)}
            autoFocus
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-fg-muted">支持 Markdown；按 Esc 取消本次编辑。</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={cancel}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-fg-muted hover:bg-surface-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
              >
                取消
              </button>
              <button
                type="button"
                aria-label={`保存${label}`}
                disabled={required && !draft.trim()}
                onClick={save}
                className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      ) : value.trim() ? (
        <MarkdownContent source={value} variant="document" className="mt-3" />
      ) : (
        <p className="mt-3 text-sm leading-6 text-fg-subtle">{placeholder}</p>
      )}
    </section>
  )
}

function dateLabel(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '时间未知' : date.toLocaleString()
}

export default function TaskBrief({
  creator,
  createdAt,
  updatedAt,
  context,
  expectedResult,
  description,
  onContextCommit,
  onExpectedResultCommit,
  onDescriptionCommit,
}: {
  creator: UserRef
  createdAt: string
  updatedAt: string
  context: string
  expectedResult: string
  description: string
  onContextCommit: (value: string) => void
  onExpectedResultCommit: (value: string) => void
  onDescriptionCommit: (value: string) => void
}) {
  const edited = Boolean(
    Date.parse(updatedAt)
    && Date.parse(createdAt)
    && Date.parse(updatedAt) > Date.parse(createdAt),
  )

  return (
    <section
      data-task-brief
      data-markdown-document
      aria-labelledby="task-brief-title"
      className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface"
    >
      <header className="flex min-w-0 items-start gap-3 border-b border-border bg-surface-subtle/60 px-4 py-3 sm:px-5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-accent">
          <UserRound className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <h2 id="task-brief-title" className="text-sm font-semibold text-fg">Task Brief</h2>
            {edited && (
              <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-fg-muted">已编辑</span>
            )}
          </div>
          <p className="mt-0.5 text-xs leading-5 text-fg-muted">
            <span className="font-medium text-fg">{creator.name}</span> 创建于 {dateLabel(createdAt)}
          </p>
        </div>
      </header>

      <div className="divide-y divide-border px-4 py-5 sm:px-5 sm:py-6">
        <BriefField
          label="背景 / 问题"
          value={context}
          onCommit={onContextCommit}
          placeholder="补充为什么需要做，以及当前遇到的问题…"
          required
        />
        <BriefField
          label="期望结果"
          value={expectedResult}
          onCommit={onExpectedResultCommit}
          placeholder="补充完成后应该达到的状态…"
          required
        />
        <BriefField
          label="补充说明"
          value={description}
          onCommit={onDescriptionCommit}
          placeholder="暂无补充说明。"
        />
      </div>
    </section>
  )
}
