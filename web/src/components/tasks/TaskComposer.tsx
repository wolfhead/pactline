import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  LoaderCircle,
  Paperclip,
  Upload,
  UserRound,
  X,
} from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  completeTaskAttachmentUploadVersioned,
  createTask,
  createTaskAttachmentUpload,
  uploadTaskAttachment,
} from '@/api/tasks'
import { getProject, listProjects, type Milestone, type Project } from '@/api/projects'
import { listLabels } from '@/api/tasks'
import AssigneeControl from './controls/AssigneeControl'
import DueDateControl from './controls/DueDateControl'
import LabelControl from './controls/LabelControl'
import PriorityControl from './controls/PriorityControl'
import { useIdentity } from '@/identity'
import type { Label, Task, TaskPriority } from '@/task-types'

interface OpenTaskComposerOptions {
  projectNumber?: number
  milestoneID?: string
  onCreated?: (task: Task) => void
}

interface TaskComposerContextValue {
  openTaskComposer: (options?: OpenTaskComposerOptions) => void
  options: OpenTaskComposerOptions
  returnTo: string
  completeTaskCreation: (task: Task) => void
  cancelTaskCreation: () => void
}

const TaskComposerContext = createContext<TaskComposerContextValue | null>(null)

const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024
const MAX_ATTACHMENTS = 100

type StagedAttachmentStatus = 'ready' | 'uploading' | 'uploaded' | 'failed'

interface StagedAttachment {
  id: number
  file: File
  status: StagedAttachmentStatus
  error?: string
}

export function TaskComposerProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { isReadOnly } = useIdentity()
  const [options, setOptions] = useState<OpenTaskComposerOptions>({})
  const [returnTo, setReturnTo] = useState('/tasks')

  const openTaskComposer = useCallback((next: OpenTaskComposerOptions = {}) => {
    if (isReadOnly) return
    setOptions(next)
    const params = new URLSearchParams()
    if (next.projectNumber) params.set('project', String(next.projectNumber))
    if (next.milestoneID) params.set('milestone', next.milestoneID)
    const source = `${location.pathname}${location.search}${location.hash}`
    setReturnTo(source.startsWith('/tasks/new') ? '/tasks' : source)
    navigate(`/tasks/new${params.size > 0 ? `?${params.toString()}` : ''}`)
  }, [isReadOnly, location.hash, location.pathname, location.search, navigate])

  const completeTaskCreation = useCallback((task: Task) => {
    options.onCreated?.(task)
    setOptions({})
    navigate(`/tasks/${task.number}`, { state: { taskSource: returnTo } })
  }, [navigate, options, returnTo])

  const cancelTaskCreation = useCallback(() => {
    setOptions({})
    navigate(returnTo)
  }, [navigate, returnTo])

  const value = useMemo(() => ({
    openTaskComposer,
    options,
    returnTo,
    completeTaskCreation,
    cancelTaskCreation,
  }), [cancelTaskCreation, completeTaskCreation, openTaskComposer, options, returnTo])

  return <TaskComposerContext.Provider value={value}>{children}</TaskComposerContext.Provider>
}

export function useTaskComposer(): TaskComposerContextValue {
  const value = useContext(TaskComposerContext)
  if (!value) {
    throw new Error('useTaskComposer must be used within TaskComposerProvider')
  }
  return value
}

