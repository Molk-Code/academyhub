import { useState, useEffect, useCallback, useMemo, Suspense } from 'react'
import { NavLink, Outlet, useNavigate, useLocation, Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  LayoutDashboard, Calendar, BookOpen,
  Trophy, LogOut, ArrowLeft, QrCode, ClipboardList, DoorOpen,
  MessageSquare, Clapperboard, Film, FolderOpen, Menu, X, ListChecks, User, ChevronDown, CalendarRange, Package, MoreHorizontal,
  Car, UtensilsCrossed, RefreshCw, ArrowDown, ClipboardCheck, Bug, UserRound, Drama,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useSchool } from '@/contexts/SchoolContext'
import { useFeature } from '@/hooks/useFeature'
import { useDocument, useCollection, where } from '@/hooks/useFirestore'
import { doc, updateDoc, writeBatch, serverTimestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import type { NotificationDoc } from '@/types'
import { cn } from '@/lib/utils'
import Avatar from '@/components/common/Avatar'
import { useChatUnreadCount } from '@/hooks/useChatUnread'
import { usePullToRefresh } from '@/hooks/usePullToRefresh'
import { useBookingBadge } from '@/hooks/useBookingBadge'
import { useCalendarInviteBadge } from '@/hooks/useCalendarInviteBadge'
import type { Feature, ModuleId } from '@/lib/features'
import { useModuleGate } from '@/hooks/useModules'
import { useAppBadge } from '@/hooks/useAppBadge'
import { usePwaInstall } from '@/hooks/usePwaInstall'
import firePng from '@/assets/fire.png'
import { Download, ExternalLink } from 'lucide-react'
import CompleteProfileGate from '@/components/CompleteProfileGate'
import WelcomeModal from '@/components/WelcomeModal'
import NotificationPermissionBanner from '@/components/NotificationPermissionBanner'
import HomeScreenGuide from '@/components/HomeScreenGuide'
import OfflineBanner from '@/components/OfflineBanner'
import NotificationInbox from '@/components/NotificationInbox'
import BugReportButton from '@/components/BugReportButton'
import InstallPrompt from '@/components/InstallPrompt'
import { useContractsToSign } from '@/components/dashboard/ContractsToSign'
import { useCohorts } from '@/lib/queries'

interface NavItem {
  to: string
  icon: React.ComponentType<{ className?: string }>
  label: string
  showUnread?: boolean
  showBooking?: boolean
  showCalendarBadge?: boolean
  featureId?: string
  tierFeature?: Feature
  /** Module-owned screen that had no feature gate: hidden only for schools with explicit modules */
  module?: ModuleId
  end?: boolean
}

const PRIMARY_NAV: NavItem[] = [
  { to: '/dashboard',   icon: LayoutDashboard, label: 'Dashboard',   featureId: 'dashboard'                                                        },
  { to: '/checkin',     icon: QrCode,          label: 'Check In',    featureId: 'checkin',                                  module: 'academy'          },
  { to: '/calendar',    icon: Calendar,        label: 'Calendar',    featureId: 'calendar',    showCalendarBadge: true, tierFeature: 'calendar'    },
  { to: '/my-plan',     icon: ListChecks,      label: 'To-Do List',  featureId: 'myPlan',                               tierFeature: 'development_plan' },
  { to: '/chat',        icon: MessageSquare,   label: 'Chat',        featureId: 'chat',        showUnread: true,        tierFeature: 'chat'        },
  { to: '/assignments', icon: ClipboardList,   label: 'Assignments', featureId: 'assignments',                          tierFeature: 'assignments' },
  { to: '/resources',   icon: FolderOpen,      label: 'Resources',   featureId: 'resources',                            tierFeature: 'resources'   },
  { to: '/guide',       icon: BookOpen,        label: 'School Guide', featureId: 'guide',                                tierFeature: 'faq'         },
  { to: '/bug-reports', icon: Bug,             label: 'Bug Reports', featureId: 'bugReports'                                                       },
]

function SidebarGroup({ label, icon: Icon, defaultOpen = false, children }: {
  label: string
  icon: React.ComponentType<{ className?: string }>
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const key = `sidebar-group-${label.toLowerCase()}`
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(key) !== null ? localStorage.getItem(key) === 'true' : defaultOpen } catch { return defaultOpen }
  })
  function toggle() {
    const next = !open
    setOpen(next)
    try { localStorage.setItem(key, String(next)) } catch {}
  }
  return (
    <>
      <button
        onClick={toggle}
        aria-expanded={open}
        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-zinc-400 hover:bg-white/5 hover:text-zinc-100 transition-all"
      >
        <Icon className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
        <span className="flex-1 text-left">{label}</span>
        <ChevronDown aria-hidden="true" className={cn('w-4 h-4 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="ml-3 pl-3 border-l border-white/8 space-y-0.5">
          {children}
        </div>
      )}
    </>
  )
}

