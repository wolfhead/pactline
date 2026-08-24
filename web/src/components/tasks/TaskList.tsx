import { CircleCheck, CircleX, Clock3, Hand } from 'lucide-react'
import type { Tier } from '@/hooks/useBreakpoint'
import type { Task, TaskPatchBody, UserRef } from '@/task-types'
import { orderTasksWithChildren } from './task-hierarchy'
import TaskRow from './TaskRow'
import type { TaskNavigationState } from './task-navigation'

interface TaskListProps {
  tasks: Task[]
  selectedNumber: number | null
  tier: Tier
  users: UserRef[]
  rowErrors: Record<number, string>
  // Grouping only makes sense under the default sort. The caller passes false
  // for an explicit user sort so the requested order is not rewritten into
  // operational Claim/waiting groups.
  grouped: boolean
  taskHref?: (task: Task) => string
  taskLinkState?: TaskNavigationState
  onPatch: (task: Task, patch: TaskPatchBody, optimistic: Partial<Task>) => void
  onArchive: (task: Task) => void
  onRestore: (task: Task) => void
}

/** Groups the default collection by the user's operational question: what is
 * currently owned through a Claim, what is waiting (including typed workflow
 * blockers), and what has reached a terminal outcome. Phase remains visible on
 * every row; Claim ownership does not replace lifecycle state. */
export default function TaskList({
  tasks,
  selectedNumber,
  tier,
  users,
  rowErrors,
  grouped,
  taskHref = (task) => `/tasks/${task.number}`,
  taskLinkState,
  onPatch,
  onArchive,
  onRestore,
}: TaskListProps) {
  function renderRow(task: Task) {
    return (
      <TaskRow
        key={task.id}
        task={task}
        selected={task.number === selectedNumber}
        tier={tier}
        users={users}
        error={rowErrors[task.number]}
        href={taskHref(task)}
        linkState={taskLinkState}
        onPatch={onPatch}
        onArchive={onArchive}
        onRestore={onRestore}
      />
    )
  }

  if (!grouped) {
    return (
      <div role="list">
        {orderTasksWithChildren(tasks).map(renderRow)}
      </div>
    )
  }

  const groups = [
    {
      key: 'claimed',
      title: '已有 Claim · 正在处理',
      Icon: Hand,
      headingClass: 'text-fg',
      tasks: tasks.filter((task) => task.active_claim || task.activity === 'working'),
    },
    {
      key: 'waiting',
      title: '等待中',
      Icon: Clock3,
      headingClass: 'text-fg-muted',
      tasks: tasks.filter((task) => (
        !task.active_claim && task.activity !== 'working' &&
        task.phase !== 'done' && task.phase !== 'cancelled'
      )),
    },
    {
      key: 'done',
      title: '已完成',
      Icon: CircleCheck,
      headingClass: 'text-status-done',
      tasks: tasks.filter((task) => task.phase === 'done'),
    },
    {
      key: 'cancelled',
      title: '已取消',
      Icon: CircleX,
      headingClass: 'text-status-cancelled',
      tasks: tasks.filter((task) => task.phase === 'cancelled'),
    },
  ].map((group) => ({
    ...group,
    tasks: orderTasksWithChildren(group.tasks),
  })).filter((group) => group.tasks.length > 0)

  return (
    <div role="list">
      {groups.map(({ key, title, Icon, headingClass, tasks: groupTasks }) => {
        const headingId = `task-group-heading-${key}`
        return (
          <div key={key} role="group" aria-labelledby={headingId}>
            <h2 id={headingId} className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium ${headingClass}`}>
              <Icon className="size-3.5" aria-hidden="true" />
              {title} <span className="text-fg-subtle">{groupTasks.length}</span>
            </h2>
            {groupTasks.map(renderRow)}
          </div>
        )
      })}
    </div>
  )
}
