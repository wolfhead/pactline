import { useEffect, useState, type KeyboardEvent } from 'react'
import { MoreHorizontal, UserRound } from 'lucide-react'
import MarkdownComposer from '@/components/markdown/MarkdownComposer'
import MarkdownContent from '@/components/markdown/MarkdownContent'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { TaskPatchBody, UserRef } from '@/task-types'

interface BriefDraft {
  context: string
  expected_result: string
  description: string
}

function dateLabel(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '时间未知' : date.toLocaleString()
}

function briefMarkdown(brief: BriefDraft): string {
  const sections = [
    `## 背景 / 问题\n\n${brief.context}`,
    `## 期望结果\n\n${brief.expected_result}`,
  ]
  if (brief.description.trim()) sections.push(`## 补充说明\n\n${brief.description}`)
  return sections.join('\n\n')
}

function copyText(value: string) {
  navigator.clipboard?.writeText(value).catch(() => {
    // Clipboard access is best-effort in insecure or permission-restricted contexts.
  })
}

export default function TaskBrief({
  creator,
  createdAt,
  updatedAt,
  context,
  expectedResult,
  description,
  onCommit,
}: {
  creator: UserRef
  createdAt: string
  updatedAt: string
  context: string
  expectedResult: string
  description: string
  onCommit: (patch: Pick<TaskPatchBody, 'context' | 'expected_result' | 'description'>) => void
}) {
  const values = { context, expected_result: expectedResult, description }
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<BriefDraft>(values)
  const edited = Boolean(
    Date.parse(updatedAt)
    && Date.parse(createdAt)
    && Date.parse(updatedAt) > Date.parse(createdAt),
  )

  useEffect(() => {
    if (!editing) setDraft(values)
  }, [context, description, editing, expectedResult])

  function beginEdit() {
    setDraft(values)
    setEditing(true)
  }

  function cancel() {
    setDraft(values)
    setEditing(false)
  }

  function save() {
    if (!draft.context.trim() || !draft.expected_result.trim()) return
    setEditing(false)
    if (
      draft.context !== context
      || draft.expected_result !== expectedResult
      || draft.description !== description
    ) {
      onCommit(draft)
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    cancel()
  }

  return (
    <section
      id="task-brief"
      data-task-brief
      data-markdown-document
      aria-labelledby="task-brief-title"
      className="min-w-0 scroll-mt-24 overflow-hidden rounded-lg border border-border bg-surface"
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
        {!editing && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Task Brief 更多操作"
              className="flex size-8 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuItem onSelect={() => copyText(`${window.location.origin}${window.location.pathname}#task-brief`)}>
                复制链接
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => copyText(briefMarkdown(values))}>
                复制 Markdown
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={beginEdit}>编辑 Task Brief</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      {editing ? (
        <div className="divide-y divide-border px-4 sm:px-5" onKeyDown={handleKeyDown}>
          <BriefEditorField
            label="背景 / 问题"
            value={draft.context}
            onChange={(value) => setDraft((current) => ({ ...current, context: value }))}
            placeholder="补充为什么需要做，以及当前遇到的问题…"
            required
            autoFocus
          />
          <BriefEditorField
            label="期望结果"
            value={draft.expected_result}
            onChange={(value) => setDraft((current) => ({ ...current, expected_result: value }))}
            placeholder="补充完成后应该达到的状态…"
            required
          />
          <BriefEditorField
            label="补充说明"
            value={draft.description}
            onChange={(value) => setDraft((current) => ({ ...current, description: value }))}
            placeholder="暂无补充说明。"
          />
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-4">
            <p className="text-xs text-fg-muted">三个字段将作为一次 Task Brief 更新保存；按 Esc 取消。</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={cancel}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-fg-muted hover:bg-surface-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                取消
              </button>
              <button
                type="button"
                onClick={save}
                disabled={!draft.context.trim() || !draft.expected_result.trim()}
                className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                保存 Task Brief
              </button>
            </div>
          </footer>
        </div>
      ) : (
        <div className="divide-y divide-border px-4 py-5 sm:px-5 sm:py-6">
          <BriefDocumentField label="背景 / 问题" value={context} placeholder="补充为什么需要做，以及当前遇到的问题…" />
          <BriefDocumentField label="期望结果" value={expectedResult} placeholder="补充完成后应该达到的状态…" />
          <BriefDocumentField label="补充说明" value={description} placeholder="暂无补充说明。" />
        </div>
      )}
    </section>
  )
}

function BriefEditorField({
  label,
  value,
  onChange,
  placeholder,
  required,
  autoFocus,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  required?: boolean
  autoFocus?: boolean
}) {
  return (
    <section role="region" aria-label={label} className="min-w-0 py-5">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="text-sm font-semibold text-fg">{label}</h3>
        {!required && <span className="text-xs text-fg-muted">可选</span>}
      </div>
      <MarkdownComposer
        value={value}
        onChange={onChange}
        ariaLabel={`${label} Markdown`}
        placeholder={placeholder}
        rows={Math.max(5, value.split('\n').length)}
        autoFocus={autoFocus}
      />
    </section>
  )
}

function BriefDocumentField({
  label,
  value,
  placeholder,
}: {
  label: string
  value: string
  placeholder: string
}) {
  return (
    <section role="region" aria-label={label} data-brief-field className="min-w-0 py-5 first:pt-0 last:pb-0">
      <h3 className="text-sm font-semibold text-fg">{label}</h3>
      {value.trim() ? (
        <MarkdownContent source={value} variant="document" className="mt-3" />
      ) : (
        <p className="mt-3 text-sm leading-6 text-fg-subtle">{placeholder}</p>
      )}
    </section>
  )
}
