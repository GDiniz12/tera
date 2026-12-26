import { useOpenTab } from '@/lib/navigation'
import { useId, useState } from 'react'
import { Plus, Play, CalendarDays, MoreHorizontal, Trash2 } from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Calendar } from '@/components/ui/calendar'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { Blank, Choice, reportError } from './common'
import { taskLabels, type Task, type TaskStatus } from '../../../shared/types'

const statuses = Object.entries(taskLabels).map(([value, label]) => ({ value, label }))
export function TaskDialog({
  projectId,
  task,
  initialDate = '',
  close,
}: {
  projectId: string
  task?: Task
  initialDate?: string
  close: () => void
}) {
  const formId = useId()
  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? 'todo')
  const [dueDate, setDueDate] = useState(task?.dueDate ?? initialDate)
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try {
      await window.tera.call('saveTask', {
        id: task?.id,
        projectId,
        title,
        description,
        status,
        dueDate,
      })
      close()
    } catch (error) {
      reportError(error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="mx-auto my-6 w-full max-w-2xl">
      <CardHeader>
        <CardTitle>{task ? 'Editar tarefa' : 'Nova tarefa'}</CardTitle>
        <CardDescription>
          Defina o objetivo. Escolha o agente quando estiver pronto para executar.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${formId}-task-title`}>Título</FieldLabel>
              <Input
                id={`${formId}-task-title`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="O que vamos construir?"
                maxLength={200}
                required
                autoFocus
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${formId}-task-description`}>Descrição</FieldLabel>
              <Textarea
                id={`${formId}-task-description`}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contexto, resultado esperado e critérios de aceite…"
                rows={5}
              />
            </Field>
            <Field>
              <FieldLabel>Estado</FieldLabel>
              <Choice
                label="Estado da tarefa"
                value={status}
                onChange={(v) => setStatus(v as TaskStatus)}
                options={statuses}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${formId}-task-date`}>Prazo opcional</FieldLabel>
              <Input
                id={`${formId}-task-date`}
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </Field>
          </FieldGroup>
          <CardFooter className="mt-6">
            <Button variant="outline" type="button" onClick={close}>
              Cancelar
            </Button>
            <Button disabled={busy || !title.trim()} type="submit">
              {busy ? 'Salvando…' : 'Salvar tarefa'}
            </Button>
          </CardFooter>
        </form>
      </CardContent>
    </Card>
  )
}
export function Tasks({
  projectId,
  tasks,
  calendar = false,
  onRun,
}: {
  projectId: string
  tasks: Task[]
  calendar?: boolean
  onRun: (task: Task) => void
}) {
  const openTab = useOpenTab()
  const [deleting, setDeleting] = useState<Task | null>(null)
  const [selectedDate, setSelectedDate] = useState<Date>(new Date())
  const [taskView, setTaskView] = useState<'kanban' | 'calendar'>(calendar ? 'calendar' : 'kanban')
  const showCalendar = taskView === 'calendar'
  const dateString = format(selectedDate, 'yyyy-MM-dd')
  function setEditing(task: Task | 'new') {
    openTab({
      view: 'task',
      projectId,
      taskId: task === 'new' ? undefined : task.id,
      dueDate: showCalendar ? dateString : '',
    })
  }
  async function move(task: Task, status: TaskStatus) {
    try {
      await window.tera.call('saveTask', { ...task, status })
    } catch (error) {
      reportError(error)
    }
  }
  const taskCard = (task: Task) => (
    <Card
      key={task.id}
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/terabyte-task', task.id)}
      className="gap-3 py-4"
    >
      <CardHeader className="px-4">
        <CardTitle className="text-sm leading-relaxed">
          <Button
            variant="link"
            className="h-auto justify-start whitespace-normal p-0 text-left"
            onClick={() => setEditing(task)}
          >
            {task.title}
          </Button>
        </CardTitle>
        {task.description && (
          <CardDescription className="line-clamp-2">{task.description}</CardDescription>
        )}
      </CardHeader>
      <CardContent className="px-4">
        <Choice
          label={`Estado de ${task.title}`}
          value={task.status}
          onChange={(v) => void move(task, v as TaskStatus)}
          options={statuses}
        />
      </CardContent>
      <CardFooter className="justify-between gap-2 px-4">
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <CalendarDays className="size-3" />
          {task.dueDate
            ? format(new Date(task.dueDate + 'T12:00:00'), 'dd MMM', { locale: ptBR })
            : 'Sem prazo'}
        </span>
        <div className="flex gap-1">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Excluir ${task.title}`}
            onClick={() => setDeleting(task)}
          >
            <Trash2 />
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onRun(task)}>
            <Play data-icon="inline-start" />
            Executar
          </Button>
        </div>
      </CardFooter>
    </Card>
  )
  return (
    <div className="flex h-full flex-col gap-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tarefas</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {showCalendar
              ? 'Organize os próximos passos do seu projeto.'
              : 'Do primeiro plano à próxima entrega.'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Tabs
            value={taskView}
            onValueChange={(value) => setTaskView(value as 'kanban' | 'calendar')}
          >
            <TabsList>
              <TabsTrigger value="kanban">Quadro</TabsTrigger>
              <TabsTrigger value="calendar">Calendário</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button onClick={() => setEditing('new')}>
            <Plus data-icon="inline-start" />
            Nova tarefa
          </Button>
        </div>
      </div>
      {showCalendar ? (
        <div className="grid grid-cols-[auto_1fr] items-start gap-6">
          <Card>
            <CardContent>
              <Calendar
                mode="single"
                required
                selected={selectedDate}
                onSelect={setSelectedDate}
                locale={ptBR}
                labels={{ labelNext: () => 'Próximo mês', labelPrevious: () => 'Mês anterior' }}
                modifiers={{
                  scheduled: tasks
                    .filter((t) => t.dueDate)
                    .map((t) => new Date(t.dueDate + 'T12:00:00')),
                }}
                modifiersClassNames={{
                  scheduled: 'underline decoration-primary underline-offset-4',
                }}
              />
            </CardContent>
          </Card>
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-medium">
              {format(selectedDate, "dd 'de' MMMM", { locale: ptBR })}
            </h2>
            {tasks.filter((t) => t.dueDate === dateString).map(taskCard)}
            {!tasks.some((t) => t.dueDate === dateString) && (
              <Blank title="Dia livre" description="Nenhuma tarefa com prazo nesta data.">
                <Button variant="outline" onClick={() => setEditing('new')}>
                  Adicionar tarefa
                </Button>
              </Blank>
            )}
            <p className="text-xs text-muted-foreground">
              Edite uma tarefa para alterar o prazo. Datas sublinhadas têm entregas.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-4 gap-4">
          {statuses.map(({ value, label }) => (
            <section
              key={value}
              aria-label={label}
              className="flex min-w-0 flex-col gap-3 rounded-lg bg-muted/30 p-3"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const task = tasks.find(
                  (t) => t.id === e.dataTransfer.getData('text/terabyte-task'),
                )
                if (task) void move(task, value as TaskStatus)
              }}
            >
              <div className="flex items-center justify-between px-1 pb-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-medium">{label}</h2>
                  <Badge variant="outline">{tasks.filter((t) => t.status === value).length}</Badge>
                </div>
                <MoreHorizontal className="size-4 text-muted-foreground" />
              </div>
              <div className="flex flex-col gap-3 overflow-auto">
                {tasks.filter((t) => t.status === value).map(taskCard)}
                {!tasks.some((t) => t.status === value) && (
                  <p className="py-10 text-center text-xs text-muted-foreground">Nenhuma tarefa</p>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir tarefa?</AlertDialogTitle>
            <AlertDialogDescription>
              O histórico das execuções será preservado. A tarefa “{deleting?.title}” será removida.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting)
                  void window.tera.call('deleteTask', { id: deleting.id }).catch(reportError)
                setDeleting(null)
              }}
            >
              Excluir tarefa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
