import { useCallback, useEffect, useRef, useState, Suspense } from 'react'
import { NavLink, Outlet, useNavigate, useLocation, Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Users, GraduationCap, Eye, LogOut, ArrowLeftRight, Clock,
  CalendarCheck, MessageSquare, BookOpen, Share2, BookMarked, Film, Menu, X,
  UtensilsCrossed, Car, Mail, SlidersHorizontal, ChevronDown, CircleDot, Tv, Shield, Package, ArchiveRestore, ClipboardList, BarChart2, RefreshCw, ArrowDown, Bug as BugIcon, Inbox, LayoutDashboard, Settings,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useSchool } from '@/contexts/SchoolContext'
import { useFeature, useTier } from '@/hooks/useFeature'
import { useProductType } from '@/hooks/useProductType'
import { useModuleGate } from '@/hooks/useModules'
import { cn } from '@/lib/utils'
import Avatar from '@/components/common/Avatar'
import firePng from '@/assets/fire.png'
import { useBookingBadge, useBookingBadgeDetail } from '@/hooks/useBookingBadge'
import { useChatUnreadCount } from '@/hooks/useChatUnread'
import { useBugReportBadge } from '@/hooks/useBugReportBadge'
import { useCalendarSyncAlert } from '@/hooks/useCalendarSyncAlert'
import { useContactRequestBadge } from '@/hooks/useContactRequestBadge'
import { usePullToRefresh } from '@/hooks/usePullToRefresh'
import { useAppBadge } from '@/hooks/useAppBadge'
import NotificationPermissionBanner from '@/components/NotificationPermissionBanner'
import HomeScreenGuide from '@/components/HomeScreenGuide'
import OfflineBanner from '@/components/OfflineBanner'
import NotificationInbox from '@/components/NotificationInbox'
import BugReportButton from '@/components/BugReportButton'
import CommandPalette, { JumpButton, useJumpShortcut, type JumpItem } from './CommandPalette'

interface NavItem { to: string; icon: React.ComponentType<{ className?: string }>; label: string; showBadge?: boolean; showUnread?: boolean }
interface NavGroup { id: string; label: string; icon: React.ComponentType<{ className?: string }>; items: NavItem[]; defaultOpen?: boolean; flat?: boolean }

// Most-used first; a flat group has no header and is always open. Everything
// is also one ⌘K away (CommandPalette).
const NAV_GROUPS: NavGroup[] = [
  {
    id: 'main', label: 'Overview', icon: LayoutDashboard, flat: true,
    items: [
      { to: '/admin/dashboard',   icon: LayoutDashboard, label: 'Dashboard'                  },
      { to: '/admin/chat',        icon: MessageSquare,   label: 'Chat', showUnread: true     },
    ],
  },
  {
    id: 'rental', label: 'Rental & inventory', icon: Package, defaultOpen: true,
    items: [
      { to: '/admin/equipment',   icon: Package,         label: 'Equipment',       showBadge: true   },
      { to: '/admin/inventory',   icon: ArchiveRestore,  label: 'Inventory'                          },
    ],
  },
  {
    id: 'booking', label: 'Booking', icon: CalendarCheck, defaultOpen: false,
    items: [
      { to: '/admin/bookings',    icon: CalendarCheck,   label: 'Room Booking'                        },
      { to: '/admin/minivan',     icon: Car,             label: 'Vehicles',        showBadge: true   },
      { to: '/admin/food-box-orders', icon: UtensilsCrossed, label: 'Food Box Orders', showBadge: true   },
    ],
  },
  {
    id: 'academic', label: 'Academic', icon: BookOpen, defaultOpen: true,
    items: [
      { to: '/admin/lessons',           icon: BookOpen,    label: 'Lessons'          },
      { to: '/admin/semester-events',   icon: CircleDot,   label: 'Semester Wheel'   },
      { to: '/admin/qr-devices',        icon: Tv,          label: 'Check-in Devices' },
      { to: '/admin/production-roles',   icon: Film,        label: 'Production'        },
      { to: '/admin/experience-levels',  icon: BarChart2,   label: 'Experience Levels' },
    ],
  },
  {
    id: 'people', label: 'People', icon: Users, defaultOpen: true,
    items: [
      { to: '/admin/users',   icon: Users,        label: 'Users'   },
      { to: '/admin/cohorts', icon: GraduationCap, label: 'Classes' },
    ],
  },
  {
    id: 'settings', label: 'School & settings', icon: Settings, defaultOpen: false,
    items: [
      { to: '/admin/school-info', icon: Clock,             label: 'School Info'  },
      { to: '/admin/guide',       icon: BookMarked,        label: 'School Guide' },
      { to: '/admin/email-config', icon: Mail,             label: 'Email Config' },
      { to: '/admin/sharepoint',   icon: Share2,           label: 'SharePoint'   },
      { to: '/admin/calendar-sync', icon: RefreshCw,       label: 'Calendar Sync', showBadge: true },
      { to: '/admin/nav-settings', icon: SlidersHorizontal, label: 'Nav Settings' },
      { to: '/admin/gdpr',         icon: Shield,           label: 'GDPR'         },
      { to: '/admin/bug-reports',  icon: BugIcon,          label: 'Bug Reports', showBadge: true },
      { to: '/admin/contact-requests', icon: Inbox,        label: 'Contact Requests', showBadge: true },
    ],
  },
]

