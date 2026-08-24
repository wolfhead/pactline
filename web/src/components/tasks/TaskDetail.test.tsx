import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import TaskDetail from './TaskDetail'

function openMenu(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
}
import * as acceptanceApi from '@/api/acceptance'
import * as tasksApi from '@/api/tasks'
import * as projectsApi from '@/api/projects'
import * as workflowApi from '@/api/task-workflow'
import { ProblemError } from '@/api/v1/client'
import type { Task, TaskThreadItem } from '@/task-types'

vi.mock('@/api/tasks')
vi.mock('@/api/projects')
vi.mock('@/api/acceptance')
vi.mock('@/api/task-workflow')
vi.mock('@/identity', () => ({
  useIdentity: () => ({
    me: { id: 'u1', name: '张沁', email: 'a@example.test' },
    users: [{ id: 'u1', name: '张沁', email: 'a@example.test' }],
  }),
}))

const USERS = [{ id: 'u1', name: '张沁', email: 'a@example.test' }]
const TASK: Task = {
  id: 'id-142', number: 142, version: 1, title: '修复竞价超时导致的丢量',
  context: '竞价请求近期频繁超时', expected_result: '恢复稳定流量且不再发生异常丢量',
  description: '丢量比例升到 4.2%', phase: 'backlog', activity: null,
  review_cycle: 0, main_thread_id: '11111111-1111-4111-8111-111111111111',
  priority: 'high', assignee: USERS[0], creator: USERS[0], start_date: null,
  due_date: '2026-07-30', project: { id: 'p1', number: 12, name: 'Task Manager' },
  milestone: null, labels: [], parent: null, children: [], dependencies: [],
  dependents: [], blocked: false, created_at: '', updated_at: '', completed_at: null,
  archived_at: null,
}

