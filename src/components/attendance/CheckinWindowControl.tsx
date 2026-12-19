import { useEffect, useState } from 'react'
import { doc, updateDoc, deleteField, Timestamp } from 'firebase/firestore'
import { Nfc } from 'lucide-react'
import { db } from '@/lib/firebase'
import { useAuth } from '@/contexts/AuthContext'
import { useDocument } from '@/hooks/useFirestore'
import { useFeature } from '@/hooks/useFeature'
import type { LessonDoc } from '@/types'

// Teacher/admin: open or close the lesson's check-in window for NFC tags
// (lessons/{id}.checkinWindow). NFC taps are accepted only while it's open;
// the QR code keeps working on its own rotating token.
export default function CheckinWindowControl({ lessonId }: { lessonId: string }) {
  const { profile } = useAuth()
  const enabled = useFeature('checkin_devices')
  const { data: lesson } = useDocument<LessonDoc>('lessons', lessonId)
  const [minutes, setMinutes] = useState(30)
  const [busy, setBusy] = useState(false)
  const [, setTick] = useState(0)

  // Re-render every 15 s for the minutes left
  useEffect(() => {
    const t = setInterval(() => setTick(n => n + 1), 15_000)
    return () => clearInterval(t)
  }, [])

  if (!enabled) return null
  const w = lesson?.checkinWindow
  const now = Date.now()
  const open = !!w && w.opensAt.toMillis() <= now && now <= w.closesAt.toMillis()
  const minsLeft = open ? Math.max(1, Math.ceil((w!.closesAt.toMillis() - now) / 60_000)) : 0

  async function openWindow() {
    if (!profile) return
    setBusy(true)
    try {
      await updateDoc(doc(db, 'lessons', lessonId), {
        checkinWindow: {
          opensAt: Timestamp.now(),
          closesAt: Timestamp.fromMillis(Date.now() + minutes * 60_000),
          openedBy: { uid: profile.uid, name: profile.displayName ?? 'Teacher' },
        },
      })
    } finally { setBusy(false) }
  }

  async function closeWindow() {
    setBusy(true)
    try { await updateDoc(doc(db, 'lessons', lessonId), { checkinWindow: deleteField() }) } finally { setBusy(false) }
  }

  return (
    <div className="rounded-xl border border-white/10 bg-zinc-950/60 px-4 py-3">
      <div className="flex items-center gap-2">
        <Nfc className="w-4 h-4 text-orange-400 flex-shrink-0" aria-hidden="true" />
        <p className="text-sm font-semibold text-zinc-200 flex-1">NFC check-in</p>
        {open && <span className="text-xs font-semibold text-emerald-400">Open · {minsLeft} min left</span>}
      </div>
      {open ? (
        <div className="mt-2 flex items-center gap-2">
          <p className="text-xs text-zinc-500 flex-1">Students tap the tag on your table to check in.</p>
          <button onClick={closeWindow} disabled={busy} className="btn-secondary py-1.5 px-3 text-xs">Close</button>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-2">
          <label className="text-xs text-zinc-500 flex items-center gap-1.5 flex-1">
            Open for
            <select value={minutes} onChange={e => setMinutes(Number(e.target.value))} className="input py-1 px-2 text-xs w-auto">
              {[5, 10, 15, 20, 30, 45, 60].map(m => <option key={m} value={m}>{m} min</option>)}
            </select>
          </label>
          <button onClick={openWindow} disabled={busy || !lesson} className="btn-primary py-1.5 px-3 text-xs">Open check-in</button>
        </div>
      )}
    </div>
  )
}
