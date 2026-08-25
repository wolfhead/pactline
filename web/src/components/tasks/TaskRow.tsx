import { Link } from 'react-router-dom'
import { Bot, Clock3, CornerDownRight, Link2, MessageCircleQuestion, Rows3, Unplug, UserRound } from 'lucide-react'
import type { Tier } from '@/hooks/useBreakpoint'
import { cn } from '@/lib/utils'
import type { Task, TaskPatchBody, UserRef } from '@/task-types'
import AssigneeControl from './controls/AssigneeControl'
import DueDateControl from './controls/DueDateControl'
import PriorityControl from './controls/PriorityControl'
import RowActionsMenu from './RowActionsMenu'
import PhaseBadge from './PhaseBadge'
import type { TaskNavigationState } from './task-navigation'

interface TaskRowProps {
  task: Task
  selected: boolean
  tier: Tier
  users: UserRef[]
  error?: string
  href?: string
  linkState?: TaskNavigationState
  onPatch: (task: Task, patch: TaskPatchBody, optimistic: Partial<Task>) => void
  onArchive: (task: Task) => void
  onRestore: (task: Task) => void
}

const STATUS_RAIL_CLASSES: Record<Task['phase'], string> = {
  backlog: 'bg-status-backlog',
  ready: 'bg-status-ready',
  in_progress: 'bg-status-in-progress',
  in_review: 'bg-status-in-review',
  done: 'bg-status-done',
  cancelled: 'bg-status-cancelled',
}

function agentDisplayName(task: Task): string {
  const claim = task.active_claim
  if (!claim) return 'Agent'
  const clientKind = claim.client_kind.trim().toLowerCase()
  const knownClients: Record<string, string> = {
    claude: 'Claude',
    codex: 'Codex',
    deepseek: 'DeepSeek',
  }
  const configuredName = knownClients[clientKind] ?? claim.token_name?.trim() ?? claim.client_kind.trim()
  return configuredName || 'Agent'
}

/** One row: every property control is permanently visible — no hover or
 * click needed first, the opposite of the old QuietSelect/InlineEditable
 * reveal-on-interaction pattern this redesign replaces. Desktop renders a
 * single 44px line with the number, title and labels on the left and the
 * right-aligned work context plus controls (status/priority/assignee/due
 * date/actions) in a fixed column so they line up across every row; a
 * phone renders a two-line card instead — see the per-tier branches below.
 *
 * `onPatch` always carries both the wire patch and the optimistic
 * fragment. The assignee path is the one case where those two differ in
 * shape: the wire patch sends `assignee_id` (a bare id, per
 * TaskPatchBody), but the optimistic fragment needs the resolved
 * `UserRef` — the row renders `assignee.name`, so an id there would blank
 * the cell until the server answered. */
