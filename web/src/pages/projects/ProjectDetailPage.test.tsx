import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import ProjectDetailPage from './ProjectDetailPage'
import { deriveMilestoneCompletionReadiness } from './milestone-completion-readiness'
import * as acceptanceApi from '@/api/acceptance'
import * as projectsApi from '@/api/projects'
import * as tasksApi from '@/api/tasks'
import { ProblemError } from '@/api/v1/client'
import type { AcceptanceOutcome } from '@/api/acceptance'
import type { Milestone, ProjectDetail } from '@/api/projects'
import type { Task } from '@/task-types'

vi.mock('@/api/projects')
vi.mock('@/api/acceptance')
vi.mock('@/api/tasks')
const openTaskComposer = vi.hoisted(() => vi.fn())
vi.mock('@/components/tasks/TaskComposer', () => ({
  useTaskComposer: () => ({ openTaskComposer }),
}))
vi.mock('@/identity', () => ({
  useIdentity: () => ({
    me: { id: 'u1', name: 'Alex' },
    actor: { id: 'u1', name: 'Alex', platform_role: 'ADMIN' },
    impersonation: null,
    users: [{ id: 'u1', name: 'Alex' }],
  }),
}))

const TASK: Task = {
  id: 'task-501',
  number: 501,
  version: 1,
  title: 'Polish compact project workspace',
  context: 'The task area should remain the primary surface.',
  expected_result: 'Project details stay available without crowding tasks.',
  description: '',
  phase: 'in_progress',
  activity: 'working',
  review_cycle: 0,
  main_thread_id: 'thread-main-501',
  priority: 'high',
  assignee: { id: 'u1', name: 'Alex', email: 'a@example.com' },
  creator: { id: 'u1', name: 'Alex', email: 'a@example.com' },
  start_date: '2026-07-30',
  due_date: '2026-07-30',
  project: { id: 'p1', number: 12, name: 'Launch' },
  milestone: { id: 'm1', name: 'Tonight' },
  labels: [],
  parent: null,
  children: [],
  dependencies: [],
  dependents: [],
  blocked: false,
  created_at: '',
  updated_at: '',
  completed_at: null,
  archived_at: null,
}

const DETAIL: ProjectDetail = {
  project: {
    id: 'p1', number: 12, version: 1, name: 'Launch', description: 'Long-lived workspace',
    creator: { id: 'u1', name: 'Alex', email: 'a@example.com' },
    archived_at: null, created_at: '', updated_at: '',
    completed_tasks: 0, eligible_tasks: 0,
  },
  milestones: [],
  tasks: [],
  activity: [],
}

const MILESTONE_DETAIL: ProjectDetail = {
  ...DETAIL,
  milestones: [{
    id: 'm1',
    project_id: 'p1',
    version: 1,
    name: 'Tonight',
    outcome: 'Ship and verify the workspace refinements',
    description: 'A deliberately secondary milestone description.',
    owner_id: 'u1',
    status: 'active',
    target_date: '2026-07-30',
    position: 0,
    completed_at: null,
    cancelled_at: null,
    created_at: '',
    updated_at: '',
    acceptance_criteria: [],
  }],
  tasks: [TASK],
}

function milestone(
  id: string,
  name: string,
  status: Milestone['status'],
  position: number,
): Milestone {
  return {
    id,
    project_id: 'p1',
    version: 1,
    name,
    outcome: `${name} outcome`,
    description: '',
    owner_id: 'u1',
    status,
    target_date: null,
    position,
    completed_at: status === 'completed' ? '2026-07-30T00:00:00Z' : null,
    cancelled_at: status === 'cancelled' ? '2026-07-30T00:00:00Z' : null,
    created_at: '',
    updated_at: '',
    acceptance_criteria: [],
  }
}

function milestoneTask(
  number: number,
  milestoneID: string,
  phase: Task['phase'],
  archived = false,
): Task {
  return {
    ...TASK,
    id: `task-${number}`,
    number,
    title: `Task ${number}`,
    phase,
    milestone: { id: milestoneID, name: milestoneID },
    archived_at: archived ? '2026-08-20T00:00:00Z' : null,
  }
}

