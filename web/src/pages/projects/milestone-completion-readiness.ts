import type { Milestone, MilestoneStatus } from '@/api/projects'
import type { Task } from '@/task-types'

export type MilestoneCompletionState =
  | 'planned'
  | 'unfinished_tasks'
  | 'missing_criteria'
  | 'waiting_acceptance'
  | 'ready'
  | 'completed'
  | 'cancelled'

export interface MilestoneCompletionReadiness {
  status: MilestoneStatus
  state: MilestoneCompletionState
  unfinishedTasks: number
  activeCriteria: number
  unsatisfiedCriteria: number
  satisfiedCriteria: number
  canComplete: boolean
}

export function deriveMilestoneCompletionReadiness(
  milestone: Milestone,
  tasks: Task[],
): MilestoneCompletionReadiness {
  const milestoneTasks = tasks.filter((task) => (
    !task.archived_at && task.milestone?.id === milestone.id
  ))
  const unfinishedTasks = milestoneTasks.filter((task) => (
    task.phase !== 'done' && task.phase !== 'cancelled'
  )).length
  const activeCriteria = milestone.acceptance_criteria.length
  const unsatisfiedCriteria = milestone.acceptance_criteria.filter((criterion) => (
    criterion.current_check?.outcome !== 'passed'
    && criterion.current_check?.outcome !== 'waived'
  )).length
  const satisfiedCriteria = activeCriteria - unsatisfiedCriteria
  const canComplete = milestone.status === 'active'
    && activeCriteria > 0
    && unsatisfiedCriteria === 0
    && unfinishedTasks === 0

  let state: MilestoneCompletionState
  if (milestone.status === 'planned') state = 'planned'
  else if (milestone.status === 'completed') state = 'completed'
  else if (milestone.status === 'cancelled') state = 'cancelled'
  else if (unfinishedTasks > 0) state = 'unfinished_tasks'
  else if (activeCriteria === 0) state = 'missing_criteria'
  else if (unsatisfiedCriteria > 0) state = 'waiting_acceptance'
  else state = 'ready'

  return {
    status: milestone.status,
    state,
    unfinishedTasks,
    activeCriteria,
    unsatisfiedCriteria,
    satisfiedCriteria,
    canComplete,
  }
}
