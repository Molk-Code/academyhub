import { useEffect, useState } from 'react'
import { doc, setDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import type { DevelopmentPlan } from '@/types'

// The plan's headline, editable by the student and their teachers. Saves on
// blur or Enter; Escape puts back what was saved.
export default function PlanTitle({ plan, studentId, cohortId }: {
  plan: DevelopmentPlan | null
  studentId: string
  cohortId: string | null
}) {
  const saved = plan?.title ?? ''
  const [draft, setDraft] = useState(saved)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  useEffect(() => { setDraft(saved) }, [saved])

  async function save() {
    const title = draft.trim()
    if (title === saved) return
    setStatus('saving')
    try {
      await setDoc(doc(db, 'development_plans', studentId), {
        studentId,
        ...(plan ? {} : { cohortId, createdAt: serverTimestamp() }),
        title,
        updatedAt: serverTimestamp(),
      }, { merge: true })
      setStatus('saved')
      setTimeout(() => setStatus('idle'), 2000)
    } catch {
      setStatus('error')
    }
  }

  return (
    <div className="space-y-1">
      <label htmlFor="plan-title" className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Plan headline</label>
      <input
        id="plan-title"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') setDraft(saved)
        }}
        maxLength={120}
        placeholder="What's the theme for this plan?"
        className="input w-full text-base font-semibold"
      />
      <p aria-live="polite" className={`text-xs min-h-[1rem] ${status === 'error' ? 'text-red-400' : status === 'saved' ? 'text-emerald-500' : 'text-zinc-500'}`}>
        {status === 'saving' ? 'Saving…' : status === 'saved' ? '✓ Saved' : status === 'error' ? "Couldn't save. Check your connection and try again." : ''}
      </p>
    </div>
  )
}