function acceptanceCriterion(id: string, outcome: AcceptanceOutcome | null) {
  return {
    id,
    version: 1,
    milestone_id: 'm1',
    criterion: `Criterion ${id}`,
    verification_instructions: 'Verify it.',
    revision: 1,
    position: 0,
    current_check: outcome === null ? null : {
      id: `check-${id}`,
      criterion_id: id,
      criterion_revision: 1,
      outcome,
      evidence: 'Observed.',
      checker_type: 'user' as const,
      checked_by_user_id: 'u1',
      checked_at: '2026-08-24T00:00:00Z',
    },
  }
}

function milestoneDetail(
  status: Milestone['status'],
  tasks: Task[],
  outcomes: (AcceptanceOutcome | null)[],
): ProjectDetail {
  return {
    ...DETAIL,
    milestones: [{
      ...milestone('m1', 'Tonight', status, 0),
      acceptance_criteria: outcomes.map((outcome, index) => (
        acceptanceCriterion(`criterion-${index}`, outcome)
      )),
    }],
    tasks,
  }
}

const STATUS_DETAIL: ProjectDetail = {
  ...DETAIL,
  milestones: [
    milestone('m-completed', 'Completed delivery', 'completed', 2),
    milestone('m-planned', 'Planned delivery', 'planned', 1),
    milestone('m-cancelled', 'Cancelled delivery', 'cancelled', 3),
    milestone('m-active', 'Active delivery', 'active', 0),
  ],
  tasks: [{ ...TASK, milestone: { id: 'm-active', name: 'Active delivery' } }],
}

describe('deriveMilestoneCompletionReadiness', () => {
  type ReadinessCase = {
    name: string
    detail: ProjectDetail
    expected: Partial<ReturnType<typeof deriveMilestoneCompletionReadiness>>
  }
  const cases: ReadinessCase[] = [
    {
      name: 'planned milestones cannot complete',
      detail: milestoneDetail('planned', [], ['passed']),
      expected: { state: 'planned', canComplete: false },
    },
    {
      name: 'unfinished active tasks block completion while done, cancelled, and archived tasks do not',
      detail: milestoneDetail('active', [
        milestoneTask(601, 'm1', 'in_progress'),
        milestoneTask(602, 'm1', 'done'),
        milestoneTask(603, 'm1', 'cancelled'),
        milestoneTask(604, 'm1', 'ready', true),
      ], ['passed']),
      expected: { state: 'unfinished_tasks', unfinishedTasks: 1, canComplete: false },
    },
    {
      name: 'an active milestone requires an acceptance criterion',
      detail: milestoneDetail('active', [], []),
      expected: {
        state: 'missing_criteria', activeCriteria: 0, unsatisfiedCriteria: 0, canComplete: false,
      },
    },
    ...(['failed', 'unable', null] as const).map((outcome): ReadinessCase => ({
      name: `an active milestone treats ${outcome ?? 'unchecked'} acceptance as unsatisfied`,
      detail: milestoneDetail('active', [], [outcome]),
      expected: {
        state: 'waiting_acceptance', activeCriteria: 1, unsatisfiedCriteria: 1, canComplete: false,
      },
    })),
    {
      name: 'passed and waived acceptance with concluded tasks permits completion',
      detail: milestoneDetail('active', [
        milestoneTask(605, 'm1', 'done'),
        milestoneTask(606, 'm1', 'cancelled'),
      ], ['passed', 'waived']),
      expected: {
        state: 'ready', unfinishedTasks: 0, activeCriteria: 2,
        unsatisfiedCriteria: 0, satisfiedCriteria: 2, canComplete: true,
      },
    },
    {
      name: 'completed is a terminal state',
      detail: milestoneDetail('completed', [], ['passed']),
      expected: { state: 'completed', canComplete: false },
    },
    {
      name: 'cancelled is a terminal state',
      detail: milestoneDetail('cancelled', [], ['passed']),
      expected: { state: 'cancelled', canComplete: false },
    },
  ]

  it.each(cases)('$name', ({ detail, expected }) => {
    expect(deriveMilestoneCompletionReadiness(detail.milestones[0], detail.tasks))
      .toMatchObject(expected)
  })
})

