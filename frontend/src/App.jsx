import { useEffect, useMemo, useRef, useState } from 'react'
import AuthScreen from './AuthScreen.jsx'
import './App.css'

const createInitialAssistantMessages = () => [
  { role: 'assistant', content: 'Привет! Я помогу с задачами и расписанием. Могу предложить изменения — они сохранятся только после твоего подтверждения.', proposals: [] },
]

const onboardingSlides = [
  {
    eyebrow: 'Добро пожаловать',
    title: 'Знакомство с Smart Time',
    text: 'Smart Time помогает поставить цели, собрать задачи и распределить учебную неделю так, чтобы учёба, сон и отдых не мешали друг другу.',
  },
  {
    eyebrow: 'Навигация',
    title: 'Главная, расписание и календарь',
    text: 'На главной видно расписание на сегодня и доступен AI-агент. Во вкладке «Расписание» можно управлять задачами и недельным планом. «Календарь» показывает события по месяцам.',
  },
  {
    eyebrow: 'AI-помощник',
    title: 'Задавайте агенту любые вопросы',
    text: 'Агент на главной понимает ваши задачи, события и настройки. Попросите составить, облегчить или оптимизировать расписание — изменения появятся только после вашего подтверждения.',
  },
]

function OnboardingModal({ onComplete }) {
  const [step, setStep] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const finishOnboarding = async (startSchedule) => {
    setSaving(true)
    setError('')
    try {
      const onboardingResponse = await fetch('/api/onboarding', {
        method: 'PUT',
        credentials: 'include',
      })
      const data = await onboardingResponse.json()
      if (!onboardingResponse.ok) throw new Error(data.detail || 'Не удалось завершить знакомство')
      onComplete(startSchedule)
    } catch (finishError) {
      setError(finishError.message || 'Не удалось составить расписание')
    } finally {
      setSaving(false)
    }
  }

  const isSetupStep = step === onboardingSlides.length

  return (
    <div className="onboarding-backdrop" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <section className="onboarding-modal">
        <div className="onboarding-progress" aria-label={`Шаг ${step + 1} из ${onboardingSlides.length + 1}`}>
          {Array.from({ length: onboardingSlides.length + 1 }, (_, index) => (
            <button
              type="button"
              key={index}
              className={index === step ? 'active' : index < step ? 'done' : ''}
              aria-label={`Перейти к шагу ${index + 1}`}
              onClick={() => index < step && setStep(index)}
            />
          ))}
        </div>

        {!isSetupStep ? (
          <div className="onboarding-slide">
            <span className="onboarding-eyebrow">{onboardingSlides[step].eyebrow}</span>
            <h2 id="onboarding-title">{onboardingSlides[step].title}</h2>
            <p>{onboardingSlides[step].text}</p>
            <div className={`onboarding-preview preview-${step}`}>
              {step === 0 && (
                <>
                  <span className="preview-brand">S</span>
                  <strong>Ваш личный планировщик</strong>
                  <small>Учёба · задачи · сон · события</small>
                </>
              )}
              {step === 1 && (
                <>
                  <span>Главная</span><span>Расписание</span><span>Календарь</span><span>Аналитика</span>
                </>
              )}
              {step === 2 && (
                <>
                  <span className="preview-bubble user">Составь расписание на неделю</span>
                  <span className="preview-bubble agent">Конечно! Предлагаю удобный план.</span>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="onboarding-slide onboarding-setup">
            <span className="onboarding-eyebrow">Ваш режим — ваши правила</span>
            <h2 id="onboarding-title">Составьте расписание на неделю</h2>
            <p>Добавьте школу, кружки, сон и подъём для нужных дней недели. Можно настроить это сейчас или вернуться позже.</p>
            {error && <p className="schedule-error" role="alert">{error}</p>}
          </div>
        )}

        <div className="onboarding-actions">
          {step > 0 && (
            <button type="button" className="ghost-btn" onClick={() => setStep((current) => current - 1)}>
              Назад
            </button>
          )}
          {isSetupStep ? (
            <>
              <button type="button" className="ghost-btn" disabled={saving} onClick={() => finishOnboarding(false)}>
                {saving ? 'Сохраняем…' : 'Позже'}
              </button>
              <button type="button" className="primary-btn" disabled={saving} onClick={() => finishOnboarding(true)}>
                {saving ? 'Сохраняем…' : 'Составить расписание на неделю'}
              </button>
            </>
          ) : (
            <button type="button" className="primary-btn" onClick={() => setStep((current) => current + 1)}>
              Далее
            </button>
          )}
        </div>
      </section>
    </div>
  )
}

const weekDays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const weekdayForDate = (date) => weekDays[(date.getDay() + 6) % 7]
const dateKey = (date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
const dateFromKey = (value) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}
const formatDateKey = (value) => dateFromKey(value).toLocaleDateString('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const createTaskDraft = () => ({
  title: '',
  duration: '30',
  deadline_date: dateKey(new Date()),
  start_time: '',
})
const createEventDraft = () => ({
  title: '',
  category: 'lesson',
  weekdays: [weekdayForDate(new Date())],
  start: '08:00',
  end: '09:00',
  excluded_dates: [],
})
const moveDate = (date, days) => {
  const result = new Date(date)
  result.setDate(result.getDate() + days)
  return result
}
const timeInMinutes = (time) => {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}
const durationInMinutes = (duration) => {
  const matches = [...duration.toLocaleLowerCase().matchAll(
    /(\d+(?:[.,]\d+)?)\s*(час(?:а|ов)?|ч|мин(?:ут(?:а|ы)?)?)(?=\s|$)/gu
  )]
  if (matches.length) {
    const total = matches.reduce((minutes, [, amount, unit]) => (
      minutes + Number(amount.replace(',', '.')) * (unit.startsWith('ч') ? 60 : 1)
    ), 0)
    return Number.isInteger(total) ? total : null
  }
  const bareMinutes = duration.match(/^\s*(\d+)\s*$/)
  return bareMinutes ? Number(bareMinutes[1]) : null
}
const dateTimeLocalValue = (date) => (
  `${dateKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
)
const shiftDateTime = (dateStr, timeStr, deltaMinutes) => {
  const [year, month, day] = dateStr.split('-').map(Number)
  const [hours, minutes] = timeStr.split(':').map(Number)
  const shifted = new Date(year, month - 1, day, hours, minutes + deltaMinutes)
  return {
    date: dateKey(shifted),
    start_time: `${String(shifted.getHours()).padStart(2, '0')}:${String(shifted.getMinutes()).padStart(2, '0')}`,
    timestamp: shifted.getTime(),
  }
}
const nextHalfHourSlot = (baseDate = new Date()) => {
  const next = new Date(baseDate)
  next.setSeconds(0, 0)
  const minutes = next.getMinutes()
  next.setMinutes(minutes < 30 ? 30 : 60)
  return {
    date: dateKey(next),
    start_time: `${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}`,
  }
}
const isEventExcludedOnDate = (event, key) => (
  Array.isArray(event.excluded_dates) && event.excluded_dates.includes(key)
)
const getExcludedEventsForDate = (date, events) => {
  const key = dateKey(date)
  return events
    .filter((event) => (
      event.weekdays.includes(weekdayForDate(date))
      && (!event.end_date || key <= event.end_date)
      && isEventExcludedOnDate(event, key)
    ))
    .sort((left, right) => left.start.localeCompare(right.start))
}
const getBlocksForDate = (date, events, plannedBlocks, tasks = []) => {
  const key = dateKey(date)
  return [
    ...events
      .filter((event) => (
        event.weekdays.includes(weekdayForDate(date))
        && (!event.end_date || key <= event.end_date)
        && !isEventExcludedOnDate(event, key)
      ))
      .map((event) => ({ ...event, isPlanned: false })),
    ...plannedBlocks
      .filter((block) => block.date === key)
      .map((block) => ({ ...block, category: 'planned', isPlanned: true })),
    ...tasks
      .filter((task) => task.deadline_date === key)
      .map((task) => ({
        ...task,
        start: task.start_time || '',
        end: '',
        category: 'task',
        isPlanned: false,
        isTask: true,
      })),
  ].sort((left, right) => left.start.localeCompare(right.start))
}

const eventCategories = {
  sleep: 'Сон',
  wake: 'Подъём',
  school: 'Школа',
  lesson: 'Урок',
  training: 'Тренировка',
  meeting: 'Встреча',
  work: 'Занятость',
  travel: 'Дорога',
  task: 'Задача',
  other: 'Другое',
}

const categoryStyles = {
  sleep: 'blue',
  wake: 'orange',
  school: 'school',
  lesson: 'study',
  training: 'green',
  meeting: 'orange',
  work: 'orange',
  travel: 'blue',
  other: 'blue',
  planned: 'purple',
  task: 'purple',
}

const createDefaultSettings = () => ({
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  preferred_study_time: 'any',
  schedule_flexibility: 'medium',
  preferred_workload: 'medium',
  planning_notes: '',
  theme: 'dark',
  reminder_minutes_before: 15,
  reminder_minutes_before_list: [15],
  quiet_hours_start: '22:00',
  quiet_hours_end: '08:00',
})

const decodeBase64Url = (value) => {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0))
}

const quickMentions = [
  'Что мне делать сейчас?',
  'Составь расписание на неделю',
  'Сделай день легче',
  'Оптимизируй нагрузку',
]

const pageLabels = {
  home: 'Главная',
  schedule: 'Расписание',
  calendar: 'Календарь',
  analytics: 'Аналитика',
  settings: 'Настройки планирования',
}

const pageIcons = {
  home: '⌂',
  schedule: '▦',
  calendar: '▣',
  analytics: '◷',
  settings: '⚙',
}

const mobilePageLabels = {
  home: 'Главная',
  schedule: 'Расписание',
  calendar: 'Календарь',
  analytics: 'Аналитика',
  settings: 'Настройки',
}

const describeProposal = (proposal, tasks, plannedBlocks, events) => {
  const { action, arguments: args } = proposal
  if (action === 'add_task') {
    const deadline = args.deadline_date ? formatDateKey(args.deadline_date) : args.deadline
    const startTime = args.start_time ? `, начало в ${args.start_time}` : ''
    return `Добавить задачу «${args.title}»: ${args.duration}, дедлайн ${deadline}${startTime}.`
  }
  if (action === 'reschedule_task') {
    const task = tasks.find((item) => item.id === args.task_id)
    const currentDate = task?.deadline_date ? formatDateKey(task.deadline_date) : 'без даты'
    const currentTime = task?.start_time ? ` в ${task.start_time}` : ''
    return `Перенести задачу «${task?.title ?? `#${args.task_id}`}» с ${currentDate}${currentTime} на ${formatDateKey(args.deadline_date)} в ${args.start_time}.`
  }
  if (action === 'mark_task_done') {
    const task = tasks.find((item) => item.id === args.task_id)
    return `Отметить выполненной задачу «${task?.title ?? `#${args.task_id}`}».`
  }
  if (action === 'delete_task') {
    const task = tasks.find((item) => item.id === args.task_id)
    return `Удалить задачу «${task?.title ?? `#${args.task_id}`}» из списка.`
  }
  if (action === 'delete_planned_block') {
    const block = plannedBlocks.find((item) => item.id === args.block_id)
    const description = block
      ? `«${block.title}» (${formatDateKey(block.date)}, ${block.start}–${block.end})`
      : `блок #${args.block_id}`
    return `Удалить блок расписания ${description}.`
  }
  if (action === 'add_recurring_event') {
    const endDate = args.end_date ? ` до ${formatDateKey(args.end_date)}` : ''
    return `Добавить событие «${args.title}» (${args.weekdays.join(', ')}, ${args.start}–${args.end}${endDate}).`
  }
  if (action === 'edit_recurring_event') {
    const event = events.find((item) => item.id === args.event_id)
    const current = event ? ` «${event.title}»` : ` #${args.event_id}`
    const endDate = args.end_date ? ` до ${formatDateKey(args.end_date)}` : ''
    return `Изменить событие${current} на «${args.title}» (${args.weekdays.join(', ')}, ${args.start}–${args.end}${endDate}).`
  }
  if (action === 'exclude_recurring_event_dates') {
    const event = events.find((item) => item.id === args.event_id)
    const eventLabel = `«${event?.title ?? `#${args.event_id}`}»`
    if (args.start_date && args.end_date && args.start_date !== args.end_date) {
      return `Убрать повторяющееся событие ${eventLabel} с ${formatDateKey(args.start_date)} по ${formatDateKey(args.end_date)} (на остальных датах событие сохранится).`
    }
    if (args.start_date) {
      return `Убрать повторяющееся событие ${eventLabel} на ${formatDateKey(args.start_date)} (на остальных датах событие сохранится).`
    }
    const dates = Array.isArray(args.dates) ? args.dates : []
    if (dates.length === 1) {
      return `Убрать повторяющееся событие ${eventLabel} на ${formatDateKey(dates[0])} (на остальных датах событие сохранится).`
    }
    const preview = dates.slice(0, 6).map((item) => formatDateKey(item)).join(', ')
    const remaining = dates.length > 6 ? ` и ещё ${dates.length - 6}` : ''
    return `Убрать повторяющееся событие ${eventLabel} на даты: ${preview}${remaining} (на остальных датах событие сохранится).`
  }
  if (action === 'delete_recurring_event') {
    const event = events.find((item) => item.id === args.event_id)
    return `Удалить повторяющееся событие «${event?.title ?? `#${args.event_id}`}».`
  }
  if (action === 'edit_settings') {
    return `Обновить настройки: часовой пояс ${args.timezone}, время занятий ${args.preferred_study_time}, гибкость ${args.schedule_flexibility}, нагрузка ${args.preferred_workload}${args.planning_notes ? `, пожелания: «${args.planning_notes}»` : ''}.`
  }
  if (args.blocks.length === 0) return 'Очистить недельный план: удалить все его блоки.'
  const preview = args.blocks.slice(0, 14).map((block) => `${formatDateKey(block.date)} ${block.start}–${block.end}: ${block.title}`).join('\n')
  const remaining = args.blocks.length > 14 ? `\n…и ещё ${args.blocks.length - 14} блоков` : ''
  return `Заменить текущий недельный план на ${args.blocks.length} блоков:\n${preview}${remaining}`
}