export default function TaskRow({
  task,
  selected,
  tier,
  users,
  error,
  href = `/tasks/${task.number}`,
  linkState,
  onPatch,
  onArchive,
  onRestore,
}: TaskRowProps) {
  const isPhone = tier === 'phone'
  const dimmed = task.phase === 'done' || task.phase === 'cancelled'
  // fg-subtle must never sit on the selected row's accent-subtle background
  // (insufficient contrast — see index.css's tier comments); fg-muted is the
  // weakened-text tier that stays legible there, so a selected done/cancelled
  // row's title falls back to it instead.
  const dimmedTextClass = dimmed ? (selected ? 'text-fg-muted' : 'text-fg-subtle') : undefined
  const statusRailClass = task.activity === 'needs_resolution'
    ? 'bg-status-blocked'
    : STATUS_RAIL_CLASSES[task.phase]

  function handleChangePriority(priority: Task['priority']) {
    onPatch(task, { priority }, { priority })
  }

  function handleChangeAssignee(assigneeId: string | null) {
    const assignee = assigneeId ? (users.find((u) => u.id === assigneeId) ?? null) : null
    onPatch(task, { assignee_id: assigneeId }, { assignee })
  }

  function handleChangeDueDate(dueDate: string | null) {
    onPatch(task, { due_date: dueDate }, { due_date: dueDate })
  }

  function handleCopyLink() {
    const url = `${window.location.origin}/tasks/${task.number}`
    navigator.clipboard?.writeText(url).catch(() => {
      // Best-effort: clipboard access can be unavailable (insecure context,
      // permission denied). The detail action in the same menu still reaches
      // the task.
    })
  }

  const phaseBadge = <PhaseBadge phase={task.phase} activity={task.activity} />
  const priorityControl = (
    <PriorityControl value={task.priority} onChange={handleChangePriority} ariaLabel={`任务 #${task.number} 优先级`} />
  )
  const assigneeControl = (
    <AssigneeControl
      value={task.assignee?.id ?? null}
      users={users}
      onChange={handleChangeAssignee}
      ariaLabel={`任务 #${task.number} 负责人`}
    />
  )
  const dueDateControl = (
    <DueDateControl value={task.due_date} onChange={handleChangeDueDate} ariaLabel={`任务 #${task.number} 截止日期`} />
  )
  const actionsMenu = (
    <RowActionsMenu
      taskNumber={task.number}
      archived={Boolean(task.archived_at)}
      onArchive={() => onArchive(task)}
      onRestore={() => onRestore(task)}
      onCopyLink={handleCopyLink}
      linkState={linkState}
    />
  )

  const labelChips = task.labels.length > 0 && (
    <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-1 max-[1199px]:hidden">
      {task.labels.map((l) => (
        <span key={l.id} className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] text-fg-muted">
          {l.name}
        </span>
      ))}
    </div>
  )

  const activeClaim = task.active_claim
  const claimOwner = activeClaim?.claimed_by.type === 'user'
    ? users.find((user) => user.id === activeClaim.claimed_by.user_id)
    : null
  const workContext = task.active_issue ? (
    <span className="flex min-w-0 items-center gap-1 text-xs font-medium text-status-blocked">
      {task.active_issue.issue_type === 'decision_required'
        ? <MessageCircleQuestion className="size-3.5 shrink-0" aria-hidden="true" />
        : <Unplug className="size-3.5 shrink-0" aria-hidden="true" />}
      <span className="truncate">
        {task.active_issue.issue_type === 'decision_required' ? '决策阻塞' : '依赖阻塞'}
      </span>
    </span>
  ) : activeClaim ? (
    <span
      className="flex min-w-0 items-center gap-1 text-xs text-fg-muted"
      aria-label={`${activeClaim.stage === 'execution' ? '执行' : '验收'} Claim：${activeClaim.claimed_by.type === 'agent' ? `${agentDisplayName(task)} 托管中` : `${claimOwner?.name ?? '成员'}处理中`}`}
    >
      {activeClaim.claimed_by.type === 'agent'
        ? <Bot className="size-3.5 shrink-0" aria-hidden="true" />
        : <UserRound className="size-3.5 shrink-0" aria-hidden="true" />}
      <span className="truncate">
        {activeClaim.claimed_by.type === 'agent'
          ? `${agentDisplayName(task)} 托管中`
          : `${claimOwner?.name ?? '成员'}处理中`}
      </span>
    </span>
  ) : task.phase === 'ready' || task.activity === 'available' ? (
    <span className="flex min-w-0 items-center gap-1 text-xs text-fg-muted">
      <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{task.phase === 'in_review' ? '等待验收 Claim' : '等待执行 Claim'}</span>
    </span>
  ) : null

  if (isPhone) {
    return (
      <div
        role="listitem"
        aria-current={selected ? 'true' : undefined}
        data-task-number={task.number}
        className={cn(
          'relative flex flex-col gap-1.5 border-b border-border px-3 py-2.5',
          task.activity === 'needs_resolution' && !selected && 'bg-status-blocked/5',
          selected && 'bg-accent-subtle',
        )}
      >
        <span
          aria-hidden="true"
          data-status-rail
          data-orientation="vertical"
          className={cn('absolute inset-y-1 left-0 w-1 rounded-r-sm', statusRailClass)}
        />
        <div className="flex items-start justify-between gap-2">
          <Link
            to={href}
            state={linkState}
            className={cn(
              'flex min-h-11 min-w-0 flex-1 items-center gap-1.5 text-sm font-medium',
              task.parent && 'pl-3',
              dimmedTextClass,
            )}
          >
            {task.parent ? (
              <CornerDownRight className="size-3.5 shrink-0 text-fg-subtle" aria-hidden="true" />
            ) : task.children?.length ? (
              <span
                className="flex shrink-0 items-center gap-1 text-xs text-fg-subtle"
                aria-label={`${task.children.length} 个子任务`}
              >
                <Rows3 className="size-3.5" aria-hidden="true" />
                {task.children.length}
              </span>
            ) : null}
            {task.title}
          </Link>
          <div className="flex shrink-0 items-center gap-1.5">
            {phaseBadge}
            {actionsMenu}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {task.blocked && (
            <span className="flex items-center gap-1 rounded-full bg-status-blocked/10 px-2 py-0.5 text-[11px] text-status-blocked">
              <Link2 className="size-3" aria-hidden="true" />
              等待依赖
            </span>
          )}
          {workContext}
          {labelChips}
          {priorityControl}
          {dueDateControl}
          <div className="ml-auto shrink-0">{assigneeControl}</div>
        </div>
        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    )
  }

  return (
    <div
      role="listitem"
      aria-current={selected ? 'true' : undefined}
      data-task-number={task.number}
      className={cn(
        'relative flex h-11 items-center gap-2 border-b border-border px-3',
        task.activity === 'needs_resolution' && !selected && 'bg-status-blocked/5',
        selected && 'bg-accent-subtle',
      )}
    >
      <span
        aria-hidden="true"
        data-status-rail
        data-orientation="vertical"
        className={cn('absolute inset-y-1 left-0 w-1 rounded-r-sm', statusRailClass)}
      />
      <span className="w-12 shrink-0 font-mono text-xs text-fg-muted">#{task.number}</span>
      <span className="flex w-4 shrink-0 justify-center text-fg-subtle">
        {task.parent ? (
          <CornerDownRight className="size-3.5" aria-label={`子任务，父任务 #${task.parent.number}`} />
        ) : task.children?.length ? (
          <Rows3 className="size-3.5" aria-label={`${task.children.length} 个子任务`} />
        ) : null}
      </span>
      <Link
        to={href}
        state={linkState}
        className={cn(
          'min-w-0 flex-1 truncate text-sm',
          task.parent && 'pl-2',
          dimmedTextClass,
        )}
      >
        {task.title}
      </Link>
      {task.blocked && (
        <span className="flex shrink-0 items-center gap-1 rounded-full bg-status-blocked/10 px-2 py-0.5 text-[11px] text-status-blocked">
          <Link2 className="size-3" aria-hidden="true" />
          等待依赖
        </span>
      )}
      {workContext && <div className="w-32 min-w-0 shrink-0">{workContext}</div>}
      {labelChips}
      <div className="w-24 shrink-0">{phaseBadge}</div>
      <div className="w-24 shrink-0">{priorityControl}</div>
      <div className="w-28 shrink-0">{assigneeControl}</div>
      {/* Width-wrapped exactly like the three controls above. It used to be
          left bare on the theory that a due date is "near-fixed-width
          regardless of value" — it is not: the empty value measures about
          36px narrower than 2026-08-15, so every row carrying a real date dragged status,
          priority and assignee ~36px left of the rows that don't, and the
          five control columns read as ragged down the whole list (found in
          Task 14's screenshot pass, at every tier and in both themes). */}
      <div className="w-24 shrink-0 max-[1399px]:hidden">{dueDateControl}</div>
      {actionsMenu}
      {error && (
        <p role="alert" className="ml-2 shrink-0 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