describe('ProjectDetailPage', () => {
  beforeEach(() => {
    vi.mocked(projectsApi.getProject).mockResolvedValue(DETAIL)
    vi.mocked(projectsApi.listProjectMembers).mockResolvedValue([{
      id: 'pm1', project_id: 'p1', user: { id: 'u1', name: 'Alex', email: 'a@example.com' },
      role: 'admin', active: true, created_at: '', updated_at: '',
    }])
    vi.mocked(projectsApi.listProjects).mockResolvedValue([DETAIL.project])
    vi.mocked(tasksApi.listTasks).mockResolvedValue({ items: [TASK], has_more: false })
    vi.mocked(tasksApi.listLabels).mockResolvedValue([])
    vi.mocked(tasksApi.getTask).mockResolvedValue(TASK)
    vi.mocked(tasksApi.listActivity).mockResolvedValue([])
    vi.mocked(tasksApi.listTaskAttachments).mockResolvedValue([])
    vi.mocked(acceptanceApi.listTaskCriteria).mockResolvedValue([])
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('renders the canonical workspace in Project, Milestones, Backlog order', async () => {
    vi.mocked(projectsApi.getProject).mockResolvedValue({
      ...DETAIL,
      tasks: [{ ...TASK, milestone: null }],
    })
    render(
      <MemoryRouter initialEntries={['/projects/12']}>
        <Routes>
          <Route path="/projects/:number" element={<ProjectDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )
    const projectHeading = await screen.findByRole('heading', { name: 'Launch' })
    const milestonesHeading = screen.getByRole('heading', { name: '里程碑' })
    const backlogHeading = screen.getByRole('heading', { name: '项目 Backlog' })

    expect(projectHeading.compareDocumentPosition(milestonesHeading))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(milestonesHeading.compareDocumentPosition(backlogHeading))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(screen.queryByText('需要关注')).not.toBeInTheDocument()
    expect(screen.queryByText('最近动态')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: TASK.title })).toBeVisible()
    expect(tasksApi.listTasks).not.toHaveBeenCalled()
  })

  it('preserves the Backlog Gantt view', async () => {
    vi.mocked(projectsApi.getProject).mockResolvedValue({
      ...DETAIL,
      tasks: [{ ...TASK, milestone: null }],
    })
    render(
      <MemoryRouter initialEntries={['/projects/12?view=gantt']}>
        <Routes>
          <Route path="/projects/:number" element={<ProjectDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    await screen.findByRole('heading', { name: '项目 Backlog' })
    expect(screen.getByRole('button', { name: '甘特' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '列表' })).toHaveAttribute('aria-pressed', 'false')
    expect(tasksApi.listTasks).not.toHaveBeenCalled()
  })

  it('keeps low-frequency Project details collapsed until requested', async () => {
    render(
      <MemoryRouter initialEntries={['/projects/12']}>
        <Routes>
          <Route path="/projects/:number" element={<ProjectDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    await screen.findByRole('heading', { name: 'Launch' })
    expect(screen.queryByText('Long-lived workspace')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '编辑项目' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '项目详情' }))

    expect(screen.getByText('Long-lived workspace')).toBeVisible()
    expect(screen.getByRole('button', { name: '编辑项目' })).toBeVisible()
  })

  it('ignores a stale Project response after navigating to another Project', async () => {
    let resolveFirstProject!: (detail: ProjectDetail) => void
    const firstProject = new Promise<ProjectDetail>((resolve) => {
      resolveFirstProject = resolve
    })
    const currentDetail: ProjectDetail = {
      ...DETAIL,
      project: { ...DETAIL.project, id: 'p2', number: 13, name: 'Current Project' },
    }
    vi.mocked(projectsApi.getProject).mockImplementation((projectNumber) => (
      projectNumber === 12 ? firstProject : Promise.resolve(currentDetail)
    ))
    render(
      <MemoryRouter initialEntries={['/projects/12']}>
        <Link to="/projects/13">Open current Project</Link>
        <Routes>
          <Route path="/projects/:number" element={<ProjectDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Open current Project' }))
    expect(await screen.findByRole('heading', { name: 'Current Project' })).toBeVisible()
    await act(async () => resolveFirstProject(DETAIL))

    expect(screen.getByRole('heading', { name: 'Current Project' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Launch' })).not.toBeInTheDocument()
  })

  it('prioritizes current milestones and keeps terminal milestones accessible', async () => {
    vi.mocked(projectsApi.getProject).mockResolvedValue(STATUS_DETAIL)
    render(
      <MemoryRouter initialEntries={['/projects/12']}>
        <Routes>
          <Route path="/projects/:number" element={<ProjectDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('link', { name: /Active delivery/ })).toBeVisible()
    expect(screen.getByRole('link', { name: /Planned delivery/ })).toBeVisible()

    const completed = screen.getByRole('link', { name: /Completed delivery/ })
    const cancelled = screen.getByRole('link', { name: /Cancelled delivery/ })
    expect(completed).not.toBeVisible()
    expect(cancelled).not.toBeVisible()

    fireEvent.click(screen.getByText('已结束里程碑 · 2'))

    expect(completed).toBeVisible()
    expect(cancelled).toBeVisible()
    expect(completed).toHaveAttribute('href', '/projects/12/milestones/m-completed')
    expect(cancelled).toHaveAttribute('href', '/projects/12/milestones/m-cancelled')
    expect(projectsApi.getProject).toHaveBeenCalledTimes(1)
    expect(projectsApi.listProjectMembers).toHaveBeenCalledTimes(1)
    expect(tasksApi.listTasks).not.toHaveBeenCalled()
  })

  it('renders accessible bottom-border progress for empty, waiting, done, and mixed milestones', async () => {
    vi.mocked(projectsApi.getProject).mockResolvedValue({
      ...DETAIL,
      milestones: [
        milestone('m-empty', 'Empty progress', 'active', 0),
        milestone('m-waiting', 'Waiting progress', 'active', 1),
        milestone('m-done', 'Done progress', 'active', 2),
        milestone('m-mixed', 'Mixed progress', 'active', 3),
      ],
      tasks: [
        milestoneTask(601, 'm-empty', 'cancelled'),
        milestoneTask(602, 'm-empty', 'backlog', true),
        milestoneTask(603, 'm-waiting', 'backlog'),
        milestoneTask(604, 'm-waiting', 'ready'),
        milestoneTask(605, 'm-done', 'done'),
        milestoneTask(606, 'm-done', 'done'),
        milestoneTask(607, 'm-mixed', 'done'),
        milestoneTask(608, 'm-mixed', 'in_progress'),
        milestoneTask(609, 'm-mixed', 'in_review'),
        milestoneTask(610, 'm-mixed', 'ready'),
      ],
    })
    render(
      <MemoryRouter initialEntries={['/projects/12']}>
        <Routes>
          <Route path="/projects/:number" element={<ProjectDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('img', { name: '任务进度：0 个任务。' })).toBeVisible()
    expect(screen.getByRole('img', {
      name: '任务进度：共 2 个任务；已完成 0 个，执行中 0 个，验收中 0 个，等待中 2 个；完成 0%。',
    })).toBeVisible()
    expect(screen.getByRole('img', {
      name: '任务进度：共 2 个任务；已完成 2 个，执行中 0 个，验收中 0 个，等待中 0 个；完成 100%。',
    })).toBeVisible()

    const mixedProgress = screen.getByRole('img', {
      name: '任务进度：共 4 个任务；已完成 1 个，执行中 1 个，验收中 1 个，等待中 1 个；完成 25%。',
    })
    expect(mixedProgress).toHaveClass('absolute', 'inset-x-0', 'bottom-0', 'h-1.5')
    expect(mixedProgress.querySelectorAll('[data-progress-phase]')).toHaveLength(4)
    for (const segment of mixedProgress.querySelectorAll<HTMLElement>('[data-progress-phase]')) {
      expect(segment).toHaveStyle({ width: '25%' })
    }
    expect(mixedProgress.querySelector('[data-progress-phase="in_progress"]'))
      .toHaveClass('milestone-progress-in-progress')

    const mixedCard = screen.getByRole('link', { name: /Mixed progress/ })
    expect(within(mixedCard).getByText('1/4 完成 · 25%')).toBeVisible()
    expect(within(mixedCard).getByText('已完成 1')).toBeVisible()
    expect(within(mixedCard).getByText('执行中 1')).toBeVisible()
    expect(within(mixedCard).getByText('验收中 1')).toBeVisible()
    expect(within(mixedCard).getByText('等待中 1')).toBeVisible()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('explains the next step when milestones and Backlog are empty', async () => {
    vi.mocked(tasksApi.listTasks).mockResolvedValue({ items: [], has_more: false })
    render(
      <MemoryRouter initialEntries={['/projects/12']}>
        <Routes>
          <Route path="/projects/:number" element={<ProjectDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('还没有里程碑。创建里程碑来规划下一阶段交付。'))
      .toBeVisible()
    expect(await screen.findByText('Backlog 为空。创建任务来记录尚未排入里程碑的工作。'))
      .toBeVisible()
    expect(screen.getAllByRole('button', { name: '新建任务' })).toHaveLength(1)
  })

  it('explains how to continue when every milestone has ended', async () => {
    vi.mocked(projectsApi.getProject).mockResolvedValue({
      ...DETAIL,
      milestones: STATUS_DETAIL.milestones.filter((item) => (
        item.status === 'completed' || item.status === 'cancelled'
      )),
    })
    render(
      <MemoryRouter initialEntries={['/projects/12']}>
        <Routes>
          <Route path="/projects/:number" element={<ProjectDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText(
      '当前没有进行中或计划中的里程碑。可以新建里程碑，或从已结束里程碑中重新开启。',
    )).toBeVisible()
    expect(screen.getByText('已结束里程碑 · 2')).toBeVisible()
  })

  it('prioritizes milestone tasks and links to their standalone page', async () => {
    vi.mocked(projectsApi.getProject).mockResolvedValue(MILESTONE_DETAIL)
    render(
      <MemoryRouter initialEntries={['/projects/12/milestones/m1']}>
        <Routes>
          <Route
            path="/projects/:number/milestones/:milestoneID"
            element={<ProjectDetailPage view="milestone" />}
          />
          <Route path="/tasks/:number" element={<h1>Standalone task route</h1>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Tonight' })).toBeVisible()
    expect(screen.queryByText('Ship and verify the workspace refinements'))
      .not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '里程碑详情' }))
      .toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: /验收 0\/0/ }))
      .toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: '完成里程碑' })).toBeVisible()
    expect(screen.getByRole('button', { name: '完成里程碑' })).toBeDisabled()
    expect(screen.getByText('完成准备度：尚有任务未结束')).toBeVisible()
    expect(screen.getByText(/1 项任务未结束 · 0\/0 项验收未满足/)).toBeVisible()

    const taskLink = await screen.findByRole('link', {
      name: 'Polish compact project workspace',
    })
    expect(taskLink).toHaveAttribute(
      'href',
      '/tasks/501',
    )

    fireEvent.click(taskLink)

    expect(await screen.findByRole('heading', { name: 'Standalone task route' })).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('makes waiting acceptance the next action when every task has ended', async () => {
    vi.mocked(projectsApi.getProject).mockResolvedValue(milestoneDetail(
      'active',
      [milestoneTask(601, 'm1', 'done'), milestoneTask(602, 'm1', 'cancelled')],
      ['failed', null],
    ))
    render(
      <MemoryRouter initialEntries={['/projects/12/milestones/m1']}>
        <Routes>
          <Route
            path="/projects/:number/milestones/:milestoneID"
            element={<ProjectDetailPage view="milestone" />}
          />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('完成准备度：等待验收')).toBeVisible()
    expect(screen.getByText(/0 项任务未结束 · 2\/2 项验收未满足/)).toBeVisible()
    expect(screen.getByText('下一步：完成 2 项未满足的验收检查。')).toBeVisible()
    expect(screen.getByRole('button', { name: '完成里程碑' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '前往验收' })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '前往验收' }))

    expect(screen.getByRole('button', { name: /验收 0\/2/ })).toHaveFocus()
    expect(screen.getByRole('button', { name: /验收 0\/2/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it('enables visible completion when tasks and acceptance are satisfied', async () => {
    vi.mocked(projectsApi.getProject).mockResolvedValue(milestoneDetail(
      'active',
      [milestoneTask(601, 'm1', 'done')],
      ['passed', 'waived'],
    ))
    render(
      <MemoryRouter initialEntries={['/projects/12/milestones/m1']}>
        <Routes>
          <Route
            path="/projects/:number/milestones/:milestoneID"
            element={<ProjectDetailPage view="milestone" />}
          />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('完成准备度：可以完成')).toBeVisible()
    expect(screen.getByText(/0 项任务未结束 · 0\/2 项验收未满足/)).toBeVisible()
    expect(screen.getByRole('button', { name: '完成里程碑' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '里程碑详情' }))
      .toHaveAttribute('aria-expanded', 'false')
  })

  it('completes through the existing lifecycle API and reloads the completed milestone', async () => {
    const ready = milestoneDetail('active', [milestoneTask(601, 'm1', 'done')], ['passed'])
    const completed = milestoneDetail('completed', [milestoneTask(601, 'm1', 'done')], ['passed'])
    vi.mocked(projectsApi.getProject)
      .mockResolvedValueOnce(ready)
      .mockResolvedValueOnce(completed)
    vi.mocked(projectsApi.applyMilestoneLifecycle).mockResolvedValue(completed.milestones[0])
    render(
      <MemoryRouter initialEntries={['/projects/12/milestones/m1']}>
        <Routes>
          <Route
            path="/projects/:number/milestones/:milestoneID"
            element={<ProjectDetailPage view="milestone" />}
          />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: '完成里程碑' }))

    expect(await screen.findByText('里程碑已完成，最新状态已加载。')).toHaveAttribute('role', 'status')
    expect(screen.getByText('完成准备度：里程碑已完成')).toBeVisible()
    expect(screen.queryByRole('button', { name: '完成里程碑' })).not.toBeInTheDocument()
    expect(projectsApi.applyMilestoneLifecycle).toHaveBeenCalledWith(12, 1, 'm1', 1, 'complete')
    expect(projectsApi.getProject).toHaveBeenCalledTimes(2)
  })

  it('does not claim completion state was refreshed when the success refresh fails', async () => {
    const ready = milestoneDetail('active', [milestoneTask(601, 'm1', 'done')], ['passed'])
    vi.mocked(projectsApi.getProject)
      .mockResolvedValueOnce(ready)
      .mockRejectedValueOnce(new Error('refresh unavailable'))
    vi.mocked(projectsApi.applyMilestoneLifecycle).mockResolvedValue(ready.milestones[0])
    render(
      <MemoryRouter initialEntries={['/projects/12/milestones/m1']}>
        <Routes>
          <Route
            path="/projects/:number/milestones/:milestoneID"
            element={<ProjectDetailPage view="milestone" />}
          />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: '完成里程碑' }))

    expect(await screen.findByText(
      '里程碑操作已提交，但无法加载最新状态。请刷新页面后确认。',
    )).toHaveAttribute('role', 'alert')
    expect(screen.queryByText('里程碑已完成，最新状态已加载。')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '完成里程碑' })).toBeDisabled()
  })

  it.each([
    {
      label: 'domain conflict',
      problem: new ProblemError(409, 'CONFLICT', 'request-409'),
      latest: milestoneDetail('active', [milestoneTask(601, 'm1', 'done')], ['failed']),
      feedback: '后端拒绝完成：当前状态不满足完成条件。已加载最新状态，请按下方提示处理后重试。',
      readiness: '完成准备度：等待验收',
    },
    {
      label: 'version conflict',
      problem: new ProblemError(412, 'VERSION_CONFLICT', 'request-412'),
      latest: milestoneDetail('completed', [milestoneTask(601, 'm1', 'done')], ['passed']),
      feedback: '里程碑已被其他用户或 Agent 更新，已加载最新状态，请重新确认。',
      readiness: '完成准备度：里程碑已完成',
    },
  ])('shows inline feedback and reloads after a $label', async ({ problem, latest, feedback, readiness }) => {
    const ready = milestoneDetail('active', [milestoneTask(601, 'm1', 'done')], ['passed'])
    vi.mocked(projectsApi.getProject)
      .mockResolvedValueOnce(ready)
      .mockResolvedValueOnce(latest)
    vi.mocked(projectsApi.applyMilestoneLifecycle).mockRejectedValue(problem)
    render(
      <MemoryRouter initialEntries={['/projects/12/milestones/m1']}>
        <Routes>
          <Route
            path="/projects/:number/milestones/:milestoneID"
            element={<ProjectDetailPage view="milestone" />}
          />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: '完成里程碑' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(feedback)
    expect(screen.getByText(readiness)).toBeVisible()
    expect(projectsApi.getProject).toHaveBeenCalledTimes(2)
    if (latest.milestones[0].status === 'active') {
      expect(screen.getByRole('button', { name: '完成里程碑' })).toBeDisabled()
    } else {
      expect(screen.queryByRole('button', { name: '完成里程碑' })).not.toBeInTheDocument()
    }
  })

  it.each([
    {
      label: 'domain conflict',
      problem: new ProblemError(409, 'CONFLICT', 'request-409'),
      feedback: '后端拒绝完成，但无法加载最新状态。请刷新页面后确认当前阻塞原因。',
    },
    {
      label: 'version conflict',
      problem: new ProblemError(412, 'VERSION_CONFLICT', 'request-412'),
      feedback: '里程碑已被其他用户或 Agent 更新，但无法加载最新状态。请刷新页面后确认。',
    },
  ])('keeps completion blocked when refresh fails after a $label', async ({ problem, feedback }) => {
    const ready = milestoneDetail('active', [milestoneTask(601, 'm1', 'done')], ['passed'])
    vi.mocked(projectsApi.getProject)
      .mockResolvedValueOnce(ready)
      .mockRejectedValueOnce(new Error('refresh unavailable'))
    vi.mocked(projectsApi.applyMilestoneLifecycle).mockRejectedValue(problem)
    render(
      <MemoryRouter initialEntries={['/projects/12/milestones/m1']}>
        <Routes>
          <Route
            path="/projects/:number/milestones/:milestoneID"
            element={<ProjectDetailPage view="milestone" />}
          />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: '完成里程碑' }))

    expect(await screen.findByText(feedback)).toHaveAttribute('role', 'alert')
    expect(screen.getByRole('button', { name: '完成里程碑' })).toBeDisabled()
  })

  it('uses a stable completion fallback for an unknown lifecycle error', async () => {
    const ready = milestoneDetail('active', [milestoneTask(601, 'm1', 'done')], ['passed'])
    vi.mocked(projectsApi.getProject).mockResolvedValue(ready)
    vi.mocked(projectsApi.applyMilestoneLifecycle).mockRejectedValue({ failure: 'opaque' })
    render(
      <MemoryRouter initialEntries={['/projects/12/milestones/m1']}>
        <Routes>
          <Route
            path="/projects/:number/milestones/:milestoneID"
            element={<ProjectDetailPage view="milestone" />}
          />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: '完成里程碑' }))

    expect(await screen.findByText(
      '完成失败：暂时无法完成里程碑，请稍后重试。',
    )).toHaveAttribute('role', 'alert')
  })

  it('updates Milestone task counts when the task composer creates a task', async () => {
    vi.mocked(projectsApi.getProject).mockResolvedValue(MILESTONE_DETAIL)
    render(
      <MemoryRouter initialEntries={['/projects/12/milestones/m1']}>
        <Routes>
          <Route
            path="/projects/:number/milestones/:milestoneID"
            element={<ProjectDetailPage view="milestone" />}
          />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('0/1 项任务已结束')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '新建任务' }))
    const onCreated = openTaskComposer.mock.calls.at(-1)?.[0].onCreated as (task: Task) => void
    act(() => onCreated({ ...TASK, id: 'task-502', number: 502, title: 'Second task' }))

    expect(screen.getByText('0/2 项任务已结束')).toBeVisible()
  })
})
