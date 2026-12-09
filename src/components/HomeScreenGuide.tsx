import { useEffect, useState } from 'react'
import { Share, SquarePlus, MoreVertical, Download, Smartphone, X } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { usePwaInstall } from '@/hooks/usePwaInstall'

// First login on a phone or tablet: how to add CineForge to the home screen.
// Shown once per device and account; never in the installed app or on desktop.
const seenKey = (uid: string) => `homeScreenGuide.seen.${uid}`

type Platform = 'ios-safari' | 'ios-other' | 'android' | null

function detectPlatform(): Platform {
  const ua = navigator.userAgent
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1
  if (/iphone|ipad|ipod/i.test(ua) || iPadOS) {
    return /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? 'ios-other' : 'ios-safari'
  }
  if (/android/i.test(ua)) return 'android'
  return null
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export default function HomeScreenGuide({ hold = false }: { hold?: boolean }) {
  const { profile } = useAuth()
  const { canInstall, install } = usePwaInstall()
  const [platform, setPlatform] = useState<Platform>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!profile?.uid || hold || isStandalone()) return
    const p = detectPlatform()
    if (!p) return
    try { if (localStorage.getItem(seenKey(profile.uid))) return } catch { return }
    setPlatform(p)
    const t = setTimeout(() => setOpen(true), 800)
    return () => clearTimeout(t)
  }, [profile?.uid, hold])

  function close() {
    setOpen(false)
    try { if (profile?.uid) localStorage.setItem(seenKey(profile.uid), '1') } catch {}
  }

  async function installNow() {
    await install()
    close()
  }

  if (!open || !platform) return null

  const steps: { icon: typeof Share; text: React.ReactNode }[] =
    platform === 'android'
      ? [
          { icon: MoreVertical, text: <>Tap the <strong className="text-zinc-100">⋮ menu</strong> in the top right corner of Chrome</> },
          { icon: Download, text: <>Choose <strong className="text-zinc-100">Add to Home screen</strong> or <strong className="text-zinc-100">Install app</strong></> },
          { icon: Smartphone, text: <>Confirm, then open CineForge from your home screen</> },
        ]
      : [
          { icon: Share, text: platform === 'ios-safari'
              ? <>Tap the <strong className="text-zinc-100">Share</strong> button at the bottom of Safari</>
              : <>Tap the <strong className="text-zinc-100">Share</strong> button next to the address bar</> },
          { icon: SquarePlus, text: <>Scroll down and tap <strong className="text-zinc-100">Add to Home Screen</strong></> },
          { icon: Smartphone, text: <>Tap <strong className="text-zinc-100">Add</strong>, then open CineForge from your home screen</> },
        ]

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="hsg-title">
      <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-white/10 bg-zinc-900 p-5 shadow-2xl" style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="hsg-title" className="text-lg font-bold text-zinc-100">Add CineForge to your home screen</h2>
            <p className="mt-1 text-sm text-zinc-400">It opens like an app, full screen, and lets you get push notifications for lessons, bookings and deadlines.</p>
          </div>
          <button onClick={close} aria-label="Close" className="touch-target -mr-2 -mt-1 p-2 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-white/10 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {platform === 'android' && canInstall ? (
          <button onClick={installNow} className="mt-5 w-full flex items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-semibold text-white hover:bg-brand-500 transition-colors">
            <Download className="w-4 h-4" aria-hidden="true" />
            Add to Home screen
          </button>
        ) : (
          <ol className="mt-5 space-y-3">
            {steps.map(({ icon: Icon, text }, i) => (
              <li key={i} className="flex items-center gap-3 text-sm text-zinc-300">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </span>
                <span><span className="sr-only">Step {i + 1}: </span>{text}</span>
              </li>
            ))}
          </ol>
        )}
        {platform === 'ios-safari' && (
          <p className="mt-4 text-xs text-zinc-500">On iPhone, push notifications only work from the home screen app.</p>
        )}

        <button onClick={close} className="mt-5 w-full rounded-xl border border-white/10 py-2.5 text-sm font-medium text-zinc-300 hover:bg-white/5 transition-colors">
          {platform === 'android' && canInstall ? 'Not now' : 'Got it'}
        </button>
      </div>
    </div>
  )
}
