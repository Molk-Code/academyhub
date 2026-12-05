import { Link } from 'react-router-dom'
import { CalendarClock, ChevronRight } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useDocument } from '@/hooks/useFirestore'
import { deadlineThisWeek, deadlineCountdown, formatDeadline } from '@/lib/planDeadline'
import type { DevelopmentPlan } from '@/types'

// Student dashboard: the NOPRA Actions deadline, from a week before through the day
export default function PlanDeadlineCard() {
  const { profile } = useAuth()
  const { data: plan } = useDocument<DevelopmentPlan>('development_plans', profile?.uid)
  const deadline = plan?.actionDeadline
  if (!deadlineThisWeek(deadline)) return null
  const today = deadlineCountdown(deadline) === 'Today'
  const firstAction = plan?.action?.split('\n').map(l => l.trim()).find(Boolean)

  return (
    <Link
      to="/my-plan?tab=plan&step=action"
      className={`flex items-center gap-3 rounded-2xl border p-4 transition-colors ${
        today ? 'border-orange-500/50 bg-orange-500/10 hover:bg-orange-500/15' : 'border-white/10 bg-zinc-900 hover:bg-zinc-800'
      }`}
    >
      <CalendarClock className="w-5 h-5 text-orange-300 flex-shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-orange-300">
          NOPRA deadline · {deadlineCountdown(deadline)}
        </p>
        <p className="text-sm font-semibold text-zinc-100 truncate">{plan?.title || firstAction || 'Your Actions'}</p>
        <p className="text-xs text-zinc-400">{formatDeadline(deadline)}</p>
      </div>
      <ChevronRight className="w-4 h-4 text-zinc-400 flex-shrink-0" aria-hidden="true" />
    </Link>
  )
}