function App() {
  const [todayDate, setTodayDate] = useState(() => new Date())
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState('')
  const [scheduleOwner, setScheduleOwner] = useState(null)
  const [scheduleStatus, setScheduleStatus] = useState('loading')
  const [scheduleError, setScheduleError] = useState('')
  const [scheduleErrorOwner, setScheduleErrorOwner] = useState(null)
  const [calendarDate, setCalendarDate] = useState(() => new Date())
  const [calendarDayOpen, setCalendarDayOpen] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const today = new Date()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })
  const [tasks, setTasks] = useState([])
  const [page, setPage] = useState('home')
  const [settings, setSettings] = useState(createDefaultSettings)
  const [settingsOwner, setSettingsOwner] = useState(null)
  const [settingsStatus, setSettingsStatus] = useState('loading')
  const [settingsError, setSettingsError] = useState('')
  const [pushStatus, setPushStatus] = useState({
    loading: true,
    configured: false,
    subscribed: false,
    permissionGranted: false,
    error: '',
  })
  const [inAppReminders, setInAppReminders] = useState([])
  const [inAppReminderError, setInAppReminderError] = useState('')
  const seenReminderKeysRef = useRef(new Set())
  const [rescheduleTaskId, setRescheduleTaskId] = useState(() => {
    const taskId = Number(new URLSearchParams(window.location.search).get('rescheduleTask'))
    return Number.isSafeInteger(taskId) && taskId > 0 ? taskId : null
  })
  const [rescheduleSlots, setRescheduleSlots] = useState([])
  const [rescheduleStatus, setRescheduleStatus] = useState(rescheduleTaskId ? 'loading' : 'idle')
  const [rescheduleError, setRescheduleError] = useState('')
  const [rescheduleCustomDate, setRescheduleCustomDate] = useState('')
  const [rescheduleCustomTime, setRescheduleCustomTime] = useState('')
  const [deleteCompletedPromptTaskId, setDeleteCompletedPromptTaskId] = useState(null)
  const [taskTimePending, setTaskTimePending] = useState(null)
  const [taskTimeError, setTaskTimeError] = useState('')
  const [manualFinishTaskId, setManualFinishTaskId] = useState(null)
  const [manualFinishMode, setManualFinishMode] = useState('duration')
  const [manualFinishDuration, setManualFinishDuration] = useState('30')
  const [manualFinishStart, setManualFinishStart] = useState('')
  const [manualFinishEnd, setManualFinishEnd] = useState('')
  const [events, setEvents] = useState([])
  const [eventsOwner, setEventsOwner] = useState(null)
  const [eventsStatus, setEventsStatus] = useState('loading')
  const [eventsError, setEventsError] = useState('')
  const [scheduleCompleted, setScheduleCompleted] = useState(false)
  const [scheduleCompletionOwner, setScheduleCompletionOwner] = useState(null)
  const [scheduleCompletionError, setScheduleCompletionError] = useState('')
  const [scheduleCompletionSaving, setScheduleCompletionSaving] = useState(false)
  const [scheduleCompletionConfirmOpen, setScheduleCompletionConfirmOpen] = useState(false)
  const [plannedBlocks, setPlannedBlocks] = useState([])
  const [plannedBlocksOwner, setPlannedBlocksOwner] = useState(null)
  const [plannedBlocksError, setPlannedBlocksError] = useState('')
  const [sleepLogs, setSleepLogs] = useState([])
  const [sleepLogsOwner, setSleepLogsOwner] = useState(null)
  const [sleepLogsStatus, setSleepLogsStatus] = useState('loading')
  const [sleepLogsError, setSleepLogsError] = useState('')
  const [sleepLogDraft, setSleepLogDraft] = useState(() => ({ date: dateKey(new Date()), hours: '' }))
  const [analyticsError, setAnalyticsError] = useState('')
  const [assistantMessages, setAssistantMessages] = useState(createInitialAssistantMessages)
  const chatBoxRef = useRef(null)
  const scheduleSaveQueueRef = useRef(Promise.resolve())
  const voiceRecorderRef = useRef(null)
  const voiceRequestIdRef = useRef(0)
  const [assistantInput, setAssistantInput] = useState('')
  const [assistantLoading, setAssistantLoading] = useState(false)
  const [assistantError, setAssistantError] = useState('')
  const [voiceInputActive, setVoiceInputActive] = useState(false)
  const [voiceInputProcessing, setVoiceInputProcessing] = useState(false)
  const [voiceInputError, setVoiceInputError] = useState('')
  const [onboardingOpen, setOnboardingOpen] = useState(false)
  const [eventDraft, setEventDraft] = useState(createEventDraft)
  const [scheduleEditorOpen, setScheduleEditorOpen] = useState(false)
  const scheduleEditorRef = useRef(null)
  const [scheduleDraft, setScheduleDraft] = useState(createTaskDraft)
  const weekDates = useMemo(
    () => weekDays.map((_, index) => moveDate(todayDate, index)),
    [todayDate]
  )
  const todayBlocks = getBlocksForDate(todayDate, events, plannedBlocks, tasks)
  const selectedDayBlocks = getBlocksForDate(calendarDate, events, plannedBlocks, tasks)
  const selectedDayExcludedEvents = getExcludedEventsForDate(calendarDate, events)
  const monthDays = useMemo(() => {
    const firstDay = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1)
    const offset = (firstDay.getDay() + 6) % 7
    const daysInMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate()
    const cellCount = Math.ceil((offset + daysInMonth) / 7) * 7
    const start = moveDate(firstDay, -offset)
    return Array.from({ length: cellCount }, (_, index) => moveDate(start, index))
  }, [calendarMonth])
  const todayKey = dateKey(todayDate)
  const weeklyCommitment = useMemo(
    () => weekDates.reduce((totals, date) => {
      const intervals = getBlocksForDate(date, events, plannedBlocks, tasks)
        .filter((block) => block.start && (block.end || block.isTask))
        .map((block) => {
          const start = timeInMinutes(block.start)
          const duration = block.isTask ? durationInMinutes(block.duration) : null
          if (block.isTask && duration === null) return null
          let end = block.isTask ? start + duration : timeInMinutes(block.end)
          if (block.category === 'sleep' && end < start) end += 24 * 60
          return { start, end, isSleep: block.category === 'sleep' }
        })
        .filter(Boolean)
        .sort((left, right) => left.start - right.start)
      const sumIntervals = (selectedIntervals) => {
        let total = 0
        let intervalStart = null
        let intervalEnd = null
        selectedIntervals.forEach(({ start, end }) => {
          if (intervalStart === null) {
            intervalStart = start
            intervalEnd = end
          } else if (start <= intervalEnd) {
            intervalEnd = Math.max(intervalEnd, end)
          } else {
            total += intervalEnd - intervalStart
            intervalStart = start
            intervalEnd = end
          }
        })
        if (intervalStart !== null) total += intervalEnd - intervalStart
        return total
      }
      return {
        total: totals.total + sumIntervals(intervals),
        withoutSleep: totals.withoutSleep + sumIntervals(
          intervals.filter((interval) => !interval.isSleep)
        ),
      }
    }, { total: 0, withoutSleep: 0 }),
    [weekDates, events, plannedBlocks, tasks]
  )
  const weeklyCommitmentMinutes = weeklyCommitment.total
  const taskStats = useMemo(() => ({
    total: tasks.length,
    completed: tasks.filter((task) => task.done).length,
    remaining: tasks.filter((task) => !task.done).length,
  }), [tasks])
  const recentSleepLogs = useMemo(() => {
    const start = dateKey(moveDate(todayDate, -6))
    return sleepLogs.filter((log) => log.date >= start && log.date <= todayKey)
  }, [sleepLogs, todayDate, todayKey])
  const averageSleepHours = recentSleepLogs.length
    ? recentSleepLogs.reduce((total, log) => total + log.hours, 0) / recentSleepLogs.length
    : null
  const sleepGoalHours = averageSleepHours ?? 8
  const weeklyFreeHours = Math.max(
    0,
    168 - sleepGoalHours * 7 - weeklyCommitment.withoutSleep / 60
  )
  const monthLabel = calendarMonth.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
  const activeTaskDraft = scheduleDraft
  const setActiveTaskDraft = setScheduleDraft
  const assistantInputDisabled = !user
    || assistantLoading
    || scheduleOwner !== user.username
    || settingsOwner !== user.username
    || eventsOwner !== user.username
    || plannedBlocksOwner !== user.username

  function stopVoiceInput(shouldTranscribe = true, updateState = true) {
    const recording = voiceRecorderRef.current
    if (!shouldTranscribe) {
      voiceRequestIdRef.current += 1
      if (updateState) setVoiceInputProcessing(false)
    }
    if (!recording) return

    if (!shouldTranscribe) {
      recording.shouldTranscribe = false
    } else if (recording.recorder.state !== 'inactive') {
      setVoiceInputProcessing(true)
    }
    if (recording.recorder.state !== 'inactive') recording.recorder.stop()
  }

  const changePage = (nextPage) => {
    stopVoiceInput(false)
    setPage(nextPage)
  }

  useEffect(() => {
    if (chatBoxRef.current) {
      chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight
    }
  }, [assistantMessages, assistantLoading])

  useEffect(() => () => {
    stopVoiceInput(false, false)
  }, [])

  useEffect(() => {
    if (!calendarDayOpen) return

    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setCalendarDayOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [calendarDayOpen])

  useEffect(() => {
    const updateCurrentDate = () => {
      const nextDate = new Date()
      setTodayDate((currentDate) =>
        dateKey(currentDate) === dateKey(nextDate) ? currentDate : nextDate
      )
    }

    const timer = window.setInterval(updateCurrentDate, 60 * 1000)
    window.addEventListener('focus', updateCurrentDate)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', updateCurrentDate)
    }
  }, [])

  useEffect(() => {
    let active = true

    fetch('/api/me', { credentials: 'include' })
      .then(async (response) => {
        if (response.status === 401) return null
        if (!response.ok) throw new Error('Не удалось проверить сессию')
        return response.json()
      })
      .then((data) => {
        if (!active) return
        setUser(data?.user ?? null)
        setOnboardingOpen(Boolean(data?.user && data.user.onboarding_completed === false))
      })
      .catch(() => {
        if (active) setAuthError('Сервер авторизации недоступен. Запустите backend и обновите страницу.')
      })
      .finally(() => {
        if (active) setAuthLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!user) return

    let active = true

    fetch('/api/schedule', { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.detail || 'Не удалось загрузить расписание')
        return data
      })
      .then((data) => {
        if (!active) return
        setTasks(data.tasks)
        setScheduleOwner(user.username)
        setScheduleStatus('saved')
        setScheduleError('')
        setScheduleErrorOwner(null)
      })
      .catch((error) => {
        if (!active) return
        setScheduleError(error.message || 'Не удалось загрузить расписание')
        setScheduleErrorOwner(user.username)
        setScheduleStatus('error')
      })

    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    if (!user) return

    let active = true
    fetch('/api/push/status', { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.detail || 'Не удалось проверить push-уведомления')
        return data
      })
      .then(async (data) => {
        const registration = await navigator.serviceWorker?.getRegistration('/service-worker.js')
        const subscription = await registration?.pushManager.getSubscription()
        const permissionGranted = 'Notification' in window && Notification.permission === 'granted'
        if (active) {
          setPushStatus({
            loading: false,
            configured: data.configured,
            subscribed: data.subscribed && Boolean(subscription),
            permissionGranted,
            error: '',
          })
        }
      })
      .catch((error) => {
        if (active) {
          setPushStatus({
            loading: false,
            configured: false,
            subscribed: false,
            permissionGranted: false,
            error: error.message || 'Не удалось проверить push-уведомления',
          })
        }
      })

    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    if (!user || !rescheduleTaskId) return

    let active = true
    fetch(`/api/tasks/${rescheduleTaskId}/reschedule-slots`, { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.detail || 'Не удалось найти свободные слоты')
        return data
      })
      .then((data) => {
        if (!active) return
        setRescheduleSlots(data.slots)
        setRescheduleStatus('ready')
        if (data.slots.length > 0) {
          setRescheduleCustomDate((current) => current || data.slots[0].date)
          setRescheduleCustomTime((current) => current || data.slots[0].start_time)
        } else if (data.task) {
          const fallback = nextHalfHourSlot()
          const targetDate = data.task.deadline_date && data.task.deadline_date >= dateKey(new Date())
            ? data.task.deadline_date
            : fallback.date
          setRescheduleCustomDate((current) => current || targetDate)
          setRescheduleCustomTime((current) => current || fallback.start_time)
        }
      })
      .catch((error) => {
        if (!active) return
        setRescheduleSlots([])
        setRescheduleError(error.message || 'Не удалось найти свободные слоты')
        setRescheduleStatus('error')
      })

    return () => {
      active = false
    }
  }, [user, rescheduleTaskId])

  useEffect(() => {
    if (
      !user
      || pushStatus.loading
      || (pushStatus.subscribed && pushStatus.permissionGranted)
      || scheduleOwner !== user.username
      || settingsOwner !== user.username
    ) return

    let active = true
    const checkDueReminders = async () => {
      try {
        const timezone = encodeURIComponent(settings.timezone)
        const response = await fetch(`/api/reminders/due?timezone=${timezone}`, { credentials: 'include' })
        const data = await response.json()
        if (!response.ok) throw new Error(data.detail || 'Не удалось проверить напоминания')
        if (!active) return

        const newReminders = data.reminders.filter((reminder) => {
          const key = `${user.username}:${reminder.key}`
          if (seenReminderKeysRef.current.has(key)) return false
          seenReminderKeysRef.current.add(key)
          return true
        })
        if (newReminders.length) {
          setInAppReminders((current) => [...current, ...newReminders])
        }
        setInAppReminderError('')
      } catch (error) {
        if (active) setInAppReminderError(error.message || 'Не удалось проверить напоминания')
      }
    }

    void checkDueReminders()
    const timer = window.setInterval(() => void checkDueReminders(), 60000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [
    user,
    pushStatus.loading,
    pushStatus.subscribed,
    pushStatus.permissionGranted,
    scheduleOwner,
    settingsOwner,
    settings.timezone,
  ])

  useEffect(() => {
    if (!user) return

    let active = true
    fetch('/api/settings', { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.detail || 'Не удалось загрузить настройки')
        return data
      })
      .then((data) => {
        if (!active) return
        setSettings({
          ...data.settings,
          timezone: data.initialized ? data.settings.timezone : createDefaultSettings().timezone,
          reminder_minutes_before_list: data.settings.reminder_minutes_before_list
            || [data.settings.reminder_minutes_before || 15],
        })
        setSettingsOwner(user.username)
        setSettingsStatus('saved')
        setSettingsError('')
      })
      .catch((error) => {
        if (!active) return
        setSettingsError(error.message || 'Не удалось загрузить настройки')
        setSettingsStatus('error')
      })

    fetch('/api/recurring-events', { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.detail || 'Не удалось загрузить события')
        return data
      })
      .then((data) => {
        if (!active) return
        setEvents(data.events)
        setEventsOwner(user.username)
        setEventsStatus('saved')
        setEventsError('')
      })
      .catch((error) => {
        if (!active) return
        setEventsError(error.message || 'Не удалось загрузить события')
        setEventsStatus('error')
      })

    fetch('/api/schedule-completion', { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.detail || 'Не удалось загрузить статус расписания')
        return data
      })
      .then((data) => {
        if (!active) return
        setScheduleCompleted(data.completed)
        setScheduleCompletionOwner(user.username)
        setScheduleCompletionError('')
      })
      .catch((error) => {
        if (!active) return
        setScheduleCompletionError(error.message || 'Не удалось загрузить статус расписания')
      })

    fetch('/api/planned-blocks', { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.detail || 'Не удалось загрузить план')
        return data
      })
      .then((data) => {
        if (!active) return
        setPlannedBlocks(data.blocks)
        setPlannedBlocksOwner(user.username)
        setPlannedBlocksError('')
      })
      .catch((error) => {
        if (active) setPlannedBlocksError(error.message || 'Не удалось загрузить сохранённый план')
      })

    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    if (!user) return

    let active = true
    const endDate = new Date()
    const startDate = moveDate(endDate, -364)
    fetch(`/api/sleep-logs?start_date=${dateKey(startDate)}&end_date=${dateKey(endDate)}`, { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.detail || 'Не удалось загрузить записи сна')
        return data
      })
      .then((data) => {
        if (!active) return
        setSleepLogs(data.logs)
        setSleepLogsOwner(user.username)
        setSleepLogsStatus('saved')
        setSleepLogsError('')
      })
      .catch((error) => {
        if (!active) return
        setSleepLogsError(error.message || 'Не удалось загрузить записи сна')
        setSleepLogsStatus('error')
      })

    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    if (!user || scheduleOwner !== user.username) return

    let active = true
    const timer = window.setTimeout(() => {
      scheduleSaveQueueRef.current = scheduleSaveQueueRef.current.then(async () => {
        if (!active) return
        setScheduleStatus('saving')
        setScheduleError('')
        try {
          const response = await fetch('/api/schedule', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ tasks }),
          })
          const data = await response.json()
          if (!response.ok) throw new Error(data.detail || 'Не удалось сохранить расписание')
          if (active) {
            setScheduleError('')
            setScheduleErrorOwner(null)
            setScheduleStatus('saved')
          }
        } catch (error) {
          if (!active) return
          setScheduleError(error.message || 'Не удалось сохранить расписание')
          setScheduleErrorOwner(user.username)
          setScheduleStatus('error')
        }
      })
    }, 400)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [scheduleOwner, tasks, user])

  const currentScheduleStatus = scheduleOwner === user?.username
    ? scheduleStatus
    : scheduleErrorOwner === user?.username ? 'error' : 'loading'
  const scheduleDataError = settingsStatus === 'error'
    ? settingsError
    : scheduleErrorOwner === user?.username
      ? scheduleError
      : eventsStatus === 'error'
        ? eventsError
        : plannedBlocksError
  const scheduleDataReady = Boolean(user)
    && settingsOwner === user?.username
    && settingsStatus === 'saved'
    && scheduleOwner === user?.username
    && eventsOwner === user?.username
    && plannedBlocksOwner === user?.username

  useEffect(() => {
    if (!scheduleDataReady) return

    let active = true
    const timer = window.setTimeout(() => {
      const saveAnalytics = async () => {
        try {
          const response = await fetch('/api/analytics', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              date: todayKey,
              total_tasks: taskStats.total,
              completed_tasks: taskStats.completed,
              remaining_tasks: taskStats.remaining,
              occupied_minutes: weeklyCommitmentMinutes,
              free_hours: weeklyFreeHours,
              average_sleep_hours: averageSleepHours,
            }),
          })
          const data = await response.json()
          if (!response.ok) throw new Error(data.detail || 'Не удалось сохранить аналитику')
          if (active) setAnalyticsError('')
        } catch (error) {
          if (active) setAnalyticsError(error.message || 'Не удалось сохранить аналитику')
        }
      }
      void saveAnalytics()
    }, 400)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [
    averageSleepHours,
    scheduleDataReady,
    taskStats.completed,
    taskStats.remaining,
    taskStats.total,
    todayKey,
    weeklyCommitmentMinutes,
    weeklyFreeHours,
  ])

  const handleSendAssistantMessage = async (text = assistantInput) => {
    const prompt = text.trim()
    if (!prompt || assistantLoading) return

    stopVoiceInput(false)

    const userMessage = { role: 'user', content: prompt }
    const conversation = [...assistantMessages, userMessage]
    setAssistantMessages(conversation)
    setAssistantInput('')
    setAssistantLoading(true)
    setAssistantError('')
    try {
      const response = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          messages: conversation.slice(-16).map(({ role, content }) => ({ role, content })),
          context: { tasks, events, settings, planned_blocks: plannedBlocks },
        }),
      })
      const data = await response.json()
      if (!response.ok) {
        const detail = Array.isArray(data.detail)
          ? data.detail.map((issue) => issue?.msg).filter(Boolean).join('; ')
          : data.detail
        throw new Error(typeof detail === 'string' && detail ? detail : 'Не удалось получить ответ помощника')
      }
      setAssistantMessages((current) => [
        ...current,
        {
          role: 'assistant',
          content: data.message,
          proposals: data.proposals.map((proposal) => ({ ...proposal, status: 'pending', error: '' })),
        },
      ])
    } catch (error) {
      const message = error.message || 'Не удалось связаться с AI'
      setAssistantError(message)
      setAssistantMessages((current) => [...current, { role: 'assistant', content: `Не удалось выполнить запрос: ${message}`, proposals: [] }])
    } finally {
      setAssistantLoading(false)
    }
  }

  const handleStartNewChat = () => {
    if (assistantLoading) return
    stopVoiceInput(false)
    setAssistantMessages(createInitialAssistantMessages())
    setAssistantInput('')
    setAssistantError('')
    setVoiceInputError('')
  }

  const handleToggleVoiceInput = async () => {
    if (voiceRecorderRef.current) {
      stopVoiceInput()
      return
    }

    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setVoiceInputError('Голосовой ввод не поддерживается этим браузером. Попробуйте актуальную версию Chrome или Edge.')
      return
    }

    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
        .find((type) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const recording = {
        recorder,
        stream,
        chunks: [],
        baseInput: assistantInput.trimEnd() ? `${assistantInput.trimEnd()} ` : '',
        requestId: ++voiceRequestIdRef.current,
        shouldTranscribe: true,
      }

      recorder.ondataavailable = (event) => {
        if (event.data.size) recording.chunks.push(event.data)
      }
      recorder.onerror = () => {
        if (voiceRecorderRef.current !== recording) return
        recording.shouldTranscribe = false
        voiceRecorderRef.current = null
        stream.getTracks().forEach((track) => track.stop())
        setVoiceInputActive(false)
        setVoiceInputProcessing(false)
        setVoiceInputError('Не удалось записать звук. Проверьте микрофон и попробуйте ещё раз.')
      }
      recorder.onstop = async () => {
        if (voiceRecorderRef.current === recording) {
          voiceRecorderRef.current = null
          setVoiceInputActive(false)
        }
        // Keep the stream alive until MediaRecorder has delivered its final data chunk.
        recording.stream.getTracks().forEach((track) => track.stop())
        if (!recording.shouldTranscribe) return
        if (!recording.chunks.length) {
          setVoiceInputProcessing(false)
          setVoiceInputError('Запись пустая. Попробуйте ещё раз.')
          return
        }
        const blob = new Blob(recording.chunks, { type: recorder.mimeType || recording.chunks[0].type })
        if (!blob.size) {
          setVoiceInputProcessing(false)
          setVoiceInputError('Запись пустая. Попробуйте ещё раз.')
          return
        }

        setVoiceInputProcessing(true)
        try {
          const response = await fetch('/api/assistant/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': blob.type || 'audio/webm' },
            credentials: 'include',
            body: blob,
          })
          const data = await response.json()
          if (!response.ok) {
            const detail = typeof data.detail === 'string' ? data.detail : 'Не удалось распознать речь.'
            throw new Error(detail)
          }
          if (recording.requestId !== voiceRequestIdRef.current) return
          const transcript = typeof data.text === 'string' ? data.text.trim() : ''
          if (!transcript) throw new Error('В записи не удалось распознать речь.')
          setAssistantInput(`${recording.baseInput}${transcript}`.slice(0, 4000))
          setVoiceInputError('')
        } catch (error) {
          if (recording.requestId === voiceRequestIdRef.current) {
            setVoiceInputError(error.message || 'Не удалось распознать речь. Попробуйте ещё раз.')
          }
        } finally {
          if (recording.requestId === voiceRequestIdRef.current) setVoiceInputProcessing(false)
        }
      }

      voiceRecorderRef.current = recording
      setVoiceInputError('')
      recorder.start()
      setVoiceInputActive(true)
    } catch (error) {
      voiceRecorderRef.current = null
      stream?.getTracks().forEach((track) => track.stop())
      setVoiceInputActive(false)
      setVoiceInputError(error.name === 'NotAllowedError'
        ? 'Разрешите доступ к микрофону в настройках браузера.'
        : error.name === 'NotFoundError'
          ? 'Не удалось найти микрофон. Проверьте подключение устройства.'
          : 'Не удалось запустить микрофон. Проверьте разрешение на его использование.')
    }
  }

  const updateProposalStatus = (proposalId, status, error = '') => {
    setAssistantMessages((current) => current.map((message) => ({
      ...message,
      proposals: message.proposals?.map((proposal) => (
        proposal.id === proposalId ? { ...proposal, status, error } : proposal
      )),
    })))
  }

  const handleConfirmProposal = async (proposal) => {
    updateProposalStatus(proposal.id, 'applying')
    try {
      const response = await fetch('/api/assistant/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: proposal.action, arguments: proposal.arguments }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось выполнить действие')

      if (proposal.action === 'add_task') {
        setTasks((current) => [...current, data.task])
      } else if (proposal.action === 'reschedule_task') {
        setTasks((current) => current.map((task) => (
          task.id === data.task.id ? data.task : task
        )))
        setInAppReminders((current) => current.filter((reminder) => reminder.task.id !== data.task.id))
      } else if (proposal.action === 'mark_task_done') {
        setTasks((current) => current.map((task) => (
          task.id === data.task_id ? { ...task, done: true } : task
        )))
      } else if (proposal.action === 'delete_task') {
        setTasks((current) => current.filter((task) => task.id !== data.task_id))
      } else if (proposal.action === 'add_recurring_event') {
        setEvents((current) => [...current, data.event])
        setScheduleCompleted(false)
      } else if (proposal.action === 'edit_recurring_event') {
        setEvents((current) => current.map((event) => (
          event.id === data.event.id ? data.event : event
        )))
        setScheduleCompleted(false)
      } else if (proposal.action === 'exclude_recurring_event_dates') {
        setEvents((current) => current.map((event) => (
          event.id === data.event.id ? data.event : event
        )))
      } else if (proposal.action === 'delete_recurring_event') {
        setEvents((current) => current.filter((event) => event.id !== data.event_id))
        setScheduleCompleted(false)
      } else if (proposal.action === 'delete_planned_block') {
        setPlannedBlocks((current) => current.filter((block) => block.id !== data.block_id))
        setPlannedBlocksError('')
      } else if (proposal.action === 'edit_settings') {
        setSettings((current) => ({ ...current, ...data.settings }))
      } else if (proposal.action === 'set_weekly_plan') {
        const blocksResponse = await fetch('/api/planned-blocks', { credentials: 'include' })
        const blocksData = await blocksResponse.json()
        if (!blocksResponse.ok) {
          const error = new Error(blocksData.detail || 'План сохранён, но не удалось его загрузить')
          setPlannedBlocksError(error.message)
          throw error
        }
        setPlannedBlocks(blocksData.blocks)
        setPlannedBlocksOwner(user.username)
        setPlannedBlocksError('')
      }

      updateProposalStatus(proposal.id, 'done')
    } catch (error) {
      updateProposalStatus(proposal.id, 'error', error.message || 'Не удалось выполнить действие')
    }
  }

  const handleDismissProposal = (proposalId) => updateProposalStatus(proposalId, 'dismissed')

  const handleConfirmAllProposals = async (proposals) => {
    const pendingProposals = proposals.filter((proposal) => proposal.status === 'pending')
    for (const proposal of pendingProposals) {
      await handleConfirmProposal(proposal)
    }
  }

  const handleAddTask = (draft, setDraft) => {
    if (scheduleOwner !== user.username || scheduleStatus === 'loading' || !draft.title.trim()) return
    const durationMinutes = Number(draft.duration)
    const deadlineDate = dateFromKey(draft.deadline_date)
    const startTime = draft.start_time || null
    if (
      !Number.isInteger(durationMinutes)
      || durationMinutes < 1
      || durationMinutes > 1440
      || Number.isNaN(deadlineDate.getTime())
      || dateKey(deadlineDate) !== draft.deadline_date
      || draft.deadline_date < todayKey
      || (startTime !== null && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime))
    ) return

    setTasks((current) => [{
      id: Math.max(0, ...current.map((task) => task.id)) + 1,
      title: draft.title.trim(),
      duration: `${durationMinutes} мин`,
      deadline: weekdayForDate(deadlineDate),
      deadline_date: draft.deadline_date,
      start_time: startTime,
      done: false,
    }, ...current])
    setDraft(createTaskDraft())
  }

  const handleTaskTimeAction = async (taskId, action, extra = {}) => {
    setTaskTimePending(taskId)
    setTaskTimeError('')
    try {
      const response = await fetch(`/api/tasks/${taskId}/time`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, ...extra }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось сохранить фактическое время')
      setTasks((current) => current.map((task) => (
        task.id === data.task.id ? data.task : task
      )))
      if (action === 'finish' || action === 'finish_manual') {
        setInAppReminders((current) => current.filter((reminder) => reminder.task.id !== taskId))
        setDeleteCompletedPromptTaskId(taskId)
      }
      return true
    } catch (error) {
      setTaskTimeError(error.message || 'Не удалось сохранить фактическое время')
      return false
    } finally {
      setTaskTimePending(null)
    }
  }

  const openManualTaskFinish = (task) => {
    const now = new Date()
    const estimatedDuration = durationInMinutes(task.duration) || 30
    setManualFinishTaskId(task.id)
    setManualFinishMode('duration')
    setManualFinishDuration(String(estimatedDuration))
    setManualFinishStart(dateTimeLocalValue(new Date(now.getTime() - estimatedDuration * 60 * 1000)))
    setManualFinishEnd(dateTimeLocalValue(now))
    setTaskTimeError('')
  }

  const handleManualTaskFinish = async (event) => {
    event.preventDefault()
    const task = tasks.find((item) => item.id === manualFinishTaskId)
    if (!task) return

    let durationMinutes
    if (manualFinishMode === 'duration') {
      durationMinutes = Number(manualFinishDuration)
    } else {
      const start = new Date(manualFinishStart)
      const end = new Date(manualFinishEnd)
      durationMinutes = Math.ceil((end.getTime() - start.getTime()) / 60000)
    }

    if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 10080) {
      setTaskTimeError('Укажи длительность от 1 минуты до 7 дней и проверь время начала и конца.')
      return
    }

    const saved = await handleTaskTimeAction(task.id, 'finish_manual', {
      duration_minutes: durationMinutes,
    })
    if (saved) setManualFinishTaskId(null)
  }

  const handleToggleTask = (taskId) => {
    const task = tasks.find((item) => item.id === taskId)
    if (!task) return
    if (task.started_at && !task.done) {
      void handleTaskTimeAction(taskId, 'finish')
      return
    }
    const markingDone = !task.done
    setTasks((current) => current.map((item) => (
      item.id === taskId ? { ...item, done: markingDone } : item
    )))
    if (markingDone) {
      setInAppReminders((current) => current.filter((reminder) => reminder.task.id !== taskId))
      setDeleteCompletedPromptTaskId(taskId)
    }
  }

  const handleDeleteTask = (taskId) => {
    setTasks((current) => current.filter((task) => task.id !== taskId))
    setInAppReminders((current) => current.filter((reminder) => reminder.task.id !== taskId))
    setDeleteCompletedPromptTaskId((current) => (current === taskId ? null : current))
  }

  const openTaskReschedule = (taskId) => {
    const url = new URL(window.location.href)
    url.searchParams.set('rescheduleTask', String(taskId))
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
    const task = tasks.find((item) => item.id === taskId)
    const fallback = nextHalfHourSlot()
    if (task?.deadline_date && task?.start_time) {
      const shifted = shiftDateTime(task.deadline_date, task.start_time, 30)
      if (shifted.timestamp > Date.now()) {
        setRescheduleCustomDate(shifted.date)
        setRescheduleCustomTime(shifted.start_time)
      } else {
        setRescheduleCustomDate(fallback.date)
        setRescheduleCustomTime(fallback.start_time)
      }
    } else {
      setRescheduleCustomDate(task?.deadline_date && task.deadline_date >= todayKey ? task.deadline_date : fallback.date)
      setRescheduleCustomTime(fallback.start_time)
    }
    setRescheduleTaskId(taskId)
    setRescheduleStatus('loading')
    setRescheduleError('')
  }

  const closeTaskReschedule = () => {
    const url = new URL(window.location.href)
    url.searchParams.delete('rescheduleTask')
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
    setRescheduleTaskId(null)
    setRescheduleSlots([])
    setRescheduleCustomDate('')
    setRescheduleCustomTime('')
    setRescheduleStatus('idle')
    setRescheduleError('')
  }

  const handleRescheduleTask = async (slot) => {
    if (!rescheduleTaskId) return
    const currentTask = tasks.find((task) => task.id === rescheduleTaskId)
    if (
      currentTask
      && currentTask.deadline_date === slot.date
      && currentTask.start_time === slot.start_time
    ) {
      setRescheduleError('Задача уже запланирована на это время')
      return
    }
    setRescheduleStatus('saving')
    setRescheduleError('')
    try {
      const response = await fetch(`/api/tasks/${rescheduleTaskId}/reschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          deadline_date: slot.date,
          start_time: slot.start_time,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось перенести задачу')
      setTasks((current) => current.map((task) => (
        task.id === data.task.id ? data.task : task
      )))
      setInAppReminders((current) => current.filter((reminder) => reminder.task.id !== data.task.id))
      closeTaskReschedule()
    } catch (error) {
      setRescheduleError(error.message || 'Не удалось перенести задачу')
      setRescheduleStatus('ready')
    }
  }

  const handleCustomRescheduleSubmit = (event) => {
    event.preventDefault()
    if (!rescheduleCustomDate || !rescheduleCustomTime) {
      setRescheduleError('Укажи дату и время переноса')
      return
    }
    void handleRescheduleTask({
      date: rescheduleCustomDate,
      start_time: rescheduleCustomTime,
    })
  }

  const handleEnablePush = async () => {
    setPushStatus((current) => ({ ...current, loading: true, error: '' }))
    try {
      if (
        !window.isSecureContext
        && !['localhost', '127.0.0.1'].includes(window.location.hostname)
      ) {
        throw new Error('Для push-уведомлений нужен HTTPS')
      }
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        throw new Error('Этот браузер не поддерживает push-уведомления')
      }

      let permission = Notification.permission
      if (permission === 'default') permission = await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('Разрешите уведомления в настройках браузера')

      const keyResponse = await fetch('/api/push/public-key', { credentials: 'include' })
      const keyData = await keyResponse.json()
      if (!keyResponse.ok) throw new Error(keyData.detail || 'Не удалось получить ключ уведомлений')

      const registration = await navigator.serviceWorker.register('/service-worker.js')
      const existingSubscription = await registration.pushManager.getSubscription()
      const subscription = existingSubscription || await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeBase64Url(keyData.public_key),
      })
      const response = await fetch('/api/push/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...subscription.toJSON(), timezone: settings.timezone }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось включить уведомления')
      setPushStatus({
        loading: false,
        configured: true,
        subscribed: data.subscribed,
        permissionGranted: true,
        error: '',
      })
      setInAppReminders([])
    } catch (error) {
      setPushStatus((current) => ({
        ...current,
        loading: false,
        error: error.message || 'Не удалось включить уведомления',
      }))
    }
  }

  const handleDisablePush = async () => {
    setPushStatus((current) => ({ ...current, loading: true, error: '' }))
    try {
      const response = await fetch('/api/push/subscriptions', {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось отключить уведомления')
      setPushStatus((current) => ({
        ...current,
        loading: false,
        subscribed: data.subscribed,
        permissionGranted: 'Notification' in window && Notification.permission === 'granted',
        error: '',
      }))
      const registration = await navigator.serviceWorker?.getRegistration('/service-worker.js')
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) await subscription.unsubscribe()
    } catch (error) {
      setPushStatus((current) => ({
        ...current,
        loading: false,
        error: error.message || 'Не удалось отключить уведомления',
      }))
    }
  }

  const handleOpenWeeklySchedule = () => {
    changePage('schedule')
    setScheduleEditorOpen(true)
  }

  useEffect(() => {
    if (page === 'schedule' && scheduleEditorOpen) {
      scheduleEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [page, scheduleEditorOpen])

  const handleSaveSettings = async (event) => {
    event.preventDefault()
    if (settingsOwner !== user.username || settingsStatus === 'loading' || settingsStatus === 'saving') return
    setSettingsStatus('saving')
    setSettingsError('')
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(settings),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось сохранить настройки')
      setSettingsStatus('saved')
    } catch (error) {
      setSettingsError(error.message || 'Не удалось сохранить настройки')
      setSettingsStatus('error')
    }
  }

  const handleSaveSleepLog = async (event) => {
    event.preventDefault()
    if (
      sleepLogsOwner !== user.username
      || sleepLogsStatus === 'loading'
      || sleepLogsStatus === 'saving'
    ) return

    setSleepLogsStatus('saving')
    setSleepLogsError('')
    try {
      const response = await fetch('/api/sleep-logs', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ date: sleepLogDraft.date, hours: Number(sleepLogDraft.hours) }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось сохранить запись сна')
      setSleepLogs((current) => [
        ...current.filter((log) => log.date !== data.date),
        { date: data.date, hours: data.hours },
      ].sort((left, right) => left.date.localeCompare(right.date)))
      setSleepLogsStatus('saved')
    } catch (error) {
      setSleepLogsError(error.message || 'Не удалось сохранить запись сна')
      setSleepLogsStatus('error')
    }
  }

  const persistEvents = async (nextEvents) => {
    if (
      eventsOwner !== user.username
      || eventsStatus === 'loading'
      || eventsStatus === 'saving'
    ) return
    setEventsStatus('saving')
    setEventsError('')
    try {
      const response = await fetch('/api/recurring-events', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ events: nextEvents }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось сохранить события')
      setEvents(nextEvents)
      setEventsStatus('saved')
      setScheduleCompleted(false)
      return true
    } catch (error) {
      setEventsError(error.message || 'Не удалось сохранить события')
      setEventsStatus('error')
      return false
    }
  }

  const handleAddRecurringEvent = async (event) => {
    event.preventDefault()
    if (!eventDraft.title.trim() || eventDraft.weekdays.length === 0) {
      setEventsError('Укажите название события и хотя бы один день недели')
      return
    }
    if (eventDraft.start === eventDraft.end || (eventDraft.category !== 'sleep' && eventDraft.end <= eventDraft.start)) {
      setEventsError('Укажите корректное время начала и окончания')
      return
    }

    const newEvent = {
      ...eventDraft,
      id: Math.max(0, ...events.map((item) => item.id)) + 1,
      title: eventDraft.title.trim(),
    }
    if (await persistEvents([...events, newEvent])) {
      setEventDraft(createEventDraft())
    }
  }

  const handleDeleteEvent = async (eventId) => {
    await persistEvents(events.filter((event) => event.id !== eventId))
  }

  const handleExcludeEventOnDate = async (eventId, targetDateKey) => {
    const nextEvents = events.map((event) => {
      if (event.id !== eventId) return event
      const existing = Array.isArray(event.excluded_dates) ? event.excluded_dates : []
      if (existing.includes(targetDateKey)) return event
      return {
        ...event,
        excluded_dates: [...existing, targetDateKey].sort(),
      }
    })
    await persistEvents(nextEvents)
  }

  const handleRestoreEventOnDate = async (eventId, targetDateKey) => {
    const nextEvents = events.map((event) => {
      if (event.id !== eventId) return event
      const existing = Array.isArray(event.excluded_dates) ? event.excluded_dates : []
      return {
        ...event,
        excluded_dates: existing.filter((item) => item !== targetDateKey),
      }
    })
    await persistEvents(nextEvents)
  }

  const handleCompleteSchedule = async () => {
    if (
      eventsOwner !== user.username
      || eventsStatus !== 'saved'
      || scheduleCompletionOwner !== user.username
    ) return
    setScheduleCompletionSaving(true)
    setScheduleCompletionError('')
    try {
      const response = await fetch('/api/schedule-completion', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ completed: true }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось отметить расписание готовым')
      setScheduleCompleted(data.completed)
      setScheduleEditorOpen(false)
      setScheduleCompletionConfirmOpen(false)
    } catch (error) {
      setScheduleCompletionError(error.message || 'Не удалось отметить расписание готовым')
    } finally {
      setScheduleCompletionSaving(false)
    }
  }

  const handleDeletePlannedBlock = async (blockId) => {
    if (plannedBlocksOwner !== user.username) return
    setPlannedBlocksError('')
    try {
      const response = await fetch(`/api/planned-blocks/${blockId}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Не удалось удалить блок расписания')
      setPlannedBlocks((current) => current.filter((block) => block.id !== data.block_id))
    } catch (error) {
      setPlannedBlocksError(error.message || 'Не удалось удалить блок расписания')
    }
  }

  const handleAuthenticated = (authenticatedUser) => {
    setTasks([])
    setScheduleCompleted(false)
    setScheduleCompletionOwner(null)
    setScheduleCompletionError('')
    setScheduleCompletionSaving(false)
    setEventDraft(createEventDraft())
    setScheduleEditorOpen(false)
    setScheduleOwner(null)
    setScheduleStatus('loading')
    setScheduleError('')
    setScheduleErrorOwner(null)
    setSettings(createDefaultSettings())
    setSettingsOwner(null)
    setSettingsStatus('loading')
    setSettingsError('')
    setPushStatus({ loading: true, configured: false, subscribed: false, permissionGranted: false, error: '' })
    setInAppReminders([])
    setInAppReminderError('')
    setDeleteCompletedPromptTaskId(null)
    setEvents([])
    setEventsOwner(null)
    setEventsStatus('loading')
    setEventsError('')
    setPlannedBlocks([])
    setPlannedBlocksOwner(null)
    setPlannedBlocksError('')
    setSleepLogs([])
    setSleepLogsOwner(null)
    setSleepLogsStatus('loading')
    setSleepLogsError('')
    setAnalyticsError('')
    setAssistantMessages(createInitialAssistantMessages())
    setUser(authenticatedUser)
    setOnboardingOpen(authenticatedUser.onboarding_completed === false)
  }

  const handleLogout = async () => {
    try {
      const response = await fetch('/api/logout', { method: 'POST', credentials: 'include' })
      if (!response.ok) throw new Error('Не удалось завершить сессию')
      closeTaskReschedule()
      setUser(null)
      setTasks([])
      setScheduleCompleted(false)
      setScheduleCompletionOwner(null)
      setScheduleCompletionError('')
      setScheduleCompletionSaving(false)
      setEventDraft(createEventDraft())
      setScheduleEditorOpen(false)
      setScheduleOwner(null)
      setScheduleStatus('loading')
      setScheduleError('')
      setScheduleErrorOwner(null)
      setSettings(createDefaultSettings())
      setSettingsOwner(null)
      setSettingsStatus('loading')
      setSettingsError('')
      setPushStatus({ loading: true, configured: false, subscribed: false, permissionGranted: false, error: '' })
      setInAppReminders([])
      setInAppReminderError('')
      setDeleteCompletedPromptTaskId(null)
      setEvents([])
      setEventsOwner(null)
      setEventsStatus('loading')
      setEventsError('')
      setPlannedBlocks([])
      setPlannedBlocksOwner(null)
      setPlannedBlocksError('')
      setSleepLogs([])
      setSleepLogsOwner(null)
      setSleepLogsStatus('loading')
      setSleepLogsError('')
      setAnalyticsError('')
      setAssistantMessages([])
      setAssistantError('')
      setOnboardingOpen(false)
      changePage('home')
    } catch {
      setAuthError('Не удалось завершить сессию. Проверьте подключение к серверу.')
    }
  }

  if (authLoading) {
    return <main className="auth-screen"><p className="auth-loading">Проверяем сессию…</p></main>
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} initialError={authError} />
  }

  return (
    <div className="app-shell" data-theme={settings.theme}>
      {calendarDayOpen && (
        <div
          className="calendar-day-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCalendarDayOpen(false)
          }}
        >
          <section className="calendar-day-dialog" role="dialog" aria-modal="true" aria-labelledby="calendar-day-title">
            <header className="calendar-day-header">
              <div>
                <span className="eyebrow">План на день</span>
                <h2 id="calendar-day-title">
                  {calendarDate.toLocaleDateString('ru-RU', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </h2>
              </div>
              <button
                className="ghost-btn"
                type="button"
                aria-label="Закрыть список событий"
                onClick={() => setCalendarDayOpen(false)}
              >
                ×
              </button>
            </header>
            <div className="calendar-day-list">
              {selectedDayBlocks.length === 0 ? (
                <p className="empty-events">
                  {selectedDayExcludedEvents.length > 0
                    ? 'На эту дату активных записей нет.'
                    : 'На эту дату записей нет.'}
                </p>
              ) : (
                selectedDayBlocks.map((block) => (
                  <article
                    className={`calendar-day-event ${categoryStyles[block.category]} ${block.isTask && block.done ? 'completed' : ''}`}
                    key={`${block.isTask ? 'task' : block.isPlanned ? 'plan' : 'event'}-${block.id}`}
                  >
                    <div className="calendar-day-time">
                      <strong>{block.isTask ? block.start || 'Время не указано' : block.start}</strong>
                      <span>{block.isTask ? block.duration : block.end}</span>
                    </div>
                    <div className="calendar-day-event-body">
                      <strong>{block.title}</strong>
                      <span>{block.isTask ? (block.done ? 'Задача выполнена' : 'Задача') : block.isPlanned ? 'План' : eventCategories[block.category]}</span>
                      <div className="event-actions">
                        {!block.isTask && !block.isPlanned && (
                          <button
                            type="button"
                            disabled={eventsOwner !== user.username || eventsStatus === 'loading' || eventsStatus === 'saving'}
                            onClick={() => void handleExcludeEventOnDate(block.id, dateKey(calendarDate))}
                          >
                            Убрать на этот день
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={block.isTask
                            ? scheduleOwner !== user.username || scheduleStatus !== 'saved'
                            : block.isPlanned
                              ? plannedBlocksOwner !== user.username
                              : eventsOwner !== user.username || eventsStatus === 'loading' || eventsStatus === 'saving'}
                          onClick={() => {
                            if (block.isTask) handleDeleteTask(block.id)
                            else if (block.isPlanned) void handleDeletePlannedBlock(block.id)
                            else void handleDeleteEvent(block.id)
                          }}
                        >
                          {block.isTask ? 'Удалить задачу' : block.isPlanned ? 'Удалить' : 'Удалить совсем'}
                        </button>
                      </div>
                    </div>
                  </article>
                ))
              )}
              {selectedDayExcludedEvents.length > 0 && (
                <div className="calendar-day-excluded-section">
                  <h3 className="calendar-day-excluded-heading">Отменено на эту дату</h3>
                  {selectedDayExcludedEvents.map((event) => (
                    <article
                      className={`calendar-day-event excluded ${categoryStyles[event.category]}`}
                      key={`excluded-${event.id}`}
                    >
                      <div className="calendar-day-time">
                        <strong>{event.start}</strong>
                        <span>{event.end}</span>
                      </div>
                      <div className="calendar-day-event-body">
                        <strong>{event.title}</strong>
                        <span>{eventCategories[event.category]} · отменено на эту дату</span>
                        <div className="event-actions">
                          <button
                            type="button"
                            disabled={eventsOwner !== user.username || eventsStatus === 'loading' || eventsStatus === 'saving'}
                            onClick={() => void handleRestoreEventOnDate(event.id, dateKey(calendarDate))}
                          >
                            Вернуть
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
      {manualFinishTaskId !== null && (
        <div
          className="calendar-day-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && taskTimePending !== manualFinishTaskId) {
              setManualFinishTaskId(null)
            }
          }}
        >
          <section
            className="calendar-day-dialog schedule-completion-dialog manual-task-time-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-task-time-title"
          >
            <header className="calendar-day-header">
              <div>
                <span className="eyebrow">Фактическое время</span>
                <h2 id="manual-task-time-title">
                  Завершить «{tasks.find((task) => task.id === manualFinishTaskId)?.title}»?
                </h2>
              </div>
            </header>
            <form onSubmit={handleManualTaskFinish}>
              <div className="manual-time-modes">
                <label>
                  <input
                    type="radio"
                    name="manual-finish-mode"
                    value="duration"
                    checked={manualFinishMode === 'duration'}
                    onChange={() => setManualFinishMode('duration')}
                  />
                  Длительность
                </label>
                <label>
                  <input
                    type="radio"
                    name="manual-finish-mode"
                    value="range"
                    checked={manualFinishMode === 'range'}
                    onChange={() => setManualFinishMode('range')}
                  />
                  Начало и конец
                </label>
              </div>
              {manualFinishMode === 'duration' ? (
                <label className="manual-time-field">
                  Сколько минут заняла задача?
                  <input
                    type="number"
                    min="1"
                    max="10080"
                    step="1"
                    required
                    value={manualFinishDuration}
                    onChange={(event) => setManualFinishDuration(event.target.value)}
                  />
                </label>
              ) : (
                <div className="manual-time-range">
                  <label className="manual-time-field">
                    Начало
                    <input
                      type="datetime-local"
                      required
                      value={manualFinishStart}
                      onChange={(event) => setManualFinishStart(event.target.value)}
                    />
                  </label>
                  <label className="manual-time-field">
                    Конец
                    <input
                      type="datetime-local"
                      required
                      value={manualFinishEnd}
                      onChange={(event) => setManualFinishEnd(event.target.value)}
                    />
                  </label>
                </div>
              )}
              {taskTimeError && <p className="schedule-error" role="alert">{taskTimeError}</p>}
              <div className="schedule-completion-actions">
                <button
                  className="ghost-btn"
                  type="button"
                  disabled={taskTimePending === manualFinishTaskId}
                  onClick={() => setManualFinishTaskId(null)}
                >
                  Отмена
                </button>
                <button
                  className="primary-btn"
                  type="submit"
                  disabled={taskTimePending === manualFinishTaskId}
                >
                  {taskTimePending === manualFinishTaskId ? 'Сохраняем…' : 'Завершить задачу'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {scheduleCompletionConfirmOpen && (
        <div
          className="calendar-day-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !scheduleCompletionSaving) {
              setScheduleCompletionConfirmOpen(false)
            }
          }}
        >
          <section
            className="calendar-day-dialog schedule-completion-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="schedule-completion-title"
          >
            <header className="calendar-day-header">
              <div>
                <span className="eyebrow">Подтверждение</span>
                <h2 id="schedule-completion-title">Расписание заполнено?</h2>
              </div>
            </header>
            <p className="schedule-completion-copy">
              После подтверждения раздел «События недели» и кнопка составления расписания скроются.
              Проверьте, что вы добавили всё необходимое.
            </p>
            {scheduleCompletionError && (
              <p className="schedule-error" role="alert">{scheduleCompletionError}</p>
            )}
            <div className="schedule-completion-actions">
              <button
                className="ghost-btn"
                type="button"
                disabled={scheduleCompletionSaving}
                onClick={() => setScheduleCompletionConfirmOpen(false)}
              >
                Отмена
              </button>
              <button
                className="primary-btn"
                type="button"
                disabled={scheduleCompletionSaving}
                onClick={() => void handleCompleteSchedule()}
              >
                {scheduleCompletionSaving ? 'Сохраняем…' : 'Да, расписание готово'}
              </button>
            </div>
          </section>
        </div>
      )}
      {deleteCompletedPromptTaskId !== null && (
        <div
          className="calendar-day-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDeleteCompletedPromptTaskId(null)
          }}
        >
          <section
            className="calendar-day-dialog schedule-completion-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-completed-task-title"
          >
            <header className="calendar-day-header">
              <div>
                <span className="eyebrow">Задача выполнена</span>
                <h2 id="delete-completed-task-title">Удалить задачу из расписания?</h2>
              </div>
            </header>
            <p className="schedule-completion-copy">
              Задача «{tasks.find((task) => task.id === deleteCompletedPromptTaskId)?.title}» отмечена выполненной.
              Удалить её из расписания или оставить в списке?
            </p>
            <div className="schedule-completion-actions">
              <button
                className="ghost-btn"
                type="button"
                onClick={() => setDeleteCompletedPromptTaskId(null)}
              >
                Оставить
              </button>
              <button
                className="primary-btn"
                type="button"
                onClick={() => {
                  const taskId = deleteCompletedPromptTaskId
                  setDeleteCompletedPromptTaskId(null)
                  handleDeleteTask(taskId)
                }}
              >
                Удалить задачу
              </button>
            </div>
          </section>
        </div>
      )}
      {rescheduleTaskId && (() => {
        const currentTask = tasks.find((task) => task.id === rescheduleTaskId)
        const quickOptions = currentTask?.deadline_date && currentTask?.start_time
          ? [
              { label: '−30 мин', delta: -30 },
              { label: '+30 мин', delta: 30 },
              { label: '+1 час', delta: 60 },
            ].map((option) => {
              const shifted = shiftDateTime(currentTask.deadline_date, currentTask.start_time, option.delta)
              return {
                ...option,
                ...shifted,
                disabled: rescheduleStatus === 'saving' || shifted.timestamp <= Date.now(),
              }
            })
          : []
        return (
          <div
            className="calendar-day-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && rescheduleStatus !== 'saving') {
                closeTaskReschedule()
              }
            }}
          >
            <section
              className="calendar-day-dialog schedule-completion-dialog reschedule-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="reschedule-title"
            >
              <header className="calendar-day-header">
                <div>
                  <span className="eyebrow">Перенос задачи</span>
                  <h2 id="reschedule-title">
                    {currentTask?.title || 'Выбери новое время'}
                  </h2>
                  {currentTask?.deadline_date && (
                    <p className="reschedule-current">
                      Сейчас: {formatDateKey(currentTask.deadline_date)}
                      {currentTask.start_time ? ` в ${currentTask.start_time}` : ''}
                    </p>
                  )}
                </div>
                <button
                  className="ghost-btn"
                  type="button"
                  aria-label="Закрыть перенос задачи"
                  disabled={rescheduleStatus === 'saving'}
                  onClick={closeTaskReschedule}
                >
                  ×
                </button>
              </header>

              {quickOptions.length > 0 && (
                <div className="reschedule-section">
                  <span className="reschedule-section-title">Быстрый перенос</span>
                  <div className="reschedule-quick-actions">
                    {quickOptions.map((option) => (
                      <button
                        className="reschedule-quick-btn"
                        key={option.label}
                        type="button"
                        disabled={option.disabled}
                        onClick={() => void handleRescheduleTask({
                          date: option.date,
                          start_time: option.start_time,
                        })}
                      >
                        <strong>{option.label}</strong>
                        <span>
                          {option.date !== currentTask.deadline_date
                            ? `${dateFromKey(option.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}, ${option.start_time}`
                            : option.start_time}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <form className="reschedule-section reschedule-custom-form" onSubmit={handleCustomRescheduleSubmit}>
                <span className="reschedule-section-title">Своё время</span>
                <div className="reschedule-custom-fields">
                  <label className="manual-time-field">
                    Дата
                    <input
                      type="date"
                      required
                      min={todayKey}
                      value={rescheduleCustomDate}
                      disabled={rescheduleStatus === 'saving'}
                      onChange={(event) => {
                        setRescheduleCustomDate(event.target.value)
                        setRescheduleError('')
                      }}
                    />
                  </label>
                  <label className="manual-time-field">
                    Время
                    <input
                      type="time"
                      required
                      value={rescheduleCustomTime}
                      disabled={rescheduleStatus === 'saving'}
                      onChange={(event) => {
                        setRescheduleCustomTime(event.target.value)
                        setRescheduleError('')
                      }}
                    />
                  </label>
                  <button
                    className="primary-btn"
                    type="submit"
                    disabled={rescheduleStatus === 'saving' || !rescheduleCustomDate || !rescheduleCustomTime}
                  >
                    Перенести
                  </button>
                </div>
              </form>

              <div className="reschedule-section">
                <span className="reschedule-section-title">Свободные слоты (до 22:00)</span>
                {rescheduleStatus === 'loading' && <p className="empty-events">Ищем свободные слоты…</p>}
                {rescheduleStatus === 'ready' && rescheduleSlots.length > 0 && (
                  <div className="reschedule-slots">
                    {rescheduleSlots.map((slot) => (
                      <button
                        className="reschedule-slot"
                        key={`${slot.date}-${slot.start_time}`}
                        type="button"
                        disabled={rescheduleStatus === 'saving'}
                        onClick={() => void handleRescheduleTask(slot)}
                      >
                        <strong>{formatDateKey(slot.date)}</strong>
                        <span>{slot.start_time}</span>
                      </button>
                    ))}
                  </div>
                )}
                {rescheduleStatus === 'ready' && rescheduleSlots.length === 0 && (
                  <p className="empty-events">В ближайшие 7 дней свободных слотов не найдено.</p>
                )}
              </div>

              {rescheduleError && <p className="schedule-error" role="alert">{rescheduleError}</p>}
              {rescheduleStatus === 'saving' && <p className="empty-events">Переносим задачу…</p>}
              <div className="schedule-completion-actions">
                <button
                  className="ghost-btn"
                  type="button"
                  disabled={rescheduleStatus === 'saving'}
                  onClick={closeTaskReschedule}
                >
                  Закрыть
                </button>
              </div>
            </section>
          </div>
        )
      })()}
      {onboardingOpen && (
        <OnboardingModal
          onComplete={(startSchedule) => {
            if (startSchedule) {
              changePage('schedule')
              setScheduleEditorOpen(true)
            }
            setOnboardingOpen(false)
          }}
        />
      )}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">S</div>
          <span>Smart Time</span>
        </div>

        <nav className="nav">
          {Object.entries(pageLabels).map(([key, label]) => (
            <button
              key={key}
              className={`nav-item ${page === key ? 'active' : ''}`}
              aria-label={label}
              aria-current={page === key ? 'page' : undefined}
              title={label}
              onClick={() => {
                changePage(key)
                if (key === 'schedule') setScheduleEditorOpen(true)
              }}
            >
              <span className="nav-item-icon" aria-hidden="true">{pageIcons[key]}</span>
              <span className="nav-item-label">{label}</span>
              <span className="nav-item-label-mobile">{mobilePageLabels[key]}</span>
            </button>
          ))}
        </nav>

        <div className="user-box">
          <div className="avatar">{user.username.slice(0, 1).toUpperCase()}</div>
          <div>
            <strong>{user.username}</strong>
            <button className="logout-btn" onClick={handleLogout}>Выйти</button>
          </div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div>
            <span className="eyebrow">{page === 'settings' ? 'Профиль' : 'Планирование'}</span>
            <h1>{page === 'home' ? 'Сегодня' : pageLabels[page]}</h1>
          </div>
          {['home', 'schedule', 'calendar'].includes(page)
            && scheduleCompletionOwner === user.username
            && !scheduleCompleted
            && <div className="topbar-actions">
            <button className="primary-btn" onClick={handleOpenWeeklySchedule}>Составить расписание</button>
          </div>}
        </header>

        {inAppReminderError && <p className="schedule-error" role="alert">{inAppReminderError}</p>}
        {inAppReminders.map((reminder) => (
          <section className="in-app-reminder" key={reminder.key} role="status">
          <div>
            <strong>Напоминание о задаче</strong>
            <span>{reminder.task.title}</span>
          </div>
          <div className="in-app-reminder-actions">
            <button
              className="task-reschedule"
              type="button"
              onClick={() => openTaskReschedule(reminder.task.id)}
            >
              Подобрать время
            </button>
            <button
              className="task-delete"
              type="button"
              onClick={() => setInAppReminders((current) => (
                current.filter((item) => item.key !== reminder.key)
              ))}
            >
              Скрыть
            </button>
          </div>
          </section>
        ))}

        {page === 'settings' ? (
          <section className="settings-panel glass">
            <div className="panel-header">
              <h3>Настройки пользователя</h3>
              <span className={`save-status ${settingsStatus}`} role="status">
                {settingsStatus === 'loading' ? 'Загрузка…' : settingsStatus === 'saving' ? 'Сохранение…' : settingsStatus === 'saved' ? 'Сохранено' : 'Ошибка'}
              </span>
            </div>
            {settingsError && <p className="schedule-error" role="alert">{settingsError}</p>}
            <form className="settings-form" onSubmit={handleSaveSettings}>
              <details className="push-settings">
                <summary>
                  <span>Push-уведомления</span>
                  <span className={pushStatus.subscribed && pushStatus.permissionGranted ? 'push-enabled' : ''}>
                    {pushStatus.subscribed && pushStatus.permissionGranted ? 'Включены' : 'Настроить'}
                  </span>
                </summary>
                <div className="push-settings-content">
                  <div className="push-settings-status">
                    <p>
                      {pushStatus.subscribed && pushStatus.permissionGranted
                        ? 'Уведомления включены для этого аккаунта и останутся включёнными, пока вы их не отключите.'
                        : pushStatus.subscribed
                          ? 'Разрешение браузера отключено. Включите его в настройках браузера или отключите push-подписку здесь.'
                          : pushStatus.configured
                            ? 'Разрешите уведомления один раз, чтобы получать их и с закрытой вкладкой.'
                            : 'Чтобы включить уведомления, администратору нужно настроить VAPID-ключи на сервере.'}
                    </p>
                    <button
                      className={pushStatus.subscribed ? 'ghost-btn' : 'primary-btn'}
                      type="button"
                      disabled={pushStatus.loading || !pushStatus.configured}
                      onClick={() => void (pushStatus.subscribed ? handleDisablePush() : handleEnablePush())}
                    >
                      {pushStatus.loading
                        ? 'Проверяем…'
                        : pushStatus.subscribed
                          ? 'Отключить уведомления'
                          : 'Включить уведомления'}
                    </button>
                  </div>
                  {pushStatus.error && <p className="schedule-error" role="alert">{pushStatus.error}</p>}
                  <fieldset className="reminder-options">
                    <legend>Напоминать о задаче</legend>
                    <div className="reminder-options-list">
                      {[5, 10, 15, 30, 60].map((minutes) => {
                        const selected = settings.reminder_minutes_before_list.includes(minutes)
                        return (
                          <label className="reminder-option" key={minutes}>
                            <input
                              type="checkbox"
                              checked={selected}
                              disabled={selected && settings.reminder_minutes_before_list.length === 1}
                              onChange={(event) => setSettings((current) => {
                                const reminders = event.target.checked
                                  ? [...current.reminder_minutes_before_list, minutes]
                                  : current.reminder_minutes_before_list.filter((value) => value !== minutes)
                                const sortedReminders = reminders.sort((a, b) => a - b)
                                return {
                                  ...current,
                                  reminder_minutes_before: sortedReminders[0],
                                  reminder_minutes_before_list: sortedReminders,
                                }
                              })}
                            />
                            {minutes === 60 ? 'За 1 час' : `За ${minutes} минут`}
                          </label>
                        )
                      })}
                    </div>
                    <small>Можно выбрать несколько интервалов. Если время задачи не указано, напомним в 09:00 в день дедлайна.</small>
                  </fieldset>
                  <div className="settings-row">
                    <label>
                      Начало тихих часов
                      <input
                        type="time"
                        value={settings.quiet_hours_start}
                        onChange={(event) => setSettings((current) => ({
                          ...current,
                          quiet_hours_start: event.target.value,
                        }))}
                      />
                    </label>
                    <label>
                      Конец тихих часов
                      <input
                        type="time"
                        value={settings.quiet_hours_end}
                        onChange={(event) => setSettings((current) => ({
                          ...current,
                          quiet_hours_end: event.target.value,
                        }))}
                      />
                    </label>
                  </div>
                </div>
              </details>
              <label>
                Цветовая тема
                <select
                  value={settings.theme}
                  onChange={(event) => setSettings((current) => ({ ...current, theme: event.target.value }))}
                >
                  <option value="dark">Чёрная</option>
                  <option value="light">Белая</option>
                </select>
              </label>

              <label>
                Часовой пояс (IANA)
                <input
                  type="text"
                  required
                  maxLength={64}
                  placeholder="Например, Europe/Moscow"
                  value={settings.timezone}
                  onChange={(event) => setSettings((current) => ({ ...current, timezone: event.target.value }))}
                />
              </label>

              <label>
                Предпочтительное время для занятий
                <select
                  value={settings.preferred_study_time}
                  onChange={(event) => setSettings((current) => ({ ...current, preferred_study_time: event.target.value }))}
                >
                  <option value="morning">Утром</option>
                  <option value="day">Днём</option>
                  <option value="evening">Вечером</option>
                  <option value="any">Без предпочтений</option>
                </select>
              </label>

              <label>
                Желаемая учебная нагрузка
                <select
                  value={settings.preferred_workload}
                  onChange={(event) => setSettings((current) => ({ ...current, preferred_workload: event.target.value }))}
                >
                  <option value="low">Спокойная</option>
                  <option value="medium">Умеренная</option>
                  <option value="high">Интенсивная</option>
                </select>
              </label>

              <label>
                Гибкость расписания
                <select
                  value={settings.schedule_flexibility}
                  onChange={(event) => setSettings((current) => ({ ...current, schedule_flexibility: event.target.value }))}
                >
                  <option value="low">Низкая — переносить задачи только при необходимости</option>
                  <option value="medium">Средняя — можно переносить, сохраняя первоначальный план</option>
                  <option value="high">Высокая — можно свободно менять время задач</option>
                </select>
              </label>

              <label>
                Пожелания к планированию
                <textarea
                  maxLength={1000}
                  rows={4}
                  placeholder="Например: не ставить сложные задачи поздно вечером"
                  value={settings.planning_notes}
                  onChange={(event) => setSettings((current) => ({ ...current, planning_notes: event.target.value }))}
                />
              </label>

              <button
                className="primary-btn"
                type="submit"
                disabled={
                  settingsOwner !== user.username
                  || settingsStatus === 'loading'
                  || settingsStatus === 'saving'
                }
              >
                Сохранить настройки
              </button>
            </form>
          </section>
        ) : (
          <>
        <div className={`content-grid ${page === 'home' ? 'content-grid-home' : 'content-grid-single'}`}>
          {(page === 'home' || page === 'schedule' || page === 'calendar') && <section className="schedule-panel glass">
            <div className="section-head">
              <h2>{page === 'home' ? 'Расписание на сегодня' : page === 'calendar' ? 'Календарь месяца' : 'Расписание на неделю'}</h2>
              <span className={`save-status ${eventsStatus}`} role="status">
                {eventsStatus === 'loading' ? 'Загрузка…' : eventsStatus === 'saving' ? 'Сохранение…' : eventsStatus === 'saved' ? 'Сохранено' : 'Ошибка'}
              </span>
            </div>

            {page === 'home' ? (
              <div className="calendar-agenda home-agenda">
                <h3>{todayDate.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
                {todayBlocks.length === 0 && <p className="empty-events">На сегодня нет задач и событий.</p>}
                {todayBlocks.map((block) => (
                  <article key={`${block.isTask ? 'task' : block.isPlanned ? 'plan' : 'event'}-${block.id}`} className="schedule-item">
                    <div className="schedule-time">
                      <strong>{block.isTask ? block.start || 'Задача' : block.start}</strong>
                      <span>{block.isTask ? block.duration : block.end}</span>
                    </div>
                    <div className={`block ${categoryStyles[block.category]} ${block.isTask && block.done ? 'completed' : ''}`}>
                      <strong>{block.title}</strong>
                      <span>{block.isTask ? (block.done ? 'Задача выполнена' : 'Задача') : block.isPlanned ? 'План' : eventCategories[block.category]}</span>
                      <div className="event-actions">
                        {!block.isTask && !block.isPlanned && (
                          <button
                            type="button"
                            disabled={eventsOwner !== user.username || eventsStatus === 'loading' || eventsStatus === 'saving'}
                            onClick={() => void handleExcludeEventOnDate(block.id, todayKey)}
                          >
                            Убрать на этот день
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={block.isTask
                            ? scheduleOwner !== user.username || scheduleStatus !== 'saved'
                            : block.isPlanned
                              ? plannedBlocksOwner !== user.username
                              : eventsOwner !== user.username || eventsStatus === 'loading' || eventsStatus === 'saving'}
                          onClick={() => {
                            if (block.isTask) handleDeleteTask(block.id)
                            else if (block.isPlanned) void handleDeletePlannedBlock(block.id)
                            else void handleDeleteEvent(block.id)
                          }}
                        >
                          {block.isTask || block.isPlanned ? 'Удалить' : 'Удалить совсем'}
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : page === 'calendar' ? (
              <>
                <div className="calendar-toolbar">
                  <button
                    className="ghost-btn"
                    type="button"
                    aria-label="Предыдущий месяц"
                    onClick={() => {
                      const month = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
                      setCalendarMonth(month)
                      setCalendarDate(month)
                    }}
                  >
                    ←
                  </button>
                  <h3>{monthLabel}</h3>
                  <button
                    className="ghost-btn"
                    type="button"
                    aria-label="Следующий месяц"
                    onClick={() => {
                      const month = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
                      setCalendarMonth(month)
                      setCalendarDate(month)
                    }}
                  >
                    →
                  </button>
                </div>
                <div className="month-grid-scroll">
                  <div className="month-grid" role="grid" aria-label={`Календарь: ${monthLabel}`}>
                    {weekDays.map((day) => <span className="month-weekday" key={day}>{day}</span>)}
                    {monthDays.map((date) => {
                      const key = dateKey(date)
                      const dayBlocks = getBlocksForDate(date, events, plannedBlocks, tasks)
                      const excludedEvents = getExcludedEventsForDate(date, events)
                      const dayEntries = dayBlocks.map((block) => ({ kind: 'event', block }))
                      return (
                        <button
                          key={key}
                          type="button"
                          role="gridcell"
                          aria-pressed={key === dateKey(calendarDate)}
                          aria-label={`${date.toLocaleDateString('ru-RU')}, записей: ${dayBlocks.length}${excludedEvents.length > 0 ? `, отменено: ${excludedEvents.length}` : ''}`}
                          className={`month-day ${date.getMonth() !== calendarMonth.getMonth() ? 'outside-month' : ''} ${key === dateKey(calendarDate) ? 'selected' : ''} ${excludedEvents.length > 0 ? 'has-excluded' : ''}`}
                          onClick={() => {
                            setCalendarDate(date)
                            setCalendarDayOpen(true)
                          }}
                        >
                          <span className="month-day-number">{date.getDate()}</span>
                          <span className="month-day-events">
                            {dayEntries.slice(0, 2).map((entry) => (
                              <span className={`month-event ${categoryStyles[entry.block.category]}`} key={`${entry.block.isTask ? 'task' : entry.block.isPlanned ? 'plan' : 'event'}-${entry.block.id}`}>
                                {entry.block.start ? `${entry.block.start} ` : ''}{entry.block.title}
                              </span>
                            ))}
                            {dayEntries.length > 2 && <span className="month-more">+{dayEntries.length - 2} ещё</span>}
                            {excludedEvents.length > 0 && (
                              <span
                                className="month-excluded"
                                title={excludedEvents.map((item) => item.title).join(', ')}
                              >
                                Отменено: {excludedEvents.length}
                              </span>
                            )}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
                <p className="calendar-hint">Нажмите на дату, чтобы открыть список всех записей этого дня.</p>
              </>
            ) : (
              <div className="week-grid-scroll">
                <div className="week-grid">
                  {weekDates.map((date) => {
                    const dayBlocks = getBlocksForDate(date, events, plannedBlocks, tasks)
                    return (
                      <section className="week-day" key={dateKey(date)}>
                        <h3>
                          <button
                            className="week-day-open"
                            type="button"
                            aria-label={`Открыть ${date.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}, записей: ${dayBlocks.length}`}
                            onClick={() => {
                              setCalendarDate(date)
                              setCalendarDayOpen(true)
                            }}
                          >
                            <span className="week-day-name-full">{date.toLocaleDateString('ru-RU', { weekday: 'long' })}</span>
                            <span className="week-day-name-short">{date.toLocaleDateString('ru-RU', { weekday: 'short' })}</span>
                            <time dateTime={dateKey(date)}>
                              <span className="week-day-date-full">
                                {date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}
                              </span>
                              <span className="week-day-date-short">{date.getDate()}</span>
                            </time>
                            <span className="week-day-count">{dayBlocks.length}</span>
                          </button>
                        </h3>
                        {dayBlocks.length === 0 && (
                          <p className="week-empty">Нет задач и событий</p>
                        )}
                        {dayBlocks.map((block) => (
                          <article
                            key={`${block.isTask ? 'task' : block.isPlanned ? 'plan' : 'event'}-${block.id}`}
                            className={`week-event ${categoryStyles[block.category]} ${block.isTask && block.done ? 'completed' : ''}`}
                          >
                            <span className="week-event-time">
                              {block.isTask
                                ? `${block.start || 'Время не указано'} · ${block.duration}`
                                : `${block.start}–${block.end}`}
                            </span>
                            <strong>{block.title}</strong>
                            <span className="week-event-type">
                              {block.isTask ? (block.done ? 'Задача выполнена' : 'Задача') : block.isPlanned ? 'План' : eventCategories[block.category]}
                            </span>
                            <div className="event-actions">
                              {!block.isTask && !block.isPlanned && (
                                <button
                                  type="button"
                                  disabled={eventsOwner !== user.username || eventsStatus === 'loading' || eventsStatus === 'saving'}
                                  onClick={() => void handleExcludeEventOnDate(block.id, dateKey(date))}
                                >
                                  Убрать на этот день
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={block.isTask
                                  ? scheduleOwner !== user.username || scheduleStatus !== 'saved'
                                  : block.isPlanned
                                    ? plannedBlocksOwner !== user.username
                                    : eventsOwner !== user.username || eventsStatus === 'loading' || eventsStatus === 'saving'}
                                onClick={() => {
                                  if (block.isTask) handleDeleteTask(block.id)
                                  else if (block.isPlanned) void handleDeletePlannedBlock(block.id)
                                  else void handleDeleteEvent(block.id)
                                }}
                              >
                                {block.isTask || block.isPlanned ? 'Удалить' : 'Удалить совсем'}
                              </button>
                            </div>
                          </article>
                        ))}
                      </section>
                    )
                  })}
                </div>
              </div>
            )}

            {(eventsError || plannedBlocksError) && <p className="schedule-error" role="alert">{eventsError || plannedBlocksError}</p>}
          </section>}

          {page === 'home' && <aside className="assistant-panel glass">
            <div className="assistant-header">
              <div className="assistant-title">
                <span className="chip">AI</span>
                <h2>AI-агент</h2>
              </div>
              <div className="assistant-header-actions">
                <button
                  className="ghost-btn small"
                  type="button"
                  disabled={assistantLoading}
                  onClick={handleStartNewChat}
                >
                  Новый чат
                </button>
                <div className="bot-avatar">◌</div>
              </div>
            </div>

            <div className="chat-box" ref={chatBoxRef}>
              {assistantMessages.map((message, index) => (
                <div key={`${message.role}-${index}`} className={`chat-message ${message.role}`}>
                  <div className={`message ${message.role} ${message.role === 'assistant' ? 'strong' : ''}`}>
                    {message.content}
                  </div>
                  {message.proposals?.filter((proposal) => proposal.status === 'pending').length > 1 && (
                    <div className="proposal-batch-actions">
                      <button
                        className="primary-btn"
                        type="button"
                        onClick={() => void handleConfirmAllProposals(message.proposals)}
                      >
                        Подтвердить все
                      </button>
                    </div>
                  )}
                  {message.proposals?.map((proposal) => (
                    <div className="proposal-card" key={proposal.id}>
                      <p>{describeProposal(proposal, tasks, plannedBlocks, events)}</p>
                      {proposal.status === 'pending' && (
                        <div className="proposal-actions">
                          <button className="primary-btn" type="button" onClick={() => handleConfirmProposal(proposal)}>Подтвердить</button>
                          <button className="ghost-btn" type="button" onClick={() => handleDismissProposal(proposal.id)}>Отклонить</button>
                        </div>
                      )}
                      {proposal.status === 'applying' && <span className="proposal-status">Выполняю…</span>}
                      {proposal.status === 'done' && <span className="proposal-status success">Готово, сохранено</span>}
                      {proposal.status === 'dismissed' && <span className="proposal-status">Отклонено</span>}
                      {proposal.status === 'error' && <p className="schedule-error" role="alert">{proposal.error}</p>}
                    </div>
                  ))}
                </div>
              ))}
              {assistantLoading && <div className="message bot">Думаю…</div>}
            </div>

            <div className="quick-actions">
              {quickMentions.map((text) => (
                <button key={text} className="quick-btn" disabled={assistantLoading} onClick={() => void handleSendAssistantMessage(text)}>
                  {text}
                </button>
              ))}
            </div>

            {assistantError && <p className="schedule-error assistant-error" role="alert">{assistantError}</p>}
            {voiceInputError && <p className="schedule-error assistant-error" role="alert">{voiceInputError}</p>}
            {voiceInputActive && <p className="voice-input-status" role="status">Запись идёт. Нажмите на микрофон, чтобы распознать речь.</p>}
            {voiceInputProcessing && <p className="voice-input-status" role="status">Распознаю речь…</p>}
            <form className="input-row" onSubmit={(event) => {
              event.preventDefault()
              void handleSendAssistantMessage()
            }}>
              <input
                type="text"
                placeholder="Напишите сообщение..."
                value={assistantInput}
                maxLength={4000}
                disabled={assistantInputDisabled}
                onChange={(event) => setAssistantInput(event.target.value)}
              />
              <button
                className={`voice-btn${voiceInputActive ? ' listening' : ''}`}
                type="button"
                aria-label={voiceInputActive ? 'Остановить голосовой ввод' : 'Начать голосовой ввод'}
                aria-pressed={voiceInputActive}
                title={voiceInputActive ? 'Остановить запись и распознать речь' : 'Голосовой ввод на русском языке'}
                disabled={assistantInputDisabled || voiceInputProcessing}
                onClick={handleToggleVoiceInput}
              >
                🎙
              </button>
              <button className="send-btn" type="submit" disabled={assistantLoading || !assistantInput.trim()}>➤</button>
            </form>
          </aside>}
        </div>

        {page === 'analytics' && <div className="bottom-grid bottom-grid-single">
          {page === 'analytics' && <section className="metrics-panel analytics-panel glass">
            <div className="panel-header">
              <h3>Аналитика</h3>
            </div>

            <div className="stats">
              <div className="stat-box">
                <span>Всего задач</span>
                <strong>{taskStats.total}</strong>
              </div>
              <div className="stat-box">
                <span>Осталось выполнить</span>
                <strong>{taskStats.remaining}</strong>
              </div>
              <div className="stat-box">
                <span>Выполнено</span>
                <strong>{taskStats.completed}</strong>
              </div>
              <div className="stat-box">
                <span>Занято в расписании за неделю</span>
                <strong>
                  {scheduleDataReady
                    ? `${(weeklyCommitmentMinutes / 60).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ч`
                    : scheduleDataError ? 'Недоступно' : 'Загрузка…'}
                </strong>
              </div>
              <div className="stat-box">
                <span>Свободно за неделю</span>
                <strong>
                  {scheduleDataReady
                    ? `${weeklyFreeHours.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ч`
                    : scheduleDataError ? 'Недоступно' : 'Загрузка…'}
                </strong>
              </div>
            </div>

            {scheduleDataError && <p className="schedule-error" role="alert">{scheduleDataError}</p>}
            {analyticsError && <p className="schedule-error" role="alert">{analyticsError}</p>}
            <p className="analytics-note">
              Свободное время рассчитано по режиму сна, постоянным событиям и плану недели; дорога и незапланированные дела не учитываются.
            </p>

            <div className="sleep-analytics">
              <section className="sleep-entry">
                <div className="panel-header">
                  <h3>Записать сон</h3>
                  <span className={`save-status ${sleepLogsStatus}`} role="status">
                    {sleepLogsStatus === 'loading' ? 'Загрузка…' : sleepLogsStatus === 'saving' ? 'Сохранение…' : sleepLogsStatus === 'saved' ? 'Сохранено' : 'Ошибка'}
                  </span>
                </div>
                {sleepLogsError && <p className="schedule-error" role="alert">{sleepLogsError}</p>}
                <form className="sleep-form" onSubmit={handleSaveSleepLog}>
                  <label>
                    Дата
                    <input
                      type="date"
                      required
                      min={dateKey(moveDate(todayDate, -364))}
                      max={todayKey}
                      value={sleepLogDraft.date}
                      onChange={(event) => {
                        const date = event.target.value
                        const existingLog = sleepLogs.find((log) => log.date === date)
                        setSleepLogDraft({ date, hours: existingLog ? String(existingLog.hours) : '' })
                      }}
                    />
                  </label>
                  <label>
                    Сколько часов спали
                    <input
                      type="number"
                      required
                      min="0"
                      max="24"
                      step="0.5"
                      placeholder="Например, 7.5"
                      value={sleepLogDraft.hours}
                      onChange={(event) => setSleepLogDraft((current) => ({ ...current, hours: event.target.value }))}
                    />
                  </label>
                  <button
                    className="primary-btn"
                    type="submit"
                    disabled={sleepLogsOwner !== user.username || sleepLogsStatus === 'loading' || sleepLogsStatus === 'saving'}
                  >
                    Сохранить сон
                  </button>
                </form>
              </section>

              <section className="sleep-summary">
                <h3>Сон за последние 7 дней</h3>
                {averageSleepHours === null ? (
                  <p>Пока нет записей за эту неделю. Добавьте фактическое время сна, чтобы увидеть сравнение с вашим режимом.</p>
                ) : (
                  <>
                    <strong className="sleep-average">{averageSleepHours.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ч в среднем</strong>
                    <p>Данные рассчитаны из записей сна за последние 7 дней.</p>
                    <span className="save-status">Записей: {recentSleepLogs.length} из 7 дней</span>
                  </>
                )}
              </section>
            </div>
          </section>}
        </div>}

        {page === 'schedule' && scheduleEditorOpen && !scheduleCompleted && <section className="recurring-panel glass" ref={scheduleEditorRef}>
          <div className="panel-header">
            <h3>События недели</h3>
            <span className={`save-status ${eventsStatus}`} role="status">
              {eventsStatus === 'loading' ? 'Загрузка…' : eventsStatus === 'saving' ? 'Сохранение…' : eventsStatus === 'saved' ? 'Сохранено' : 'Ошибка'}
            </span>
          </div>
          <p className="empty-state">Добавьте школу, кружки, сон и подъём. Выберите дни, когда событие повторяется; режим сна и подъёма можно задать отдельно для каждого дня.</p>
          {eventsError && <p className="schedule-error" role="alert">{eventsError}</p>}
          {scheduleCompletionError && <p className="schedule-error" role="alert">{scheduleCompletionError}</p>}
          <form className="event-form" onSubmit={handleAddRecurringEvent}>
            <label>
              Название
              <input
                type="text"
                required
                maxLength={120}
                placeholder="Например, школа или сон"
                value={eventDraft.title}
                onChange={(event) => setEventDraft((current) => ({ ...current, title: event.target.value }))}
              />
            </label>
            <div className="settings-row">
              <label>
                Тип события
                <select
                  value={eventDraft.category}
                  onChange={(event) => setEventDraft((current) => ({ ...current, category: event.target.value }))}
                >
                  {Object.entries(eventCategories)
                    .filter(([category]) => category !== 'task')
                    .map(([category, label]) => (
                    <option key={category} value={category}>{label}</option>
                    ))}
                </select>
              </label>
              <label>
                Начало
                <input
                  type="time"
                  required
                  value={eventDraft.start}
                  onChange={(event) => setEventDraft((current) => ({ ...current, start: event.target.value }))}
                />
              </label>
              <label>
                Окончание
                <input
                  type="time"
                  required
                  value={eventDraft.end}
                  onChange={(event) => setEventDraft((current) => ({ ...current, end: event.target.value }))}
                />
              </label>
            </div>
            <fieldset className="weekday-picker">
              <legend>Повторять в дни</legend>
              <div className="day-switcher">
                {weekDays.map((day) => (
                  <button
                    className={`day-pill ${eventDraft.weekdays.includes(day) ? 'active' : ''}`}
                    type="button"
                    key={day}
                    aria-pressed={eventDraft.weekdays.includes(day)}
                    onClick={() => setEventDraft((current) => ({
                      ...current,
                      weekdays: current.weekdays.includes(day)
                        ? current.weekdays.filter((item) => item !== day)
                        : [...current.weekdays, day],
                    }))}
                  >
                    {day}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="event-form-actions">
              <button
                className="primary-btn"
                type="submit"
                disabled={
                  eventsOwner !== user.username
                  || eventsStatus === 'loading'
                  || eventsStatus === 'saving'
                }
              >
                Добавить событие
              </button>
            </div>
          </form>
          <div className="schedule-completion">
            {scheduleCompleted ? (
              <p className="schedule-completed-message" role="status">Расписание на неделю отмечено как готовое.</p>
            ) : (
              <button
                className="primary-btn"
                type="button"
                disabled={
                  eventsOwner !== user.username
                  || eventsStatus !== 'saved'
                  || scheduleCompletionOwner !== user.username
                  || scheduleCompletionSaving
                }
                onClick={() => setScheduleCompletionConfirmOpen(true)}
              >
                {scheduleCompletionSaving ? 'Сохраняем…' : 'Всё расписание на неделю готово'}
              </button>
            )}
          </div>
        </section>}

        {page === 'schedule' && <section className="planner-panel glass quick-task-panel">
          <div className="panel-header">
            <h3>Новая задача</h3>
            <span className={`save-status ${currentScheduleStatus}`} role="status">
              {currentScheduleStatus === 'loading' ? 'Загрузка…' : currentScheduleStatus === 'saving' ? 'Сохранение…' : currentScheduleStatus === 'saved' ? 'Сохранено' : 'Ошибка сохранения'}
            </span>
          </div>
          {scheduleError && scheduleErrorOwner === user.username && <p className="schedule-error" role="alert">{scheduleError}</p>}
          <form
            className="task-form quick-task-form"
            onSubmit={(event) => {
              event.preventDefault()
              handleAddTask(activeTaskDraft, setActiveTaskDraft)
            }}
          >
            <input
              type="text"
              value={activeTaskDraft.title}
              maxLength={200}
              required
              placeholder="Название задачи"
              onChange={(event) => setActiveTaskDraft((current) => ({ ...current, title: event.target.value }))}
            />

            <div className="input-row inline">
              <div className="duration-input">
                <input
                  type="number"
                  required
                  min="1"
                  max="1440"
                  step="1"
                  value={activeTaskDraft.duration}
                  onChange={(event) => setActiveTaskDraft((current) => ({ ...current, duration: event.target.value }))}
                />
                <span>мин</span>
              </div>
              <input
                type="date"
                required
                min={todayKey}
                value={activeTaskDraft.deadline_date}
                onChange={(event) => setActiveTaskDraft((current) => ({ ...current, deadline_date: event.target.value }))}
              />
            </div>
            <label className="task-time-input">
              Время начала (необязательно)
              <input
                type="time"
                value={activeTaskDraft.start_time}
                onChange={(event) => setActiveTaskDraft((current) => ({ ...current, start_time: event.target.value }))}
              />
            </label>

            <div className="task-actions">
              <button
                className="primary-btn"
                type="submit"
                disabled={scheduleOwner !== user.username || scheduleStatus === 'loading'}
              >
                Добавить
              </button>
            </div>
          </form>

          <div className="task-list-section">
            <h3>Список задач</h3>
            {tasks.length === 0 ? (
              <p className="empty-state">Пока нет задач. Добавь их выше.</p>
            ) : (
              <div className="task-list">
                {tasks.map((task) => (
                  <article className={`task-item ${task.done ? 'done' : ''}`} key={task.id}>
                    <div className="task-main">
                      <button
                        className="task-check"
                        type="button"
                        aria-label={task.done
                          ? `Вернуть задачу «${task.title}» в список невыполненных`
                          : task.started_at
                            ? `Завершить задачу «${task.title}» и записать фактическое время`
                            : `Отметить задачу «${task.title}» выполненной`}
                        disabled={taskTimePending === task.id}
                        onClick={() => handleToggleTask(task.id)}
                      >
                        {task.done ? '✓' : ''}
                      </button>
                      <div>
                        <strong>{task.title}</strong>
                        <small>
                          {task.duration} · дедлайн {task.deadline_date ? formatDateKey(task.deadline_date) : task.deadline}
                          {task.start_time ? ` · начало в ${task.start_time}` : ''}
                        </small>
                        {task.started_at && !task.done && (
                          <small className="task-time-status">В работе</small>
                        )}
                        {task.done && task.actual_duration_minutes != null && (
                          <small className="task-time-status">
                            Фактически {task.actual_duration_minutes} мин
                            {task.extra_time_minutes > 0 ? ` · потребовалось ещё ${task.extra_time_minutes} мин` : ''}
                          </small>
                        )}
                      </div>
                    </div>
                    <div className="task-list-actions">
                      {!task.done && (
                        task.started_at ? (
                          <>
                            <button
                              className="task-time-action"
                              type="button"
                              disabled={taskTimePending === task.id}
                              onClick={() => void handleTaskTimeAction(task.id, 'extend')}
                            >
                              Нужно ещё 15 минут
                            </button>
                            <button
                              className="task-time-action"
                              type="button"
                              disabled={taskTimePending === task.id}
                              onClick={() => void handleTaskTimeAction(task.id, 'finish')}
                            >
                              Закончил
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              className="task-time-action"
                              type="button"
                              disabled={taskTimePending === task.id}
                              onClick={() => void handleTaskTimeAction(task.id, 'start')}
                            >
                              Начал
                            </button>
                            <button
                              className="task-time-action"
                              type="button"
                              disabled={taskTimePending === task.id}
                              onClick={() => openManualTaskFinish(task)}
                            >
                              Закончил
                            </button>
                          </>
                        )
                      )}
                      {!task.done && (
                        <button
                          className="task-reschedule"
                          type="button"
                          onClick={() => openTaskReschedule(task.id)}
                        >
                          Перенести
                        </button>
                      )}
                      <button
                        className="task-delete"
                        type="button"
                        aria-label={`Удалить задачу «${task.title}»`}
                        onClick={() => handleDeleteTask(task.id)}
                      >
                        Удалить
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
            {taskTimeError && <p className="schedule-error" role="alert">{taskTimeError}</p>}
          </div>
        </section>}
          </>
        )}
      </main>
    </div>
  )
}

export default App
