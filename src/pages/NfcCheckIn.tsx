import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { httpsCallable } from 'firebase/functions'
import { format } from 'date-fns'
import { CheckCircle2, Clock, CalendarX2, ShieldAlert, Nfc, QrCode, RotateCcw } from 'lucide-react'
import { functions } from '@/lib/firebase'
import { useAuth } from '@/contexts/AuthContext'
import type { NfcCheckInResult, NfcResultCode } from '@/types'
import firePng from '@/assets/fire.png'

// /checkin/nfc — opened by tapping an NFC check-in tag. Works in plain Safari or
// Chrome as well as the installed app: signed out, it goes to the login and
// comes back to this same URL with the tag's query string intact.

const PARAMS = ['tag', 't', 'u', 'n', 'p', 'c'] as const

const MESSAGES: Record<Exclude<NfcResultCode, 'ok'>, { title: string; body: string; icon: typeof Clock; fallback?: boolean; tapAgain?: boolean }> = {
  already_checked_in: { title: 'Already checked in', body: 'You are already checked in to this lesson. Nothing more to do.', icon: CheckCircle2 },
  window_closed: { title: 'Check-in isn\'t open', body: 'Your teacher hasn\'t opened check-in for this lesson, or it has closed. Ask them to open it, then tap the tag again.', icon: Clock, fallback: true, tapAgain: true },
  no_lesson: { title: 'No lesson right now', body: 'We couldn\'t find a lesson for your class with check-in open right now. If you are in the right room, ask your teacher, then tap the tag again.', icon: CalendarX2, fallback: true, tapAgain: true },
  replayed: { title: 'Tap the tag again', body: 'This link has already been used. Each tap makes a new one, so hold your phone to the tag again. Opening an old link or a copied link won\'t work.', icon: RotateCcw, fallback: true, tapAgain: true },
  invalid_tag: { title: 'Tag not recognised', body: 'This tag isn\'t set up for check-in, or it has been turned off. Tell your teacher.', icon: ShieldAlert, fallback: true },
  not_allowed: { title: 'Check-in not available', body: 'This tag can\'t check you in. It may be for another class, or NFC check-in isn\'t enabled for your school.', icon: ShieldAlert, fallback: true },
}

export default function NfcCheckIn() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const [result, setResult] = useState<NfcCheckInResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (loading || !user || started.current) return
    started.current = true
    const q = new URLSearchParams(location.search)
    const input: Record<string, string> = {}
    for (const k of PARAMS) { const v = q.get(k); if (v) input[k] = v }
    httpsCallable<Record<string, string>, NfcCheckInResult>(functions, 'nfcCheckIn')(input)
      .then(r => setResult(r.data))
      .catch((e: { code?: string; message?: string }) => setError(
        e?.code === 'functions/resource-exhausted' ? 'Too many attempts. Wait a minute and tap the tag again.' : 'Check-in failed. Check your connection and tap the tag again.',
      ))
  }, [loading, user, location.search])

  if (!loading && !user) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />
  }

  const msg = result && result.result !== 'ok' ? MESSAGES[result.result] : null
  const when = result?.startTime
    ? `${format(new Date(result.startTime), 'EEEE d MMM · HH:mm')}${result.endTime ? `–${format(new Date(result.endTime), 'HH:mm')}` : ''}`
    : null

  return (
    <div className="min-h-dvh flex flex-col bg-zinc-950 text-zinc-100" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <header className="flex items-center gap-2 px-5 py-4">
        <img src={firePng} alt="" className="w-7 h-7 object-contain" />
        <span className="text-sm font-semibold text-zinc-300">Check-in</span>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-5 pb-10">
        <div className="w-full max-w-sm text-center" aria-live="polite">
          {!result && !error && (
            <div className="flex flex-col items-center gap-5">
              <div className="relative w-20 h-20 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-2 border-white/10 border-t-[#f97316] animate-spin" />
                <Nfc className="w-8 h-8 text-[#f97316]" aria-hidden="true" />
              </div>
              <p className="text-lg font-semibold">Verifying tag</p>
            </div>
          )}

          {result?.result === 'ok' && (
            <div className="flex flex-col items-center gap-3">
              <CheckCircle2 className="w-20 h-20 text-emerald-400" aria-hidden="true" />
              <h1 className="text-2xl font-bold">You're checked in</h1>
              {result.lessonTitle && <p className="text-base text-zinc-200">{result.lessonTitle}</p>}
              {when && <p className="text-sm text-zinc-400">{when}</p>}
              {!!result.pointsAwarded && (
                <p className="mt-1 inline-flex items-center rounded-full bg-[#f97316]/15 px-3 py-1 text-sm font-semibold text-[#fdba74]">
                  +{result.pointsAwarded} points
                </p>
              )}
              <Link to="/" className="mt-6 w-full rounded-xl bg-[#f97316] py-3.5 text-base font-semibold text-white hover:bg-orange-500 transition-colors">
                Open CineForge
              </Link>
            </div>
          )}

          {msg && (
            <div className="flex flex-col items-center gap-3">
              <msg.icon className={`w-16 h-16 ${result?.result === 'already_checked_in' ? 'text-emerald-400' : 'text-[#f97316]'}`} aria-hidden="true" />
              <h1 className="text-xl font-bold">{msg.title}</h1>
              {result?.lessonTitle && <p className="text-sm text-zinc-300">{result.lessonTitle}{when ? ` · ${when}` : ''}</p>}
              <p className="text-sm text-zinc-400 leading-relaxed">{msg.body}</p>
              {msg.fallback && (
                <Link to="/checkin" className="mt-4 w-full flex items-center justify-center gap-2 rounded-xl border border-white/15 py-3 text-sm font-semibold text-zinc-100 hover:bg-white/5 transition-colors">
                  <QrCode className="w-4 h-4" aria-hidden="true" /> Scan the QR code instead
                </Link>
              )}
              <Link to="/" className={`${msg.fallback ? 'mt-2' : 'mt-6'} w-full rounded-xl bg-[#f97316] py-3 text-sm font-semibold text-white hover:bg-orange-500 transition-colors`}>
                Open CineForge
              </Link>
            </div>
          )}

          {error && (
            <div className="flex flex-col items-center gap-3">
              <ShieldAlert className="w-16 h-16 text-rose-400" aria-hidden="true" />
              <h1 className="text-xl font-bold">Check-in failed</h1>
              <p className="text-sm text-zinc-400">{error}</p>
              <Link to="/checkin" className="mt-4 w-full flex items-center justify-center gap-2 rounded-xl border border-white/15 py-3 text-sm font-semibold text-zinc-100 hover:bg-white/5 transition-colors">
                <QrCode className="w-4 h-4" aria-hidden="true" /> Scan the QR code instead
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
