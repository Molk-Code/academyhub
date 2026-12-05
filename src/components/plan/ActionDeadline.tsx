import { useState } from 'react'
import { doc, setDoc, serverTimestamp, deleteField, Timestamp } from 'firebase/firestore'
import { CalendarClock, X } from 'lucide-react'
import { db } from '@/lib/firebase'
import { useAuth } from '@/contexts/AuthContext'
import { deadlineInstant, deadlineCountdown, formatDeadline, DEFAULT_REMINDER_TIME } from '@/lib/planDeadline'
import type { DevelopmentPlan } from '@/types'

// Deadline for the Actions step, set by the student or a teacher. The student
// gets a push "Reminder from NOPRA" when it arrives; no date, no reminder.
export default function ActionDeadline({ plan, studentId, cohortId }: {
  plan: DevelopmentPlan | null
  studentId: string
  cohortId: string | null
}) {
  const { profile } = useAuth()
  const current = plan?.actionDeadline
  const [editing, setEditing] = useState(false)
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function startEditing() {
    setDate(current?.date ?? '')
    setTime(current?.time ?? '')
    setError('')
    setEditing(true)
  }

  async function write(actionDeadline: unknown) {
    if (!profile) return
    setSaving(true)
    setError('')
    try {
      await setDoc(doc(db, 'development_plans', studentId), {
        studentId,
        ...(plan ? {} : { cohortId, createdAt: serverTimestamp() }),
        actionDeadline,
        updatedAt: serverTimestamp(),
      }, { merge: true })
      setEditing(false)
    } catch {
      setError("Couldn't save. Check your connection and try again.")
    } finally {
      setSaving(false)
    }
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    // An empty date clears the deadline: no date, no reminder
    if (!date) { write(deleteField()); return }
    write({
      at: Timestamp.fromDate(deadlineInstant(date, time || null)),
      date,
      time: time || null,
      setBy: { uid: profile.uid, name: profile.displayName },
    })
  }

  if (editing) {
    return (
      <form onSubmit={save} className="rounded-xl border border-white/10 bg-zinc-800/40 p-3 space-y-3">
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            Deadline date
            <input type="date" value={date} onChange={e => setDate(e.target.value)} className="input text-sm py-1.5" autoFocus />
          </label>
          <label className="flex flex-col gap-1 text-xs text-zinc-400">
            Time (optional)
            <input type="time" value={time} onChange={e => setTime(e.target.value)} disabled={!date} className="input text-sm py-1.5 disabled:opacity-50" />
          </label>
        </div>
        <p className="text-xs text-zinc-400">
          A push reminder goes out when the deadline arrives{time ? '' : `, at ${DEFAULT_REMINDER_TIME} if you leave the time empty`}. It shows on the dashboard from a week before.
        </p>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving} className="btn-primary py-1.5 px-3 text-sm disabled:opacity-50">
            {saving ? 'Saving…' : 'Save deadline'}
          </button>
          <button type="button" onClick={() => setEditing(false)} className="btn-secondary py-1.5 px-3 text-sm">Cancel</button>
        </div>
      </form>
    )
  }

  if (!current) {
    return (
      <button onClick={startEditing} className="flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white transition-colors">
        <CalendarClock className="w-4 h-4" aria-hidden="true" /> Set a deadline
      </button>
    )
  }

  const countdown = deadlineCountdown(current)
  return (
    <div className="flex items-center gap-3 rounded-xl border border-orange-800/50 bg-orange-950/30 px-3 py-2">
      <CalendarClock className="w-4 h-4 text-orange-300 flex-shrink-0" aria-hidden="true" />
      <button onClick={startEditing} className="flex-1 min-w-0 text-left">
        <span className="block text-sm font-semibold text-zinc-100">Deadline {formatDeadline(current)}</span>
        <span className="block text-xs text-zinc-400">
          {countdown} · set by {current.setBy?.uid === profile?.uid ? 'you' : current.setBy?.name}
        </span>
      </button>
      <button
        onClick={() => write(deleteField())}
        disabled={saving}
        aria-label="Remove the deadline"
        className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors disabled:opacity-50"
      >
        <X className="w-4 h-4" />
      </button>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </div>
  )
}