// Rental mode (legacy schools): equipment pages only
const RENTAL_NAV_ITEMS: NavItem[] = [
  { to: '/admin/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/admin/equipment', icon: Package, label: 'Equipment' },
  { to: '/admin/inventory', icon: ArchiveRestore, label: 'Inventory' },
]

const navItemClass = (isActive: boolean, extra = '') => cn(
  'flex items-center gap-3 px-3 py-2 min-h-[40px] rounded-xl text-sm font-medium transition-all', extra,
  isActive ? 'bg-brand-500/15 text-brand-200' : 'text-zinc-400 hover:bg-[var(--bg-elevated)] hover:text-white',
)
const navIconClass = (isActive: boolean, size = 'w-4 h-4') => cn(size, 'flex-shrink-0', isActive ? 'text-brand-300' : 'text-zinc-500')

function AdminContentSkeleton() {
  return (
    <div className="p-8">
      <div className="h-8 w-48 bg-white/10 rounded-xl animate-pulse mb-2" />
      <div className="h-4 w-64 bg-white/5 rounded animate-pulse mb-8" />
      <div className="grid grid-cols-3 gap-4 mb-6">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-24 bg-white/5 rounded-2xl animate-pulse" />
        ))}
      </div>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="h-16 bg-white/5 rounded-xl mb-3 animate-pulse" />
      ))}
    </div>
  )
}