function StudentContentSkeleton() {
  return (
    <div className="p-8">
      <div className="h-8 w-48 bg-white/10 rounded-xl animate-pulse mb-2" />
      <div className="h-4 w-64 bg-white/5 rounded animate-pulse mb-8" />
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="h-16 bg-white/5 rounded-xl mb-3 animate-pulse" />
      ))}
    </div>
  )
}

export default function StudentLayout() {
  const { profile, role, roles, signOut, previewCohortId, setPreviewCohortId } = useAuth()
  const { shortName } = useSchool()
  const canProduction   = useFeature('production')
  const canEquipment    = useFeature('equipment')
  const canBooking      = useFeature('booking')
  const canVehicles     = useFeature('vehicles')
  const canFoodBox      = useFeature('food_box')
  const canResources    = useFeature('resources')
  const canPrizes       = useFeature('prizes')
  const canVideoLab     = useFeature('video_lab')
  const canCalendar     = useFeature('calendar')
  const canChat         = useFeature('chat')
  const canAssignments  = useFeature('assignments')
  const canSemester     = useFeature('semester')
  const canDevPlan      = useFeature('development_plan')
  const canFaq          = useFeature('faq')
  const videoLabSchool  = canVideoLab

  // Screens with no feature gate before modules: hidden only for schools with explicit modules
  const academyGate = useModuleGate('academy')
  const rentalGate   = useModuleGate('rental_inventory')
  const bookingsGate = academyGate || rentalGate
  const tierFeatureMap: Record<string, boolean> = {
    calendar: canCalendar,
    development_plan: canDevPlan,
    semester: canSemester,
    chat: canChat,
    assignments: canAssignments,
    resources: canResources,
    faq: canFaq,
  }
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [drawerOpen,    setDrawerOpen]    = useState(false)
  const { mainRef, indicatorRef: pullIndicatorRef } = usePullToRefresh(
    () => window.location.reload(),
  )
  const isChatPage     = pathname.endsWith('/chat')
  const isVideoPage    = /\/videos\/[^/]+$/.test(pathname)
  const isFullPage     = pathname === '/booking/equipment'
  const isGuidePage    = pathname.endsWith('/guide')
  const isAdminPreview = role === 'admin' || roles.includes('admin')

  // Preview class switcher — lets an admin browsing student routes pick which
  // class they're previewing as, right from the banner. Without a class
  // selected, cohort-scoped data (like synced Outlook events) falls back to
  // showing everything across every class, which isn't what a real student
  // would ever see — so default to the first class the moment we land here.
  const { data: previewCohorts } = useCohorts({ enabled: isAdminPreview })
  useEffect(() => {
    if (isAdminPreview && !previewCohortId && previewCohorts.length > 0) {
      setPreviewCohortId(previewCohorts[0].id)
    }
  }, [isAdminPreview, previewCohortId, previewCohorts, setPreviewCohortId])
  const { data: navVis, loading: navVisLoading } = useDocument<{ id: string; student: Record<string, boolean>; customLinks?: { id: string; label: string; url: string; roles: string[] }[] }>('settings', 'nav_visibility')

  const chatUnread     = useChatUnreadCount()
  const bookingBadge   = useBookingBadge()
  const calendarBadge  = useCalendarInviteBadge()
  const showChat     = navVis?.student?.chat     !== false
  const showBooking  = navVis?.student?.booking  !== false
  const showCalendar = navVis?.student?.calendar !== false
  const totalBadge   = (showChat ? chatUnread : 0) + (showBooking ? bookingBadge : 0) + (showCalendar ? calendarBadge : 0)
  // Bottom bar (5 tabs at most): gear gets its own tab where equipment is booked;
  // in an academy that tab takes Calendar's place, and Calendar's badge moves to More
  const gearTab = rentalGate && canEquipment && navVis?.student?.['equipment'] !== false && navVis?.student?.['myBookings'] !== false
  const showCalendarTab = navVis?.student?.['calendar'] !== false && !(academyGate && gearTab)
  const moreBadge = !showCalendarTab && showCalendar ? calendarBadge : 0
  const contractsToSign = useContractsToSign().length
  useAppBadge(totalBadge)
  const { canInstall, install } = usePwaInstall()
  const { data: schoolDoc } = useDocument<{ id: string; name?: string }>('settings', 'school')
  const schoolName = schoolDoc?.name ?? ''

  // Level-up notifications
  const { data: levelUpNotifs } = useCollection<NotificationDoc>(
    'notifications',
    profile?.uid
      ? [where('uid', '==', profile.uid), where('type', '==', 'level_up'), where('isRead', '==', false)]
      : [],
    !!profile?.uid,
  )
  const [congratsLevel, setCongratsLevel] = useState<string | null>(null)

  useEffect(() => {
    if (levelUpNotifs && levelUpNotifs.length > 0) {
      // Show the most recently earned level (highest pointsRequired would be ideal, but we just show the newest)
      const newest = [...levelUpNotifs].sort((a, b) =>
        (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      )[0]
      setCongratsLevel(newest.levelName ?? newest.title)
    }
  }, [levelUpNotifs?.length])

  const dismissCongrats = useCallback(async () => {
    setCongratsLevel(null)
    if (!levelUpNotifs?.length) return
    const batch = writeBatch(db)
    for (const n of levelUpNotifs) {
      batch.update(doc(db, 'notifications', n.id), { isRead: true })
    }
    await batch.commit()
  }, [levelUpNotifs])

  const primaryNav = useMemo(
    () => PRIMARY_NAV.filter(item => {
      if (item.featureId && navVis?.student?.[item.featureId] === false) return false
      if (item.tierFeature && tierFeatureMap[item.tierFeature] === false) return false
      if (item.module && !academyGate && item.module === 'academy') return false
      return true
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [navVis, canCalendar, canChat, canAssignments, canSemester, canDevPlan, canResources, canFaq],
  )

  const videoLabEnabled = videoLabSchool && navVis?.student?.['videoLab'] !== false

  useEffect(() => {
    setDrawerOpen(false)
    mainRef.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname])


  async function handleSignOut() {
    await signOut()
    navigate('/login')
  }

  function NavItem({ to, icon: Icon, label, showUnread: su, showBooking: sb, showCalendarBadge: sc, end, onNavigate }: NavItem & { onNavigate?: () => void }) {
    return (
      <NavLink
        to={to}
        end={end}
        onClick={onNavigate}
        className={({ isActive }) =>
          cn(
            'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all',
            isActive ? 'bg-brand-500/15 text-brand-400' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100',
          )
        }
      >
        {({ isActive }) => (
          <>
            <Icon className={cn('w-5 h-5 flex-shrink-0', isActive ? 'text-brand-400' : 'text-zinc-500')} />
            <span className="flex-1">{label}</span>
            {su && chatUnread > 0 && (
              <span className="min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-brand-600 text-white text-[11px] font-bold px-1 leading-none">{chatUnread}</span>
            )}
            {sb && bookingBadge > 0 && (
              <span className="min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-rose-500 text-white text-[11px] font-bold px-1 leading-none">{bookingBadge}</span>
            )}
            {sc && calendarBadge > 0 && (
              <span className="min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-brand-600 text-white text-[11px] font-bold px-1 leading-none">{calendarBadge}</span>
            )}
          </>
        )}
      </NavLink>
    )
  }

  function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
    // Every visibility check below defaults to "shown" when nav_visibility
    // hasn't loaded yet (`!== false` on an undefined value is true) — so
    // without this guard, items an admin hid for students render fully
    // visible and clickable for a brief moment on every page load/refresh,
    // until the settings doc arrives. Render nothing until it's known.
    if (navVisLoading) return null
    const vis = navVis?.student
    return (
      <>
        {primaryNav.filter(item => item.to !== '/bug-reports').map(item => <NavItem key={item.to} {...item} onNavigate={onNavigate} />)}

        {/* Subjects — standalone, always visible */}
        {academyGate && vis?.['subjects'] !== false && <NavItem to="/subjects" icon={BookOpen} label="Subjects" onNavigate={onNavigate} />}
        {academyGate && vis?.['guestTeacherList'] !== false && <NavItem to="/guest-teachers" icon={UserRound} label="Guest Teachers" onNavigate={onNavigate} />}
        {academyGate && vis?.['actors'] !== false && <NavItem to="/actors" icon={Drama} label="Actors Library" onNavigate={onNavigate} />}

        {/* Create group — only render if at least one item is visible */}
        {(canProduction && vis?.['production'] !== false) || (canVideoLab && videoLabEnabled) ? (
          <SidebarGroup label="Create" icon={Clapperboard} defaultOpen={false}>
            {canProduction && vis?.['production'] !== false && <NavItem to="/production" icon={Clapperboard} label="Production" onNavigate={onNavigate} />}
            {canVideoLab && videoLabEnabled && (
              <NavLink
                to="/video-lab"
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all',
                    isActive ? 'bg-amber-500/20 text-amber-300' : 'text-amber-400 hover:bg-amber-900/20 hover:text-amber-300',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Film className={cn('w-5 h-5 flex-shrink-0', isActive ? 'text-amber-500' : 'text-amber-400')} />
                    <span className="flex-1">Video Lab 🎬</span>
                    <span className="text-[11px] font-bold bg-amber-900/30 text-amber-400 px-1.5 py-0.5 rounded-full border border-amber-700/40 leading-none">Beta</span>
                  </>
                )}
              </NavLink>
            )}
          </SidebarGroup>
        ) : null}

        {/* Booking group — only render if at least one item is visible */}
        {(bookingsGate && vis?.['myBookings'] !== false) || (canBooking && vis?.['roomBooking'] !== false) || (canEquipment && vis?.['equipment'] !== false) || (canVehicles && vis?.['vehicle'] !== false) || (canFoodBox && vis?.['foodBox'] !== false) ? (
          <SidebarGroup label="Booking" icon={Package} defaultOpen={false}>
            {bookingsGate && vis?.['myBookings'] !== false && <NavItem to="/my-bookings"       icon={ClipboardCheck} label="My Bookings"  showBooking onNavigate={onNavigate} />}
            {canBooking   && vis?.['roomBooking'] !== false && <NavItem to="/booking"           icon={DoorOpen}       label="Room Booking" end onNavigate={onNavigate} />}
            {canEquipment && vis?.['equipment'] !== false && <NavItem to="/booking/equipment" icon={Package}         label="Rental House" onNavigate={onNavigate} />}
            {canVehicles  && vis?.['vehicle']   !== false && <NavItem to="/vehicles"          icon={Car}             label="Vehicles"     onNavigate={onNavigate} />}
            {canFoodBox   && vis?.['foodBox']   !== false && <NavItem to="/food-boxes"        icon={UtensilsCrossed} label="Food Boxes"   onNavigate={onNavigate} />}
          </SidebarGroup>
        ) : null}

        {/* Prizes */}
        {canPrizes && vis?.['prizes'] !== false && <NavItem to="/prizes" icon={Trophy} label="Prizes" onNavigate={onNavigate} />}

        {/* Bug Reports — last of the app's own pages, above any external links */}
        {primaryNav.filter(item => item.to === '/bug-reports').map(item => <NavItem key={item.to} {...item} onNavigate={onNavigate} />)}

        {/* Custom external links */}
        {(navVis?.customLinks ?? []).filter(l => l.roles.includes('student')).map(link => (
          <a
            key={link.id}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onNavigate}
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
          >
            <ExternalLink className="w-5 h-5 flex-shrink-0 text-zinc-500" />
            <span className="flex-1">{link.label}</span>
            <ExternalLink className="w-3 h-3 text-zinc-600 flex-shrink-0" />
          </a>
        ))}
      </>
    )
  }

  const UserFooter = ({ onNavigate }: { onNavigate?: () => void }) => {
    return (
      <div className="p-3 border-t space-y-1" style={{ borderColor: 'var(--border)' }}>
        {canInstall && (
          <button
            onClick={() => { install(); onNavigate?.() }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium text-brand-400 hover:bg-white/5 transition-colors"
          >
            <Download className="w-4 h-4" />
            Install App
          </button>
        )}
        {navVis?.student?.['profile'] === false ? (
          <div className="flex items-center justify-between px-3 py-2 gap-3">
            <p className="text-xs text-zinc-500 truncate">{profile?.email}</p>
            <button aria-label="Sign out"
              onClick={handleSignOut}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-100 hover:bg-white/10 transition-colors flex-shrink-0"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <Link
            to="/profile"
            onClick={onNavigate}
            className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/5 transition-colors group"
          >
            <Avatar uid={profile?.uid ?? 'x'} name={profile?.displayName ?? '?'} avatarUrl={profile?.avatarUrl} size="sm" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-zinc-100 truncate">{profile?.displayName}</p>
              <p className="text-xs text-zinc-500 truncate">{profile?.email}</p>
            </div>
            <button
              onClick={e => { e.preventDefault(); handleSignOut() }}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-100 hover:bg-white/10 transition-colors"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </Link>
        )}
      </div>
    )
  }

  const gdprAccepted = (profile as any)?.gdprConsent?.given === true
  const [gdprSaving, setGdprSaving] = useState(false)

  async function acceptGdpr() {
    if (!profile) return
    setGdprSaving(true)
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        gdprConsent: {
          given: true,
          timestamp: serverTimestamp(),
          version: '1.0',
          method: 'in-app-explicit',
          ipHash: null,
        },
      })
    } finally {
      setGdprSaving(false)
    }
  }

  if (!gdprAccepted) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg-primary)' }}>
        <div className="w-full max-w-lg rounded-2xl border p-8 space-y-6" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border)' }}>
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-zinc-100">Privacy &amp; data consent</h1>
            <p className="text-sm text-zinc-400">Before you continue, please read and accept how we handle your data.</p>
          </div>
          <div className="text-sm text-zinc-300 space-y-3">
            <p>We store your name, email, attendance records, assignment submissions, and points to provide the academy platform. Your data is stored securely on servers in the EU.</p>
            <p className="font-semibold text-zinc-200">Your rights (GDPR)</p>
            <ul className="list-disc pl-5 space-y-1 text-zinc-400">
              <li>Right to access your data</li>
              <li>Right to correct inaccurate data</li>
              <li>Right to have your data deleted (contact your teacher)</li>
              <li>Right to object to processing</li>
            </ul>
            <p>By clicking <strong>I accept</strong> you agree to the processing of your personal data for educational purposes as described in our <a href="/privacy" target="_blank" className="text-brand-400 underline">privacy policy</a>.</p>
          </div>
          <button
            onClick={acceptGdpr}
            disabled={gdprSaving}
            className="btn-primary w-full"
          >
            {gdprSaving ? 'Saving…' : 'I accept'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <CompleteProfileGate>
    <>
      <a href="#main-content" className="skip-link">Skip to main content</a>
    <div className="flex flex-col lg:flex-row" style={{ height: '100dvh', background: 'var(--bg-primary)' }}>
      <OfflineBanner />

      {/* ── Mobile top header ──────────────────────────────────────────────── */}
      <header className="mobile-header lg:hidden fixed top-0 left-0 right-0 z-40 backdrop-blur-xl shadow-[0_4px_20px_rgba(0,0,0,0.5)]" style={{ background: 'rgba(16,20,26,0.85)' }}>
        <div className="h-16 flex items-center justify-between px-4">
          <Link to="/dashboard" className="flex items-center gap-2.5 min-w-0 max-w-[calc(100vw-6rem)]">
            <img src={firePng} alt="CineForge" className="w-7 h-7 object-contain flex-shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-zinc-100 tracking-tight leading-none truncate" title={shortName}>{shortName}</p>
              {schoolName && <p className="text-[11px] text-zinc-500 tracking-tight mt-[3px] leading-none whitespace-nowrap overflow-hidden text-ellipsis">{schoolName}</p>}
            </div>
          </Link>
          {/* The menu opens from More in the bottom bar */}
          <div className="flex items-center gap-1">
            <BugReportButton />
            <NotificationInbox />
          </div>
        </div>
      </header>

      {/* ── Mobile drawer overlay ──────────────────────────────────────────── */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="absolute left-0 top-0 bottom-0 w-72 flex flex-col shadow-2xl" style={{ background: 'var(--bg-surface)', paddingTop: 'env(safe-area-inset-top)' }}>
            <div className="h-14 flex items-center justify-between px-5 border-b flex-shrink-0" style={{ borderColor: 'var(--border)' }}>
              <Link to="/dashboard" onClick={() => setDrawerOpen(false)} className="flex items-center gap-2.5 min-w-0">
                <img src={firePng} alt="CineForge" className="w-7 h-7 object-contain flex-shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-zinc-100 tracking-tight leading-none truncate" title={shortName}>{shortName}</p>
                  {schoolName && <p className="text-[11px] text-zinc-500 tracking-tight mt-[3px] leading-none whitespace-nowrap overflow-hidden text-ellipsis">{schoolName}</p>}
                </div>
              </Link>
              <button aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-xl text-zinc-400 hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              <NavLinks onNavigate={() => setDrawerOpen(false)} />
            </nav>
            <UserFooter onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      {/* ── Desktop sidebar ────────────────────────────────────────────────── */}
      <aside className="hidden lg:flex w-64 flex-col flex-shrink-0 border-r" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border)' }}>
        <div className="h-16 flex items-center gap-1 pl-4 pr-2 border-b" style={{ borderColor: 'var(--border)' }}>
          <Link to="/dashboard" className="flex items-center gap-2.5 flex-1 min-w-0">
            <img src={firePng} alt="CineForge" className="w-8 h-8 object-contain flex-shrink-0" />
            <div className="min-w-0">
              <p className="text-base font-bold text-zinc-100 tracking-tight leading-none truncate" title={shortName}>{shortName}</p>
              {schoolName && <p className="text-[11px] text-zinc-500 tracking-tight mt-[3px] leading-none whitespace-nowrap overflow-hidden text-ellipsis">{schoolName}</p>}
            </div>
          </Link>
          <BugReportButton />
          <NotificationInbox />
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          <NavLinks />
        </nav>
        <UserFooter />
      </aside>

      {/* ── Content column: main + bottom nav ────────────────────────────── */}
      <div className="flex-1 flex flex-col min-h-0 min-w-0">
      <main
        id="main-content"
        tabIndex={-1}
        ref={mainRef}
        style={{ '--header-h': '4rem' } as React.CSSProperties}
        className={cn(
          'flex-1 overflow-y-auto min-h-0',
          (isChatPage || isVideoPage) && 'overflow-hidden flex flex-col',
        )}
      >
        {/* Header spacer — a real element rather than main padding-top, because
            WebKit adds a scroller's padding to position:sticky offsets */}
        <div className="pt-header lg:hidden flex-shrink-0" aria-hidden />
        <NotificationPermissionBanner />
        <HomeScreenGuide hold={!profile?.hasSeenWelcome} />
        <InstallPrompt />

        {/* Level-up congratulations modal */}
        {congratsLevel && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={dismissCongrats}>
            <div
              className="bg-zinc-900 border border-amber-500/30 rounded-3xl p-8 max-w-sm w-full text-center space-y-4 shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <div className="w-20 h-20 rounded-full bg-amber-500/10 border-2 border-amber-500/30 flex items-center justify-center mx-auto text-4xl">
                🏆
              </div>
              <div>
                <p className="text-xs font-semibold text-amber-400 uppercase tracking-widest mb-1">Level up!</p>
                <h2 className="text-2xl font-bold text-zinc-100">{congratsLevel}</h2>
                <p className="text-zinc-400 text-sm mt-2">You've reached a new experience level. Keep earning points to unlock more!</p>
              </div>
              <button
                onClick={dismissCongrats}
                className="w-full bg-amber-500 hover:bg-amber-400 text-zinc-900 font-bold py-3 rounded-2xl transition-colors"
              >
                Awesome!
              </button>
            </div>
          </div>
        )}
        {isAdminPreview && (
          <div className="bg-rose-600 text-white text-xs font-semibold px-4 py-2 flex items-center gap-2 flex-wrap">
            <span>ADMIN PREVIEW — viewing as student</span>
            {previewCohorts.length > 1 && (
              <select
                value={previewCohortId ?? ''}
                onChange={e => setPreviewCohortId(e.target.value)}
                className="bg-white/20 hover:bg-white/30 text-white text-xs font-semibold rounded-md px-2 py-1 border-none focus:outline-none focus:ring-1 focus:ring-white/60"
              >
                {previewCohorts.map(c => (
                  <option key={c.id} value={c.id} className="text-zinc-900">{c.name}</option>
                ))}
              </select>
            )}
            <span className="flex-1" />
            <button
              onClick={() => navigate('/admin')}
              className="flex items-center gap-1 bg-white/20 hover:bg-white/30 px-2 py-1 rounded-md transition-colors"
            >
              <ArrowLeft className="w-3 h-3" /> Back to Admin
            </button>
          </div>
        )}
        <Suspense fallback={<StudentContentSkeleton />}>
          {(isChatPage || isVideoPage) ? (
            <Outlet key={pathname} />
          ) : isFullPage ? (
            <Outlet key={pathname} />
          ) : (
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="max-w-6xl mx-auto px-4 py-5 lg:pb-8 sm:px-6 lg:px-8 lg:py-8"
            >
              <Outlet />
            </motion.div>
          )}
        </Suspense>
        {/* Spacer so content clears the fixed bottom nav on mobile */}
        <div className="h-bottomnav lg:hidden flex-shrink-0" />
      </main>

      {/* ── Mobile bottom tab bar — frosted, fixed to viewport bottom ──────── */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 backdrop-blur-xl shadow-[0_-4px_24px_rgba(0,0,0,0.65)]"
        style={{ background: 'rgba(16,20,26,0.9)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className={cn('h-16 flex justify-around items-center px-1', navVisLoading && 'opacity-0 pointer-events-none')}>
          {navVis?.student?.['dashboard'] !== false && <BottomTab to="/dashboard" icon={LayoutDashboard} label="Home" />}
          {showCalendarTab && <BottomTab to="/calendar"  icon={Calendar}        label="Calendar" badge={calendarBadge} />}
          {academyGate && navVis?.student?.['checkin']   !== false && <BottomTab to="/checkin"   icon={QrCode}          label="Check In" />}
          {gearTab && <BottomTab to="/my-bookings" icon={Package} label="Gear" badge={contractsToSign + (showBooking ? bookingBadge : 0)} />}
          {navVis?.student?.['chat']      !== false && <BottomTab to="/chat"      icon={MessageSquare}   label="Chat" badge={chatUnread} />}
          {/* Everything else (profile included) is in the menu */}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-expanded={drawerOpen}
            className="flex flex-col items-center justify-center gap-0.5 flex-1 max-w-[80px] min-h-[52px] rounded-xl text-[11px] font-medium text-zinc-400 hover:text-zinc-200 transition-all active:scale-95"
          >
            <span className="relative">
              <MoreHorizontal className="w-[22px] h-[22px]" aria-hidden="true" />
              {moreBadge > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-brand-500 text-zinc-950 text-[10px] font-bold px-1 leading-none" aria-label={`${moreBadge} new`}>
                  {moreBadge > 9 ? '9+' : moreBadge}
                </span>
              )}
            </span>
            <span>More</span>
          </button>
        </div>
      </nav>
      </div>{/* end content column */}
    </div>{/* end outer shell */}

      {/* ── Pull-to-refresh indicator ─────────────────────────────────────── */}
      <div
        ref={pullIndicatorRef}
        className="lg:hidden fixed left-0 right-0 z-30 items-center justify-center pointer-events-none"
        style={{ top: 'calc(4rem + env(safe-area-inset-top, 0px))', display: 'none', opacity: 0, height: '52px' }}
      >
        <div
          data-pull-circle
          className="w-10 h-10 rounded-full flex items-center justify-center shadow-lg border border-zinc-700 bg-zinc-800 transition-colors"
        >
          <ArrowDown data-pull-arrow className="w-5 h-5 text-zinc-300" style={{ transition: 'transform 80ms linear' }} />
        </div>
      </div>
      <WelcomeModal />
    </>
    </CompleteProfileGate>
  )
}

function BottomTab({ to, icon: Icon, label, badge = 0 }: {
  to: string
  icon: React.ComponentType<{ className?: string }>
  label: string
  badge?: number
}) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) => cn(
        'flex flex-col items-center justify-center gap-0.5 flex-1 max-w-[80px] min-h-[52px] rounded-xl text-[11px] transition-all active:scale-95',
        isActive ? 'text-brand-500 font-semibold' : 'text-zinc-400 font-medium hover:text-zinc-200',
      )}
    >
      <div className="relative">
        <Icon className="w-[22px] h-[22px]" aria-hidden="true" />
        {badge > 0 && (
          <span className="absolute -top-1 -right-2 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-brand-500 text-zinc-950 text-[10px] font-bold px-1 leading-none">
            {badge > 9 ? '9+' : badge}
          </span>
        )}
      </div>
      <span>{label}</span>
    </NavLink>
  )
}