const MAIN_THREAD = {
  id: TASK.main_thread_id,
  task_id: TASK.id,
  role: 'main' as const,
  version: 1,
  created_at: '2026-08-13T00:00:00Z',
  updated_at: '2026-08-13T00:00:00Z',
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

beforeEach(() => {
  vi.mocked(tasksApi.getTask).mockResolvedValue(TASK)
  vi.mocked(tasksApi.listActivity).mockResolvedValue([])
  vi.mocked(tasksApi.listTaskAttachments).mockResolvedValue([])
  vi.mocked(tasksApi.listLabels).mockResolvedValue([])
  vi.mocked(projectsApi.listProjectMembers).mockResolvedValue([])
  vi.mocked(projectsApi.getProject).mockRejectedValue(new Error('No milestones in fixture'))
  vi.mocked(acceptanceApi.listTaskCriteria).mockResolvedValue([])
  vi.mocked(workflowApi.listTaskStageClaims).mockResolvedValue([])
  vi.mocked(workflowApi.listTaskThreads).mockResolvedValue([MAIN_THREAD])
  vi.mocked(workflowApi.listThreadItems).mockResolvedValue([])
})

function renderDetail(onPatched = vi.fn()) {
  render(
    <MemoryRouter>
      <TaskDetail number={142} users={USERS} onPatched={onPatched} />
    </MemoryRouter>,
  )
  return onPatched
}

describe('TaskDetail', () => {
  it('uses the requested heading level when the inspector fails to load', async () => {
    vi.mocked(tasksApi.getTask).mockRejectedValue(new Error('Network unavailable'))
    renderDetail()

    expect(await screen.findByRole('heading', { name: '任务加载失败', level: 2 })).toBeVisible()
  })

  it('shows command-driven phase state without status or execution-mode editors', async () => {
    renderDetail()
    await screen.findByText(TASK.title)

    expect(screen.getByRole('status', { name: '待规划' })).toBeVisible()
    expect(screen.getByRole('button', { name: '标记可领取' })).toBeVisible()
    expect(screen.queryByRole('combobox', { name: '状态' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: '执行方式' })).not.toBeInTheDocument()
  })

  it('keeps Project immutable while leaving Milestone editable', async () => {
    renderDetail()
    await screen.findByText(TASK.title)

    expect(screen.getByText('#12 Task Manager')).toHaveAttribute(
      'title',
      '任务创建后不能移到其他项目',
    )
    expect(screen.queryByLabelText('项目')).not.toBeInTheDocument()
    expect(screen.getByLabelText('里程碑')).toBeVisible()
  })

  it('renders Task brief fields as Markdown with one object-owned action menu', async () => {
    vi.mocked(tasksApi.getTask).mockResolvedValue({
      ...TASK,
      context: '## Incident context\n\n- Reproduced in staging',
      expected_result: '**Stable** release',
    })

    renderDetail()

    expect(await screen.findByRole('heading', { name: 'Incident context', level: 2 })).toBeVisible()
    expect(screen.getByText('Reproduced in staging').closest('li')).not.toBeNull()
    expect(screen.getByText('Stable').closest('strong')).not.toBeNull()
    const brief = screen.getByRole('region', { name: 'Task Brief' })
    openMenu(within(brief).getByRole('button', { name: 'Task Brief 更多操作' }))
    expect(screen.getByRole('menuitem', { name: '编辑 Task Brief' })).toBeVisible()
    expect(screen.queryByRole('button', { name: '编辑背景 / 问题' })).not.toBeInTheDocument()
  })

  it('presents one authored Task Brief while saving and cancelling all source fields together', async () => {
    const datedTask = {
      ...TASK,
      created_at: '2026-08-20T08:00:00Z',
      updated_at: '2026-08-21T09:30:00Z',
    }
    vi.mocked(tasksApi.getTask).mockResolvedValue(datedTask)
    vi.mocked(tasksApi.updateTask).mockImplementation(async (_number, _version, patch) => ({
      ...datedTask,
      ...patch,
      version: datedTask.version + 1,
    }))

    renderDetail()

    const brief = await screen.findByRole('region', { name: 'Task Brief' })
    expect(brief).toHaveAttribute('data-task-brief')
    expect(within(brief).getByText('张沁')).toBeVisible()
    expect(within(brief).getByText('已编辑')).toBeVisible()
    expect(within(brief).getByRole('region', { name: '背景 / 问题' })).toBeVisible()
    expect(within(brief).getByRole('region', { name: '期望结果' })).toBeVisible()
    expect(within(brief).getByRole('region', { name: '补充说明' })).toBeVisible()

    openMenu(within(brief).getByRole('button', { name: 'Task Brief 更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '编辑 Task Brief' }))
    fireEvent.change(within(brief).getByRole('textbox', { name: '背景 / 问题 Markdown' }), {
      target: { value: 'A draft that should be cancelled' },
    })
    fireEvent.click(within(brief).getByRole('button', { name: '取消' }))
    expect(within(brief).getByText(TASK.context)).toBeVisible()
    expect(tasksApi.updateTask).not.toHaveBeenCalled()

    openMenu(within(brief).getByRole('button', { name: 'Task Brief 更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '编辑 Task Brief' }))
    fireEvent.change(within(brief).getByRole('textbox', { name: '期望结果 Markdown' }), {
      target: { value: 'A jointly saved expected result' },
    })
    fireEvent.change(within(brief).getByRole('textbox', { name: '补充说明 Markdown' }), {
      target: { value: '' },
    })
    fireEvent.click(within(brief).getByRole('button', { name: '保存 Task Brief' }))
    await waitFor(() => expect(tasksApi.updateTask).toHaveBeenCalledWith(
      TASK.number,
      TASK.version,
      {
        context: TASK.context,
        expected_result: 'A jointly saved expected result',
        description: '',
      },
    ))
    expect(within(brief).getByText('暂无补充说明。')).toBeVisible()
  })

  it('keeps permission and ETag conflict recovery visible when a Brief save is rejected', async () => {
    const forbidden = new ProblemError(403, 'FORBIDDEN', 'request-forbidden')
    forbidden.message = '没有权限编辑任务'
    vi.mocked(tasksApi.updateTask).mockRejectedValueOnce(forbidden)

    renderDetail()
    const brief = await screen.findByRole('region', { name: 'Task Brief' })
    openMenu(within(brief).getByRole('button', { name: 'Task Brief 更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '编辑 Task Brief' }))
    fireEvent.change(within(brief).getByRole('textbox', { name: '背景 / 问题 Markdown' }), {
      target: { value: 'Forbidden context' },
    })
    fireEvent.click(within(brief).getByRole('button', { name: '保存 Task Brief' }))
    expect(await screen.findByText('更新失败：没有权限编辑任务，已恢复原状态')).toBeVisible()
    expect(within(brief).getByText(TASK.context)).toBeVisible()

    const latest = { ...TASK, version: 7, context: 'Context saved by another editor' }
    vi.mocked(tasksApi.updateTask).mockRejectedValueOnce(
      new ProblemError(409, 'VERSION_CONFLICT', 'request-conflict', latest.version),
    )
    vi.mocked(tasksApi.getTask).mockResolvedValueOnce(latest)
    openMenu(within(brief).getByRole('button', { name: 'Task Brief 更多操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '编辑 Task Brief' }))
    fireEvent.change(within(brief).getByRole('textbox', { name: '期望结果 Markdown' }), {
      target: { value: 'Conflicting result' },
    })
    fireEvent.click(within(brief).getByRole('button', { name: '保存 Task Brief' }))

    expect(await screen.findByText('内容已被其他用户或 Agent 更新，已加载最新版本。')).toBeVisible()
    expect(within(brief).getByText('Context saved by another editor')).toBeVisible()
  })

  it('renders document-level GFM safely inside the bounded Brief surface', async () => {
    vi.mocked(tasksApi.getTask).mockResolvedValue({
      ...TASK,
      context: `# Release notes

> Keep the rollout reversible.

- [x] Table verified
- [ ] Mobile verified

| Surface | Result |
| --- | --- |
| Task Brief | Ready |

Use \`inline code\` and a [very long link](https://example.com/${'path/'.repeat(24)}).

\`\`\`ts
const result = 'safe';
\`\`\`

<button onclick="alert('unsafe')">Unsafe HTML</button>`,
    })

    renderDetail()
    const brief = await screen.findByRole('region', { name: 'Task Brief' })

    expect(within(brief).getByRole('heading', { name: 'Release notes', level: 1 })).toBeVisible()
    expect(within(brief).getAllByRole('checkbox')).toHaveLength(2)
    expect(within(brief).getByRole('table')).toBeVisible()
    expect(brief.querySelector('blockquote')).toHaveTextContent('Keep the rollout reversible.')
    expect(brief.querySelector('pre code.language-ts')).toHaveTextContent("const result = 'safe';")
    expect(within(brief).getByRole('link', { name: 'very long link' })).toHaveAttribute('target', '_blank')
    expect(within(brief).queryByRole('button', { name: 'Unsafe HTML' })).not.toBeInTheDocument()
    expect(brief.querySelector('.markdown-body--document')).not.toBeNull()
  })

  it('marks a backlog Task ready through the workflow command and reloads it', async () => {
    const readyTask: Task = { ...TASK, version: 2, phase: 'ready', activity: 'available' }
    vi.mocked(workflowApi.markTaskReady).mockResolvedValue({
      task_id: TASK.id, task_number: TASK.number, version: 2,
      phase: 'ready', activity: 'available', review_cycle: 0,
      main_thread_id: TASK.main_thread_id,
    })
    vi.mocked(tasksApi.getTask)
      .mockResolvedValueOnce(TASK)
      .mockResolvedValueOnce(readyTask)

    const onPatched = renderDetail()
    fireEvent.click(await screen.findByRole('button', { name: '标记可领取' }))

    await waitFor(() => expect(workflowApi.markTaskReady).toHaveBeenCalledWith(142, 1))
    await waitFor(() => expect(onPatched).toHaveBeenCalledWith(readyTask))
  })

  it('separates repeatable work records from completing execution', async () => {
	const workingTask: Task = {
		...TASK, version: 3, phase: 'in_progress', activity: 'working', review_cycle: 0,
	}
	const executionClaim = {
		id: '33333333-3333-4333-8333-333333333333', task_id: TASK.id,
		task_number: TASK.number, stage: 'execution' as const,
		claimed_by: { type: 'user' as const, user_id: 'u1' }, subject_user_id: 'u1',
		authentication_method: 'session' as const, client_kind: 'web', status: 'active' as const,
		version: 1, expires_at: '', created_at: '', updated_at: '',
	}
	vi.mocked(tasksApi.getTask).mockResolvedValue(workingTask)
	vi.mocked(workflowApi.listTaskStageClaims).mockResolvedValue([executionClaim])
	vi.mocked(workflowApi.recordTaskWorkSubmission).mockResolvedValue({
		task: {
			task_id: TASK.id, task_number: TASK.number, version: 3,
			phase: 'in_progress', activity: 'working', review_cycle: 0,
			main_thread_id: TASK.main_thread_id,
		},
		claim: executionClaim,
		submission: {
			id: '44444444-4444-4444-8444-444444444444', thread_id: TASK.main_thread_id,
			kind: 'work_submission', author: executionClaim.claimed_by,
		body: '## 完成\n\n实现与测试完成。', mentioned_user_ids: [], version: 1,
			created_at: '', updated_at: '',
		},
	})

		renderDetail()
		await screen.findByText(TASK.title)
	expect(screen.getByRole('button', { name: '记录工作' })).toBeVisible()
	expect(screen.getByRole('button', { name: '完成执行，进入验收' })).toBeVisible()

		fireEvent.click(screen.getByRole('button', { name: '记录工作' }))
		const workflow = screen.getByRole('region', { name: '任务工作流' })
		fireEvent.change(within(workflow).getByLabelText('记录工作'), { target: { value: '## 完成\n\n实现与测试完成。' } })
		fireEvent.click(within(workflow).getByRole('tab', { name: '预览' }))
		expect(within(workflow).getByRole('heading', { name: '完成', level: 2 })).toBeVisible()
		fireEvent.click(screen.getByRole('button', { name: '确认' }))

		await waitFor(() => expect(workflowApi.recordTaskWorkSubmission).toHaveBeenCalledWith(
			142, 3, executionClaim, '## 完成\n\n实现与测试完成。',
		))
	await waitFor(() => expect(workflowApi.listThreadItems).toHaveBeenCalledTimes(2))
	expect(workflowApi.completeTaskExecution).not.toHaveBeenCalled()
  })

  it('renders Main Thread and posts a human message through the unified API', async () => {
    vi.mocked(workflowApi.createThreadMessage).mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      thread_id: MAIN_THREAD.id,
      kind: 'message',
      author: { type: 'user', user_id: 'u1' },
      body: '补充复现日志。',
      mentioned_user_ids: [],
      version: 1,
      created_at: '2026-08-13T01:00:00Z',
      updated_at: '2026-08-13T01:00:00Z',
    })
    renderDetail()

    const composer = await screen.findByRole('textbox', { name: '向当前 Thread 发送消息' })
    fireEvent.change(composer, { target: { value: '补充复现日志。' } })
    fireEvent.click(screen.getByRole('button', { name: '发送评论' }))

    await waitFor(() => expect(workflowApi.createThreadMessage).toHaveBeenCalledWith(
      MAIN_THREAD.id,
      '补充复现日志。',
      'message',
    ))
    expect(await screen.findByText('补充复现日志。')).toBeVisible()
  })

  it('renders stored Thread bodies as GitHub-Flavored Markdown', async () => {
    vi.mocked(workflowApi.listThreadItems).mockResolvedValue([{
      id: '55555555-5555-4555-8555-555555555555',
      thread_id: MAIN_THREAD.id,
      kind: 'work_submission',
      author: { type: 'agent', ref: 'api-token/codex' },
      body: '## Verification\n\n- TypeScript passed\n- Playwright passed',
      mentioned_user_ids: [],
      version: 1,
      created_at: '2026-08-13T01:30:00Z',
      updated_at: '2026-08-13T01:30:00Z',
    }])

    renderDetail()

    expect(await screen.findByRole('heading', { name: 'Verification', level: 2 })).toBeVisible()
    expect(screen.getByText('TypeScript passed').closest('li')).not.toBeNull()
  })

  it('gives comments, Fleet records, and system events distinct timeline hierarchy', async () => {
    vi.mocked(workflowApi.listThreadItems).mockResolvedValue([
      {
        id: 'message-1', thread_id: MAIN_THREAD.id, kind: 'message',
        author: { type: 'user', user_id: 'u1' }, body: 'A normal authored comment.',
        mentioned_user_ids: [], version: 1,
        created_at: '2026-08-13T01:00:00Z', updated_at: '2026-08-13T01:00:00Z',
      },
      {
        id: 'work-1', thread_id: MAIN_THREAD.id, kind: 'work_submission',
        author: { type: 'agent', ref: 'api-token/fleet' }, body: '## Delivery\n\nFocused tests passed.',
        mentioned_user_ids: [], version: 1,
        created_at: '2026-08-13T01:01:00Z', updated_at: '2026-08-13T01:01:00Z',
      },
      {
        id: 'system-1', thread_id: MAIN_THREAD.id, kind: 'system_event',
        author: { type: 'system' }, body: 'execution Claim started',
        mentioned_user_ids: [], version: 1,
        created_at: '2026-08-13T01:02:00Z', updated_at: '2026-08-13T01:02:00Z',
      },
    ])

    renderDetail()

    const comment = (await screen.findByText('A normal authored comment.')).closest('article')!
    const work = screen.getByRole('heading', { name: 'Delivery', level: 2 }).closest('article')!
    const system = screen.getByText('execution Claim started').closest('article')!
    expect(comment.querySelector('[data-timeline-surface="comment"]')).not.toBeNull()
    expect(work.querySelector('[data-timeline-surface="fleet-record"]')).not.toBeNull()
    expect(system.querySelector('[data-timeline-surface="compact"]')).not.toBeNull()
    expect(within(comment).getByText('你')).toBeVisible()
    expect(within(work).getByText('api-token/fleet')).toBeVisible()
    expect(within(system).getByText('系统')).toBeVisible()
  })

  it('renders merged Issue requests and conclusions as Markdown', async () => {
    vi.mocked(workflowApi.listThreadItems).mockResolvedValue([{
      id: '66666666-6666-4666-8666-666666666666',
      thread_id: MAIN_THREAD.id,
      kind: 'issue_resolution',
      author: { type: 'system' },
      issue_resolution: {
        issue_thread_id: '77777777-7777-4777-8777-777777777777',
        issue_type: 'decision_required',
        request: '### Decision needed\n\nChoose the rollout strategy.',
        resolution: '**Approved:** use the staged rollout.',
        opened_by: { type: 'agent', ref: 'api-token/codex' },
        resolved_by: { type: 'user', user_id: 'u1' },
        opened_at: '2026-08-13T01:00:00Z',
        resolved_at: '2026-08-13T02:00:00Z',
      },
      mentioned_user_ids: [],
      version: 1,
      created_at: '2026-08-13T02:00:00Z',
      updated_at: '2026-08-13T02:00:00Z',
    }])

    renderDetail()

    expect(await screen.findByRole('heading', { name: 'Decision needed', level: 3 })).toBeVisible()
    expect(screen.getByText('Approved:').closest('strong')).not.toBeNull()
  })

  it('posts an immutable progress Item through the same Main Thread composer', async () => {
    vi.mocked(workflowApi.createThreadMessage).mockResolvedValue({
      id: '33333333-3333-4333-8333-333333333333',
      thread_id: MAIN_THREAD.id,
      kind: 'progress',
      author: { type: 'agent', ref: 'api-token/codex' },
      body: '实现和定向测试已完成。',
      mentioned_user_ids: [],
      version: 1,
      created_at: '2026-08-13T02:00:00Z',
      updated_at: '2026-08-13T02:00:00Z',
    })
    renderDetail()

    fireEvent.change(await screen.findByLabelText('Thread Item 类型'), {
      target: { value: 'progress' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: '向当前 Thread 发送消息' }), {
      target: { value: '实现和定向测试已完成。' },
    })
    fireEvent.click(screen.getByRole('button', { name: '发送评论' }))

    await waitFor(() => expect(workflowApi.createThreadMessage).toHaveBeenCalledWith(
      MAIN_THREAD.id,
      '实现和定向测试已完成。',
      'progress',
    ))
    const progress = screen.getByText('实现和定向测试已完成。').closest('article')
    expect(progress).not.toBeNull()
    expect(within(progress!).getByText('进展', { exact: true })).toBeVisible()
  })

  it('preserves a new draft when the previous Thread Item finishes sending', async () => {
    let finishSending!: (item: TaskThreadItem) => void
    vi.mocked(workflowApi.createThreadMessage).mockReturnValue(new Promise((resolve) => {
      finishSending = resolve
    }))
    renderDetail()

    const composer = await screen.findByRole('textbox', { name: '向当前 Thread 发送消息' })
    fireEvent.change(composer, { target: { value: '第一条消息' } })
    fireEvent.click(screen.getByRole('button', { name: '发送评论' }))
    fireEvent.change(composer, { target: { value: '下一条草稿' } })

    finishSending({
      id: '44444444-4444-4444-8444-444444444444',
      thread_id: MAIN_THREAD.id,
      kind: 'message',
      author: { type: 'user', user_id: 'u1' },
      body: '第一条消息',
      mentioned_user_ids: [],
      version: 1,
      created_at: '2026-08-13T03:00:00Z',
      updated_at: '2026-08-13T03:00:00Z',
    })

    await screen.findByText('第一条消息')
    expect(composer).toHaveValue('下一条草稿')
    expect(screen.getByRole('button', { name: '发送评论' })).toBeEnabled()
  })
})