export default function AdminLayout() {
  const { profile, roles, signOut, setPreviewCohortId } = useAuth()
  const { shortName } = useSchool()
  const videoLabEnabled     = useFeature('video_lab')
  const canCheckinDevices   = useFeature('checkin_devices')
  const canEquipment        = useFeature('equipment')
  const canInventory        = useFeature('inventory')
  const canBooking          = useFeature('booking')
  const canVehicles         = useFeature('vehicles')
  const canFoodBox          = useFeature('food_box')
  const academyGate         = useModuleGate('academy')
  const productionGate      = useModuleGate('production')
  const { tier }            = useTier()
  const productType         = useProductType()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { mainRef, indicatorRef } = usePullToRefresh(
    () => window.location.reload(),
  )
  const isChatPage          = pathname.endsWith('/chat')
  const isFullPage          = pathname === '/admin/equipment' || pathname === '/admin/inventory'
  const canSwitchToTeacher  = roles.includes('teacher')

  const chatUnread     = useChatUnreadCount()
  const bookingBadge   = useBookingBadge()
  const bookingDetail  = useBookingBadgeDetail()
  const bugReportBadge = useBugReportBadge()
  const contactBadge   = useContactRequestBadge()
  const calendarSyncAlert = useCalendarSyncAlert()
  const totalBadge     = chatUnread + bookingBadge + bugReportBadge + calendarSyncAlert
  useAppBadge(totalBadge)

  useEffect(() => { setPreviewCohortId(null) }, [])
  useEffect(() => {
    setDrawerOpen(false)
    mainRef.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname])

  const ROUTE_FEATURE_GATE: Record<string, boolean> = {
    '/admin/qr-devices':        canCheckinDevices,
    '/admin/equipment':         canEquipment,
    '/admin/inventory':         canInventory,
    '/admin/bookings':          canBooking,
    '/admin/minivan':           canVehicles,
    '/admin/food-box-orders':   canFoodBox,
    // No feature gate before modules: hidden only for schools with explicit modules
    '/admin/lessons':           academyGate,
    '/admin/semester-events':   academyGate,
    '/admin/experience-levels': academyGate,
    '/admin/production-roles':  productionGate,
  }
  const visibleGroups = NAV_GROUPS
    .map(g => ({ ...g, items: g.items.filter(item => ROUTE_FEATURE_GATE[item.to] !== false) }))
    .filter(g => g.items.length > 0)
  const badgeFor = (item: NavItem) => item.showBadge
    ? (item.to === '/admin/food-box-orders' ? bookingDetail.food : item.to === '/admin/equipment' ? bookingDetail.equipment : item.to === '/admin/bug-reports' ? bugReportBadge : item.to === '/admin/contact-requests' ? contactBadge : item.to === '/admin/calendar-sync' ? calendarSyncAlert : bookingDetail.van)
    : item.showUnread ? chatUnread : 0

  const [paletteOpen, setPaletteOpen] = useState(false)
  const openPalette = useCallback(() => { setDrawerOpen(false); setPaletteOpen(true) }, [])
  useJumpShortcut(openPalette)
  const jumpItems: JumpItem[] = productType === 'rental'
    ? RENTAL_NAV_ITEMS
    : [
        ...visibleGroups.flatMap(g => g.items.map(i => ({ ...i, group: g.flat ? undefined : g.label }))),
        ...(videoLabEnabled ? [{ to: '/admin/video-lab', icon: Film, label: 'Video Lab' }] : []),
        { to: '/admin/preview', icon: Eye, label: 'Student Preview' },
        { to: '/profile', icon: Users, label: 'My profile' },
      ]

  async function handleSignOut() {
    await signOut()
    navigate('/login')
  }

  function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
    const STORAGE_KEY = 'adminNavGroups'
    const defaultOpen = Object.fromEntries(NAV_GROUPS.map(g => [g.id, g.defaultOpen ?? false]))
    const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
      try { return { ...defaultOpen, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') } }
      catch { return defaultOpen }
    })

    function toggle(id: string) {
      setOpenGroups(prev => {
        const next = { ...prev, [id]: !prev[id] }
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch { /* private mode */ }
        return next
      })
    }

    if (productType === 'rental') {
      return (
        <div className="space-y-0.5">
          {RENTAL_NAV_ITEMS.map(({ to, icon: Icon, label }) => (
            <NavLink key={to} to={to} onClick={onNavigate} className={({ isActive }) => navItemClass(isActive)}>
              {({ isActive }) => (
                <>
                  <Icon className={navIconClass(isActive)} />
                  <span className="flex-1">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      )
    }

    return (
      <div className="space-y-3">
        {visibleGroups.map(group => {
          // The section holding the page you're on is always open
          const here = group.items.some(i => pathname.startsWith(i.to))
          const open = group.flat || here || !!openGroups[group.id]
          const hiddenBadges = open ? 0 : group.items.reduce((n, i) => n + badgeFor(i), 0)
          return (
          <div key={group.id}>
            {!group.flat && (
              <button
                onClick={() => toggle(group.id)}
                aria-expanded={open}
                disabled={here}
                className="w-full flex items-center gap-2 px-3 py-1.5 min-h-[32px] rounded-lg text-zinc-500 hover:text-zinc-300 disabled:hover:text-zinc-500 transition-colors"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider flex-1 text-left">{group.label}</span>
                {hiddenBadges > 0 && (
                  <span className="min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-brand-500 text-zinc-950 text-[11px] font-bold px-1 leading-none" aria-label={`${hiddenBadges} new`}>{hiddenBadges}</span>
                )}
                {!here && <ChevronDown aria-hidden="true" className={cn('w-3 h-3 transition-transform', open ? 'rotate-0' : '-rotate-90')} />}
              </button>
            )}
            {open && (
              <div className="space-y-0.5">
                {group.items.map(item => {
                  const { to, icon: Icon, label } = item
                  const badgeCount = badgeFor(item)
                  return (
                    <NavLink key={to} to={to} onClick={onNavigate} className={({ isActive }) => navItemClass(isActive)}>
                      {({ isActive }) => (
                        <>
                          <Icon className={navIconClass(isActive)} />
                          <span className="flex-1">{label}</span>
                          {badgeCount > 0 && (
                            <span className="min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-brand-500 text-zinc-950 text-[11px] font-bold px-1 leading-none">{badgeCount}</span>
                          )}
                        </>
                      )}
                    </NavLink>
                  )
                })}
              </div>
            )}
          </div>
        )
        })}

        {/* Video Lab — standalone amber item */}
        {videoLabEnabled && <NavLink
          to="/admin/video-lab"
          onClick={onNavigate}
          className={({ isActive }) => cn(
            'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all',
            isActive ? 'bg-amber-500/20 text-amber-300' : 'text-amber-400 hover:bg-amber-900/20 hover:text-amber-300',
          )}
        >
          {({ isActive }) => (
            <>
              <Film className={cn('w-5 h-5 flex-shrink-0', isActive ? 'text-amber-300' : 'text-amber-500')} />
              <span className="flex-1">Video Lab 🎬</span>
              <span className="text-[11px] font-bold bg-amber-900/30 text-amber-400 px-1.5 py-0.5 rounded-full border border-amber-700/40 leading-none">Beta</span>
            </>
          )}
        </NavLink>}

        {/* Student Preview — standalone */}
        <NavLink
          to="/admin/preview"
          onClick={onNavigate}
          className={({ isActive }) => navItemClass(isActive)}
        >
          {({ isActive }) => (
            <>
              <Eye className={navIconClass(isActive)} />
              <span className="flex-1">Student Preview</span>
            </>
          )}
        </NavLink>
      </div>
    )
  }

  const TIER_PILL_COLORS: Record<string, string> = {
    studio:  'bg-orange-500/20 text-orange-400',
    academy: 'bg-purple-500/20 text-purple-400',
    campus:  'bg-blue-500/20   text-blue-400',
  }

  const SidebarFooter = () => {
    const { storageUsedBytes = 0, storageQuotaGB } = useSchool()
    const storageQuotaPct = storageQuotaGB
      ? Math.min(100, Math.round((storageUsedBytes / (storageQuotaGB * 1024 * 1024 * 1024)) * 100))
      : 0
    const storageBarColor = storageQuotaPct > 90 ? 'bg-rose-500' : storageQuotaPct > 70 ? 'bg-amber-500' : 'bg-emerald-500'
    function fmtB(b: number) {
      return b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(0)} MB` : `${Math.round(b / 1024)} KB`
    }
    return (
      <div className="p-3 border-t border-[var(--border)] space-y-1">
        {tier && (
          <div className={`mx-0 mb-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-center ${TIER_PILL_COLORS[tier] ?? 'bg-white/10 text-zinc-400'}`}>
            {tier.charAt(0).toUpperCase() + tier.slice(1)} Plan
          </div>
        )}
        {storageQuotaGB && (
          <div className="mx-0 mb-1 px-3 py-2 rounded-xl bg-white/5">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] text-zinc-400 font-medium">Storage</span>
              <span className="text-[11px] text-zinc-500">{fmtB(storageUsedBytes)} / {storageQuotaGB} GB</span>
            </div>
            <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div className={`h-full rounded-full transition-all ${storageBarColor}`} style={{ width: `${storageQuotaPct}%` }} />
            </div>
          </div>
        )}
        {canSwitchToTeacher && (
          <button
            onClick={() => navigate('/teacher')}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium text-zinc-400 hover:bg-[var(--bg-elevated)] hover:text-white transition-all"
          >
            <ArrowLeftRight className="w-4 h-4" />
            Switch to Teacher view
          </button>
        )}
        <div className="flex items-center gap-3 px-3 py-2">
          <Avatar uid={profile?.uid ?? 'x'} name={profile?.displayName ?? '?'} avatarUrl={profile?.avatarUrl} size="sm" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-white truncate">{profile?.displayName}</p>
            <p className="text-xs text-rose-400 truncate">Admin</p>
          </div>
          <button aria-label="Sign out"
            onClick={handleSignOut}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-[var(--bg-hover)] transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
    <div className="flex" style={{ height: '100dvh', background: 'var(--bg-primary)', overflow: 'clip' }}>
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <OfflineBanner />

      {/* ── Mobile top header ──────────────────────────────────────────────── */}
      <header className="mobile-header lg:hidden fixed top-0 left-0 right-0 z-40 bg-[var(--bg-surface)] border-b border-[var(--border)] shadow-lg">
        <div className="h-14 flex items-center justify-between px-4">
          <Link to="/admin/dashboard" className="flex items-center gap-2.5 min-w-0">
            <img src={firePng} alt="CineForge" className="w-7 h-7 object-contain flex-shrink-0" />
            <div className="min-w-0">
              <span className="text-sm font-bold text-white tracking-tight leading-none block truncate" title={shortName}>{shortName}</span>
              <span className="text-[11px] text-rose-400 leading-none">Admin Portal</span>
            </div>
          </Link>
          <div className="flex items-center gap-1">
            <BugReportButton />
            <NotificationInbox />
            <button aria-label="Open menu" aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
              className="touch-target relative p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-[var(--bg-elevated)] transition-colors"
            >
              <Menu className="w-5 h-5" />
              {totalBadge > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-rose-500 text-white text-[10px] font-bold px-1 leading-none">
                  {totalBadge > 99 ? '99+' : totalBadge}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* ── Mobile drawer overlay ──────────────────────────────────────────── */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="absolute left-0 top-0 bottom-0 w-72 bg-[var(--bg-surface)] flex flex-col shadow-2xl">
            <div className="h-14 flex items-center justify-between px-5 border-b border-[var(--border)] flex-shrink-0">
              <Link to="/admin/dashboard" onClick={() => setDrawerOpen(false)} className="flex items-center gap-2.5 min-w-0">
                <img src={firePng} alt="CineForge" className="w-7 h-7 object-contain flex-shrink-0" />
                <div className="min-w-0">
                  <span className="text-sm font-bold text-white leading-none block truncate" title={shortName}>{shortName}</span>
                  <span className="text-[11px] text-rose-400 leading-none">Admin Portal</span>
                </div>
              </Link>
              <button aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-[var(--bg-elevated)] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-3 pt-3"><JumpButton onOpen={openPalette} /></div>
            <nav aria-label="Main" className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
              <NavLinks onNavigate={() => setDrawerOpen(false)} />
            </nav>
            <SidebarFooter />
          </aside>
        </div>
      )}

      {/* ── Desktop sidebar ────────────────────────────────────────────────── */}
      <aside className="hidden lg:flex w-64 bg-[var(--bg-surface)] flex-col shadow-xl flex-shrink-0">
        <div className="h-16 flex items-center gap-1 pl-4 pr-2 border-b border-[var(--border)]">
          <Link to="/admin/dashboard" className="flex items-center gap-2.5 flex-1 min-w-0">
            <img src={firePng} alt="CineForge" className="w-8 h-8 object-contain flex-shrink-0" />
            <div className="min-w-0">
              <span className="text-base font-bold text-white tracking-tight block truncate" title={shortName}>{shortName}</span>
              <span className="block text-xs text-rose-400 -mt-0.5 truncate">Admin Portal</span>
            </div>
          </Link>
          <BugReportButton />
          <NotificationInbox />
        </div>
        <div className="px-3 pt-3"><JumpButton onOpen={openPalette} /></div>
        <nav aria-label="Main" className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
          <NavLinks />
        </nav>
        <SidebarFooter />
      </aside>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={jumpItems} />

      {/* ── Main content ───────────────────────────────────────────────────── */}
      <main
        id="main-content"
        tabIndex={-1}
        ref={mainRef}
        style={{ '--header-h': '3.5rem' } as React.CSSProperties}
        className={cn(
          'flex-1',
          isChatPage ? 'overflow-hidden flex flex-col' : 'overflow-y-auto',
        )}
      >
        {/* Header spacer — a real element rather than main padding-top, because
            WebKit adds a scroller's padding to position:sticky offsets */}
        <div className="pt-header lg:hidden flex-shrink-0" aria-hidden />
        <NotificationPermissionBanner />
        <HomeScreenGuide />
        <Suspense fallback={<AdminContentSkeleton />}>
          {isChatPage ? (
            <Outlet key={pathname} />
          ) : isFullPage ? (
            <Outlet key={pathname} />
          ) : (
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="max-w-6xl mx-auto px-4 py-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:py-8"
            >
              <Outlet />
            </motion.div>
          )}
        </Suspense>
      </main>
    </div>

      {/* ── Pull-to-refresh indicator ─────────────────────────────────────── */}
      <div
        ref={indicatorRef}
        className="lg:hidden fixed left-0 right-0 z-30 items-center justify-center pointer-events-none"
        style={{ top: 'calc(4rem + env(safe-area-inset-top, 0px))', display: 'none', opacity: 0, height: '52px' }}
      >
        <div data-pull-circle className="w-10 h-10 rounded-full flex items-center justify-center shadow-lg border border-zinc-700 bg-zinc-800 transition-colors">
          <ArrowDown data-pull-arrow className="w-5 h-5 text-zinc-300" style={{ transition: 'transform 80ms linear' }} />
        </div>
      </div>
    </>
  )
}