export function TaskCreatePage() {
  const [searchParams] = useSearchParams()
  const { users, isReadOnly } = useIdentity()
  const {
    options,
    returnTo,
    completeTaskCreation,
    cancelTaskCreation,
  } = useTaskComposer()
  const requestedProject = options.projectNumber ?? Number(searchParams.get('project') ?? 0)
  const requestedMilestone = options.milestoneID ?? searchParams.get('milestone') ?? ''
  const [projects, setProjects] = useState<Project[]>([])
  const [milestones, setMilestones] = useState<Milestone[]>([])
  const [labels, setLabels] = useState<Label[]>([])
  const [projectNumber, setProjectNumber] = useState(requestedProject)
  const [milestoneID, setMilestoneID] = useState(requestedMilestone)
  const [assigneeID, setAssigneeID] = useState<string | null>(null)
  const [priority, setPriority] = useState<TaskPriority>('none')
  const [startDate, setStartDate] = useState<string | null>(null)
  const [dueDate, setDueDate] = useState<string | null>(null)
  const [selectedLabels, setSelectedLabels] = useState<Label[]>([])
  const [loadingProjects, setLoadingProjects] = useState(true)
  const [loadingMilestones, setLoadingMilestones] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [createdTask, setCreatedTask] = useState<Task | null>(null)
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([])
  const [attachmentNotice, setAttachmentNotice] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const nextAttachmentID = useRef(1)

  function updateAttachment(id: number, patch: Partial<StagedAttachment>) {
    setStagedAttachments((current) => current.map((attachment) => (
      attachment.id === id ? { ...attachment, ...patch } : attachment
    )))
  }

  function addAttachments(files: File[]) {
    setAttachmentNotice('')
    setError('')
    const available = Math.max(0, MAX_ATTACHMENTS - stagedAttachments.length)
    const accepted = files.slice(0, available)
    const rejected = files.length - accepted.length
    const valid: StagedAttachment[] = []
    let invalid = 0
    for (const file of accepted) {
      if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) {
        invalid += 1
        continue
      }
      valid.push({ id: nextAttachmentID.current++, file, status: 'ready' })
    }
    setStagedAttachments((current) => [...current, ...valid])
    if (invalid > 0 || rejected > 0) {
      const reasons = []
      if (invalid > 0) reasons.push(`${invalid} 个文件为空或超过 100 MiB`)
      if (rejected > 0) reasons.push(`最多只能添加 ${MAX_ATTACHMENTS} 个附件`)
      setAttachmentNotice(`未添加：${reasons.join('；')}。`)
    }
  }

  function selectAttachments(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    addAttachments(files)
  }

  function dropAttachments(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (pending || createdTask) return
    addAttachments(Array.from(event.dataTransfer.files))
  }

  async function uploadAttachments(task: Task): Promise<Task | null> {
    let currentTask = task
    const candidates = stagedAttachments.filter(({ status }) => status !== 'uploaded')
    setAttachmentNotice('')
    for (const attachment of candidates) {
      updateAttachment(attachment.id, { status: 'uploading', error: undefined })
      try {
        const session = await createTaskAttachmentUpload(currentTask.number, attachment.file)
        await uploadTaskAttachment(session, attachment.file)
        const completed = await completeTaskAttachmentUploadVersioned(
          currentTask.number,
          session.id,
          currentTask.version,
        )
        currentTask = { ...currentTask, version: completed.taskVersion }
        setCreatedTask(currentTask)
        updateAttachment(attachment.id, { status: 'uploaded', error: undefined })
      } catch (reason) {
        const message = (reason as Error).message
        updateAttachment(attachment.id, { status: 'failed', error: message })
        setCreatedTask(currentTask)
        setAttachmentNotice(
          `任务 #${currentTask.number} 已创建，但附件上传未完成。请重试，或打开任务后继续添加。`,
        )
        return null
      }
    }
    return currentTask
  }

  useEffect(() => {
    let cancelled = false
    setLoadingProjects(true)
    listProjects()
      .then((nextProjects) => {
        if (cancelled) return
        setProjects(nextProjects)
        setProjectNumber((current) => {
          if (nextProjects.some((project) => project.number === current)) return current
          const remembered = Number(window.localStorage.getItem('task-create-project'))
          if (nextProjects.some((project) => project.number === remembered)) return remembered
          return nextProjects[0]?.number ?? 0
        })
      })
      .catch((reason) => {
        if (!cancelled) setError((reason as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoadingProjects(false)
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    listLabels()
      .then((nextLabels) => {
        if (!cancelled) setLabels(nextLabels)
      })
      .catch(() => {
        if (!cancelled) setLabels([])
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!projectNumber) {
      setMilestones([])
      return
    }
    let cancelled = false
    setLoadingMilestones(true)
    getProject(projectNumber)
      .then((detail) => {
        if (cancelled) return
        const available = detail.milestones.filter((item) => (
          item.status === 'planned' || item.status === 'active'
        ))
        setMilestones(available)
        setMilestoneID((current) => (
          available.some((item) => item.id === current) ? current : ''
        ))
      })
      .catch((reason) => {
        if (!cancelled) {
          setMilestones([])
          setError((reason as Error).message)
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMilestones(false)
      })
    return () => { cancelled = true }
  }, [projectNumber])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !projectNumber) return
    setPending(true)
    setError('')
    try {
      if (createdTask) {
        const completedTask = await uploadAttachments(createdTask)
        if (completedTask) completeTaskCreation(completedTask)
        return
      }
      const data = new FormData(event.currentTarget)
      const created = await createTask({
        title: String(data.get('title') ?? '').trim(),
        context: String(data.get('context') ?? '').trim(),
        expected_result: String(data.get('expected_result') ?? '').trim(),
        description: String(data.get('description') ?? '').trim(),
        project_number: projectNumber,
        milestone_id: milestoneID || null,
        assignee_id: assigneeID,
        priority,
        start_date: startDate,
        due_date: dueDate,
        label_ids: selectedLabels.map((label) => label.id),
      })
      window.localStorage.setItem('task-create-project', String(projectNumber))
      setCreatedTask(created)
      if (stagedAttachments.length === 0) {
        completeTaskCreation(created)
        return
      }
      const completedTask = await uploadAttachments(created)
      if (completedTask) completeTaskCreation(completedTask)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setPending(false)
    }
  }

  const hasPendingAttachments = stagedAttachments.some(({ status }) => status !== 'uploaded')
  const disabled = pending || createdTask !== null

  if (isReadOnly) {
    return (
      <section role="alert" className="p-5 text-sm text-danger">
        当前处于只读查看，无法创建任务。
      </section>
    )
  }

  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-x-clip bg-surface">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/95 px-3 py-2.5 backdrop-blur sm:px-5">
        <Link
          to={returnTo}
          onClick={(event) => {
            event.preventDefault()
            if (!pending) cancelTaskCreation()
          }}
          className="inline-flex min-h-9 items-center gap-2 rounded-md px-2 text-sm font-medium text-fg-muted hover:bg-surface-subtle hover:text-fg"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          返回任务集合
        </Link>
      </header>

      <form
        id="task-create-form"
        onSubmit={(event) => void submit(event)}
        data-task-page-canvas
        className="mx-auto w-full min-w-0 max-w-[104rem] px-4 pb-12 pt-6 sm:px-6 lg:px-8"
      >
        <header className="min-w-0 border-b border-border pb-6">
          <h1 className="sr-only">新建任务</h1>
          <p className="text-xs font-medium text-fg-muted">新任务草稿 · 尚未创建</p>
          <Field label="任务标题" required className="mt-4">
            <input
              name="title"
              required
              autoFocus
              maxLength={500}
              disabled={disabled}
              placeholder="用一句简洁的行动描述概括任务"
              className={`${inputClass} py-2.5 text-lg font-semibold sm:text-xl`}
            />
          </Field>
        </header>

        <div className="mt-7 grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-10 2xl:grid-cols-[minmax(0,1fr)_22rem]">
          <main className="grid min-w-0 content-start gap-7">
            <section
              aria-labelledby="task-create-brief-title"
              className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface"
            >
              <header className="flex min-w-0 items-start gap-3 border-b border-border bg-surface-subtle/60 px-4 py-3 sm:px-5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-accent">
                  <UserRound className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="task-create-brief-title" className="text-sm font-semibold text-fg">Task Brief</h2>
                  <p className="mt-0.5 text-xs leading-5 text-fg-muted">
                    先说明为什么需要做，以及完成后应产生什么结果
                  </p>
                </div>
              </header>
              <div className="divide-y divide-border px-4 sm:px-5">
                <BriefDraftField
                  name="context"
                  label="背景 / 问题"
                  required
                  disabled={disabled}
                  placeholder="为什么需要做这件事？当前遇到了什么问题？"
                  hint="说明当前情况、触发原因或需要解决的问题。支持 Markdown。"
                />
                <BriefDraftField
                  name="expected_result"
                  label="期望结果"
                  required
                  disabled={disabled}
                  placeholder="完成后应该达到什么状态？"
                  hint="描述完成后的可观察变化，不必在这里编写正式验收项。"
                />
                <BriefDraftField
                  name="description"
                  label="补充说明"
                  disabled={disabled}
                  placeholder="添加约束、参考链接或实施提示…"
                />
              </div>
            </section>

            <AttachmentPicker
              attachments={stagedAttachments}
              notice={attachmentNotice}
              disabled={disabled}
              busy={pending}
              inputRef={fileInputRef}
              onSelect={selectAttachments}
              onDrop={dropAttachments}
              onRemove={(id) => setStagedAttachments((current) => (
                current.filter((attachment) => attachment.id !== id)
              ))}
            />

            {error && <p role="alert" className="text-sm text-danger">创建失败：{error}</p>}

            <footer className="flex flex-wrap justify-end gap-2 border-t border-border py-4">
              <button
                type="button"
                disabled={pending}
                onClick={() => createdTask ? completeTaskCreation(createdTask) : cancelTaskCreation()}
                className="rounded-md border border-border-strong px-4 py-2 text-sm font-medium text-fg hover:bg-surface-subtle disabled:opacity-50"
              >
                {createdTask ? '打开任务' : '取消'}
              </button>
              <button
                type="submit"
                disabled={pending || loadingProjects || projects.length === 0}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg shadow-[0_4px_12px_rgb(37_99_235/0.18)] hover:bg-accent/90 disabled:cursor-wait disabled:opacity-50"
              >
                {pending
                  ? (createdTask ? '正在上传附件…' : '正在创建…')
                  : (createdTask && hasPendingAttachments ? '重试上传' : '创建任务')}
              </button>
            </footer>
          </main>

          <aside aria-label="新任务属性" className="min-w-0 lg:sticky lg:top-20 lg:self-start lg:border-l lg:border-border lg:pl-6">
            <h2 className="mb-3 text-sm font-semibold text-fg">属性</h2>
            <div className="grid min-w-0 grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 [&_[data-property-control]]:h-auto [&_[data-property-control]]:min-h-8 [&_[data-property-control]]:min-w-0 [&_[data-property-control]]:max-w-full [&_[data-property-control]]:justify-start [&_[data-property-control]]:whitespace-normal [&_[data-property-control]]:text-left [&_[data-property-control]]:text-sm">
              <PropertyLabel>项目</PropertyLabel>
              <select
                aria-label="项目"
                value={projectNumber || ''}
                disabled={disabled || loadingProjects || projects.length === 0}
                onChange={(event) => {
                  setProjectNumber(Number(event.target.value))
                  setMilestoneID('')
                  setError('')
                }}
                className={propertySelectClass}
              >
                {projects.length === 0 && <option value="">暂无可用项目</option>}
                {projects.map((project) => (
                  <option key={project.id} value={project.number}>#{project.number} {project.name}</option>
                ))}
              </select>

              <PropertyLabel>里程碑</PropertyLabel>
              <select
                aria-label="里程碑"
                value={milestoneID}
                disabled={disabled || !projectNumber || loadingMilestones}
                onChange={(event) => setMilestoneID(event.target.value)}
                className={propertySelectClass}
              >
                <option value="">项目 Backlog</option>
                {milestones.map((milestone) => (
                  <option key={milestone.id} value={milestone.id}>{milestone.name}</option>
                ))}
              </select>

              <PropertyLabel>负责人</PropertyLabel>
              <AssigneeControl
                value={assigneeID}
                users={users}
                onChange={setAssigneeID}
                ariaLabel="负责人"
                disabled={disabled}
              />

              <PropertyLabel>优先级</PropertyLabel>
              <PriorityControl
                value={priority}
                onChange={setPriority}
                ariaLabel="优先级"
                disabled={disabled}
              />

              <PropertyLabel>开始日期</PropertyLabel>
              <DueDateControl
                value={startDate}
                onChange={setStartDate}
                ariaLabel="开始日期"
                emptyLabel="无开始"
                pickerLabel="选择开始日期"
                disabled={disabled}
              />

              <PropertyLabel>截止日期</PropertyLabel>
              <DueDateControl value={dueDate} onChange={setDueDate} ariaLabel="截止日期" disabled={disabled} />

              <PropertyLabel>标签</PropertyLabel>
              <LabelControl
                value={selectedLabels}
                all={labels}
                onChange={(nextIDs) => setSelectedLabels(labels.filter((label) => nextIDs.includes(label.id)))}
                ariaLabel="标签"
                disabled={disabled}
              />
            </div>
            <section className="mt-6 border-t border-border pt-5" aria-labelledby="create-outcome-title">
              <h3 id="create-outcome-title" className="text-sm font-semibold text-fg">创建后</h3>
              <p className="mt-1 text-xs leading-5 text-fg-muted">
                任务进入项目 Backlog；可继续补充验收标准并开放执行 Claim。
              </p>
            </section>
          </aside>
        </div>
      </form>
    </div>
  )
}

function BriefDraftField({
  name,
  label,
  required,
  disabled,
  placeholder,
  hint,
}: {
  name: string
  label: string
  required?: boolean
  disabled: boolean
  placeholder: string
  hint?: string
}) {
  return (
    <Field label={label} required={required} className="py-5">
      <textarea
        name={name}
        required={required}
        rows={4}
        disabled={disabled}
        placeholder={placeholder}
        className={`${inputClass} min-h-28 resize-y leading-6`}
      />
      {hint && <span className="text-xs font-normal text-fg-muted">{hint}</span>}
    </Field>
  )
}

function PropertyLabel({ children }: { children: ReactNode }) {
  return <span className="text-sm text-fg-muted">{children}</span>
}

function AttachmentPicker({
  attachments,
  notice,
  disabled,
  busy,
  inputRef,
  onSelect,
  onDrop,
  onRemove,
}: {
  attachments: StagedAttachment[]
  notice: string
  disabled: boolean
  busy: boolean
  inputRef: RefObject<HTMLInputElement>
  onSelect: (event: ChangeEvent<HTMLInputElement>) => void
  onDrop: (event: DragEvent<HTMLDivElement>) => void
  onRemove: (id: number) => void
}) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby="task-attachment-label">
      <div>
        <h3 id="task-attachment-label" className="text-sm font-medium">附件</h3>
        <p className="mt-0.5 text-xs text-fg-muted">随任务一起提交；单个文件不超过 100 MiB。</p>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        disabled={disabled}
        onChange={onSelect}
      />
      <div
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
        className="flex min-h-20 items-center justify-center rounded-lg border border-dashed border-border-strong bg-surface-subtle px-4 py-3 text-center"
      >
        <div>
          <Paperclip className="mx-auto size-5 text-fg-muted" aria-hidden="true" />
          <button
            type="button"
            disabled={disabled || attachments.length >= MAX_ATTACHMENTS}
            onClick={() => inputRef.current?.click()}
            className="mt-1.5 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-accent hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:text-fg-muted disabled:opacity-60"
          >
            <Upload className="size-3.5" aria-hidden="true" />
            选择附件
          </button>
          <p className="mt-1 text-xs text-fg-muted">
            {busy
              ? '正在处理所选附件'
              : (disabled ? '任务已创建，可重试未完成的附件' : '也可以将文件拖到这里')}
          </p>
        </div>
      </div>

      {attachments.length > 0 && (
        <ul className="max-h-44 divide-y divide-border overflow-y-auto border-y border-border" aria-label="待上传附件">
          {attachments.map((attachment) => (
            <li key={attachment.id} className="flex items-center gap-2.5 py-2">
              <AttachmentStatusIcon status={attachment.status} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-fg">{attachment.file.name}</p>
                <p className={attachment.status === 'failed' ? 'text-xs text-danger' : 'text-xs text-fg-muted'}>
                  {attachment.status === 'failed'
                    ? `上传失败：${attachment.error}`
                    : `${formatBytes(attachment.file.size)} · ${attachmentStatusLabel(attachment.status)}`}
                </p>
              </div>
              {attachment.status !== 'uploaded' && (
                <button
                  type="button"
                  disabled={busy || attachment.status === 'uploading'}
                  onClick={() => onRemove(attachment.id)}
                  className="rounded-md p-1.5 text-fg-muted hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-40"
                  aria-label={`移除 ${attachment.file.name}`}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {notice && <p role="alert" className="text-sm text-danger">{notice}</p>}
    </section>
  )
}

function AttachmentStatusIcon({ status }: { status: StagedAttachmentStatus }) {
  if (status === 'uploaded') {
    return <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
  }
  if (status === 'uploading') {
    return <LoaderCircle className="size-4 shrink-0 animate-spin text-accent" aria-hidden="true" />
  }
  if (status === 'failed') {
    return <AlertCircle className="size-4 shrink-0 text-danger" aria-hidden="true" />
  }
  return <Paperclip className="size-4 shrink-0 text-fg-muted" aria-hidden="true" />
}

function attachmentStatusLabel(status: StagedAttachmentStatus): string {
  if (status === 'uploading') return '正在上传'
  if (status === 'uploaded') return '已上传'
  if (status === 'failed') return '上传失败'
  return '等待上传'
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function Field({
  label,
  required,
  hint,
  className,
  children,
}: {
  label: string
  required?: boolean
  hint?: string
  className?: string
  children: ReactNode
}) {
  return (
    <label className={`flex flex-col gap-1.5 text-sm font-medium ${className ?? ''}`}>
      <span>
        {label}
        {required && <span className="ml-1 text-danger" aria-hidden="true">*</span>}
      </span>
      {children}
      {hint && <span className="text-xs font-normal text-fg-muted">{hint}</span>}
    </label>
  )
}

const inputClass = 'w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm outline-none placeholder:text-fg-muted focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50'
const propertySelectClass = 'min-h-8 min-w-0 max-w-full rounded-md border border-transparent bg-transparent px-2 text-sm text-fg outline-none hover:bg-surface-subtle focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-50'
