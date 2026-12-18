import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { AuthProvider } from '@/contexts/AuthContext'
import { MicrosoftAuthProvider } from '@/contexts/MicrosoftAuthContext'
import { SchoolProvider } from '@/contexts/SchoolContext'
import RoleRoute     from '@/components/layout/RoleRoute'
import RoleRedirect  from '@/components/layout/RoleRedirect'
import { StudentLayoutSkeleton, AdminLayoutSkeleton } from '@/components/layout/LayoutSkeletons'
import LoadingSpinner from '@/components/common/LoadingSpinner'

// ── Role layouts: each role downloads only its own shell ─────────────────────
const StudentLayout = lazy(() => import('@/components/layout/StudentLayout'))
const TeacherLayout = lazy(() => import('@/components/layout/TeacherLayout'))
const AdminLayout   = lazy(() => import('@/components/layout/AdminLayout'))

// ── Auth and public pages: signed-in users never need them ───────────────────
const Login         = lazy(() => import('@/pages/auth/Login'))
const AcceptInvite  = lazy(() => import('@/pages/auth/AcceptInvite'))
const RoomDisplay   = lazy(() => import('@/pages/RoomDisplay'))
const QrDisplay     = lazy(() => import('@/pages/QrDisplay'))
const PrivacyPolicy = lazy(() => import('@/pages/PrivacyPolicy'))
const SuperAdmin    = lazy(() => import('@/pages/SuperAdmin'))
const SchoolSignup  = lazy(() => import('@/pages/SchoolSignup'))
const UpgradePage   = lazy(() => import('@/pages/UpgradePage'))

import NotificationInit from '@/components/NotificationInit'
import BugReportHighlighter from '@/components/BugReportHighlighter'
import FocusTarget from '@/components/FocusTarget'
import OpenNotificationLink from '@/components/layout/OpenNotificationLink'
import FeatureGate from '@/components/FeatureGate'
import ModuleGate, { PublicShopGate } from '@/components/ModuleGate'
import NavVisibilityGate from '@/components/NavVisibilityGate'

// ── Shared lazy ─────────────────────────────────────────────────────────────
const Profile       = lazy(() => import('@/pages/shared/Profile'))
const VideoPlayer   = lazy(() => import('@/pages/shared/VideoPlayer'))
const ChatPage      = lazy(() => import('@/pages/chat/ChatPage'))

// ── Student lazy ─────────────────────────────────────────────────────────────
const StudentDashboard      = lazy(() => import('@/pages/student/Dashboard'))
const StudentCalendar       = lazy(() => import('@/pages/student/Calendar'))
const SubjectList           = lazy(() => import('@/pages/student/SubjectList'))
const StudentGuestTeachers  = lazy(() => import('@/pages/student/GuestTeachers'))
const ActorsLibrary         = lazy(() => import('@/pages/shared/ActorsLibrary'))
const StudentSubjectDetail  = lazy(() => import('@/pages/student/SubjectDetail'))
const Prizes                = lazy(() => import('@/pages/student/Prizes'))
const CheckIn               = lazy(() => import('@/pages/student/CheckIn'))
const StudentAssignments    = lazy(() => import('@/pages/student/Assignments'))
const AssignmentDetail      = lazy(() => import('@/pages/student/AssignmentDetail'))
const TestTake              = lazy(() => import('@/pages/student/TestTake'))
const TestResults           = lazy(() => import('@/pages/student/TestResults'))
const StudentResources      = lazy(() => import('@/pages/student/Resources'))
const MyPlan                = lazy(() => import('@/pages/student/MyPlan'))
const ProductionEditor      = lazy(() => import('@/pages/student/ProductionEditor'))
const StudentProduction     = lazy(() => import('@/pages/student/Production'))
const StudentProductionPeriod = lazy(() => import('@/pages/student/ProductionPeriod'))
const StudentGuide          = lazy(() => import('@/pages/student/Guide'))
const MyBugReports          = lazy(() => import('@/pages/MyBugReports'))
const StudentVideoLibrary   = lazy(() => import('@/pages/student/VideoLibrary'))
const VideoLab              = lazy(() => import('@/pages/student/VideoLab'))
const VideoLabPlayer        = lazy(() => import('@/pages/student/VideoLabPlayer'))
const RoomBooking           = lazy(() => import('@/pages/student/RoomBooking'))
const Booking               = lazy(() => import('@/pages/student/Booking'))
const SemesterOverview      = lazy(() => import('@/pages/student/SemesterOverview'))
const FoodBoxOrder          = lazy(() => import('@/pages/student/FoodBoxOrder'))
const VehicleBooking        = lazy(() => import('@/pages/student/VehicleBooking'))
const MyBookings            = lazy(() => import('@/pages/student/MyBookings'))

// ── Teacher lazy ─────────────────────────────────────────────────────────────
const TeacherDashboard           = lazy(() => import('@/pages/teacher/Dashboard'))
const Students                   = lazy(() => import('@/pages/teacher/Students'))
const StudentDetail              = lazy(() => import('@/pages/teacher/StudentDetail'))
const StudentPlan                = lazy(() => import('@/pages/teacher/StudentPlan'))
const Lessons                    = lazy(() => import('@/pages/teacher/Lessons'))
const LessonBuilder              = lazy(() => import('@/pages/teacher/LessonBuilder'))
const TestList                   = lazy(() => import('@/pages/teacher/TestList'))
const TestBuilder                = lazy(() => import('@/pages/teacher/TestBuilder'))
const TestGrader                 = lazy(() => import('@/pages/teacher/TestGrader'))
const Assignments                = lazy(() => import('@/pages/teacher/Assignments'))
const AssignmentBuilder          = lazy(() => import('@/pages/teacher/AssignmentBuilder'))
const ChecklistBuilder           = lazy(() => import('@/pages/teacher/ChecklistBuilder'))
const GradeBook                  = lazy(() => import('@/pages/teacher/GradeBook'))
const PrizeManager               = lazy(() => import('@/pages/teacher/PrizeManager'))
const SubjectManager             = lazy(() => import('@/pages/teacher/SubjectManager'))
const SubjectDetail              = lazy(() => import('@/pages/teacher/SubjectDetail'))
const TeacherProduction          = lazy(() => import('@/pages/teacher/Production'))
const TeacherProductionPlanning  = lazy(() => import('@/pages/teacher/ProductionPlanning'))
const TeacherProductionPeriod    = lazy(() => import('@/pages/teacher/ProductionPeriod'))
const TeacherVideoLibrary        = lazy(() => import('@/pages/teacher/VideoLibrary'))
const TeacherResources           = lazy(() => import('@/pages/teacher/Resources'))
const BookingOverview            = lazy(() => import('@/pages/teacher/BookingOverview'))
const EquipmentRequests          = lazy(() => import('@/pages/teacher/EquipmentRequests'))
const SemesterWheel              = lazy(() => import('@/pages/teacher/SemesterWheel'))
const Notebook                   = lazy(() => import('@/pages/teacher/Notebook'))
const TeacherVideoLab            = lazy(() => import('@/pages/teacher/VideoLab'))
const GuestTeacherBank           = lazy(() => import('@/pages/teacher/GuestTeacherBank'))

// ── Admin lazy ──────────────────────────────────────────────────────────────
const UserManager       = lazy(() => import('@/pages/admin/UserManager'))
const CohortManager     = lazy(() => import('@/pages/admin/CohortManager'))
const CohortDetail      = lazy(() => import('@/pages/admin/CohortDetail'))
const SchoolInfo        = lazy(() => import('@/pages/admin/SchoolInfo'))
const StudentPreview    = lazy(() => import('@/pages/admin/StudentPreview'))
const BookingHub        = lazy(() => import('@/pages/admin/BookingHub'))
const FoodBoxOrders     = lazy(() => import('@/pages/admin/FoodBoxOrders'))
const MinivanBookings   = lazy(() => import('@/pages/admin/MinivanBookings'))
const EmailConfig       = lazy(() => import('@/pages/admin/EmailConfig'))
const LessonCategories  = lazy(() => import('@/pages/admin/LessonCategories'))
const SharePointSettings = lazy(() => import('@/pages/admin/SharePointSettings'))
const OfficeCalendarSync = lazy(() => import('@/pages/admin/OfficeCalendarSync'))
const AdminDashboard     = lazy(() => import('@/pages/admin/AdminDashboard'))
const GuideEditor       = lazy(() => import('@/pages/admin/GuideEditor'))
const NavSettings       = lazy(() => import('@/pages/admin/NavSettings'))
const ProductionRoles   = lazy(() => import('@/pages/admin/ProductionRoles'))
const SemesterEvents    = lazy(() => import('@/pages/admin/SemesterEvents'))
const QrDevices         = lazy(() => import('@/pages/admin/QrDevices'))
const NfcTags           = lazy(() => import('@/pages/admin/NfcTags'))
const NfcCheckIn        = lazy(() => import('@/pages/NfcCheckIn'))
const GdprDashboard     = lazy(() => import('@/pages/admin/Gdpr'))
const BugReportsPage    = lazy(() => import('@/pages/admin/BugReports'))
const ClientErrorsPage  = lazy(() => import('@/pages/admin/ClientErrors'))
const AdminVideoLab     = lazy(() => import('@/pages/admin/VideoLab'))
const ExperienceLevels  = lazy(() => import('@/pages/admin/ExperienceLevels'))
const ContactRequests   = lazy(() => import('@/pages/admin/ContactRequests'))
const Contact           = lazy(() => import('@/pages/Contact'))
const NotFound          = lazy(() => import('@/pages/NotFound'))
const OrderLayout       = lazy(() => import('@/pages/order/OrderLayout'))
const OrderPage         = lazy(() => import('@/pages/order/OrderPage'))
const OrderTerms        = lazy(() => import('@/pages/order/OrderTerms'))
const OrderDpa          = lazy(() => import('@/pages/order/OrderDpa'))

// ── Equipment lazy ──────────────────────────────────────────────────────────
const EquipmentBookingPage = lazy(() => import('@/pages/equipment/EquipmentBookingPage'))
const AdminEquipmentPage   = lazy(() => import('@/pages/equipment/AdminEquipmentPage'))
const InventoryPage        = lazy(() => import('@/pages/equipment/InventoryPage'))
const ScanPage             = lazy(() => import('@/pages/equipment/ScanPage'))
const JoinScanPage         = lazy(() => import('@/pages/equipment/JoinScanPage'))
const PublicShopPage       = lazy(() => import('@/pages/equipment/PublicShopPage'))

export default function App() {
  return (
    // Honour the OS "reduce motion" setting in framer-motion animations (WCAG 2.3.3)
    <MotionConfig reducedMotion="user">
    <SchoolProvider>
    <AuthProvider>
    <MicrosoftAuthProvider>
      <BrowserRouter>
        <NotificationInit />
        <BugReportHighlighter />
        <FocusTarget />
        {/* Catches lazily loaded pages outside the layouts (shop, scanner, …) —
            without it, opening one from inside the app crashed (React #426) */}
        <Suspense fallback={<div className="min-h-screen bg-zinc-950" />}>
        <Routes>
          {/* ── Public ──────────────────────────────────────────────────── */}
          <Route path="/login"         element={<Login />} />
          <Route path="/signup"        element={<SchoolSignup />} />
          <Route path="/accept-invite" element={<AcceptInvite />} />

          {/* ── Post-login landing: waits for auth to settle, then redirects */}
          <Route path="/" element={<RoleRedirect />} />
          {/* ── Opened from a push notification while the app wasn't running */}
          <Route path="/open" element={<OpenNotificationLink />} />
          {/* ── Tapped NFC check-in tag: works signed out (goes to login and back) */}
          <Route path="/checkin/nfc" element={<ModuleGate module="academy"><NfcCheckIn /></ModuleGate>} />

          {/* ── Student ─────────────────────────────────────────────────── */}
          <Route element={<RoleRoute role={['student', 'admin']} skeleton={<StudentLayoutSkeleton />}><Suspense fallback={<StudentLayoutSkeleton />}><StudentLayout /></Suspense></RoleRoute>}>
            <Route path="/dashboard" element={<StudentDashboard />} />
            <Route path="/calendar"  element={<StudentCalendar />} />
            <Route path="/subjects"     element={<ModuleGate module="academy"><SubjectList /></ModuleGate>} />
            <Route path="/subjects/:id" element={<ModuleGate module="academy"><StudentSubjectDetail /></ModuleGate>} />
            <Route path="/guest-teachers" element={<ModuleGate module="academy"><StudentGuestTeachers /></ModuleGate>} />
            <Route path="/actors"         element={<ModuleGate module="academy"><ActorsLibrary /></ModuleGate>} />
            <Route path="/prizes"    element={<FeatureGate feature="prizes"><Prizes /></FeatureGate>} />
            <Route path="/checkin"              element={<ModuleGate module="academy"><CheckIn /></ModuleGate>} />
            <Route path="/assignments"           element={<StudentAssignments />} />
            <Route path="/profile"               element={<Profile />} />
            <Route path="/assignments/:id"       element={<AssignmentDetail />} />
            <Route path="/assignments/:id/test"  element={<TestTake />} />
            <Route path="/submissions/:id/results" element={<TestResults />} />
            <Route path="/room-booking" element={<RoomBooking standalone />} />
            <Route path="/booking"           element={<FeatureGate feature="booking"><Booking /></FeatureGate>} />
            <Route path="/booking/equipment" element={<FeatureGate feature="equipment"><EquipmentBookingPage /></FeatureGate>} />
            <Route path="/my-bookings"       element={<ModuleGate module={["academy", "rental_inventory"]}><MyBookings /></ModuleGate>} />
            <Route path="/resources"    element={<FeatureGate feature="resources"><StudentResources /></FeatureGate>} />
            <Route path="/chat"         element={<NavVisibilityGate featureId="chat" role="student" redirectTo="/dashboard"><ChatPage /></NavVisibilityGate>} />
            <Route path="/production"            element={<FeatureGate feature="production"><StudentProduction /></FeatureGate>} />
            <Route path="/production/planning"     element={<Navigate to="/production" replace />} />
            <Route path="/production/planning/:id" element={<FeatureGate feature="production"><ProductionEditor /></FeatureGate>} />
            <Route path="/guide"        element={<StudentGuide />} />
            <Route path="/videos"           element={<StudentVideoLibrary />} />
            <Route path="/videos/:id"       element={<VideoPlayer />} />
            <Route path="/video-lab"        element={<FeatureGate feature="video_lab"><VideoLab /></FeatureGate>} />
            <Route path="/video-lab/:id"    element={<FeatureGate feature="video_lab"><VideoLabPlayer /></FeatureGate>} />
            <Route path="/my-plan"          element={<MyPlan />} />
            <Route path="/production-period" element={<StudentProductionPeriod />} />
            <Route path="/semester"          element={<Navigate to="/dashboard" replace />} />
            <Route path="/food-boxes"        element={<FeatureGate feature="food_box"><FoodBoxOrder standalone /></FeatureGate>} />
            <Route path="/vehicles"          element={<FeatureGate feature="vehicles"><VehicleBooking /></FeatureGate>} />
            <Route path="/bug-reports"       element={<MyBugReports />} />
          </Route>

          {/* ── Teacher ─────────────────────────────────────────────────── */}
          <Route element={<RoleRoute role={['teacher', 'admin']}><Suspense fallback={<LoadingSpinner fullScreen />}><TeacherLayout /></Suspense></RoleRoute>}>
            <Route path="/teacher"                   element={<TeacherDashboard />} />
            <Route path="/teacher/students"          element={<ModuleGate module="academy"><Students /></ModuleGate>} />
            <Route path="/teacher/students/:uid"     element={<ModuleGate module="academy"><StudentDetail /></ModuleGate>} />
            <Route path="/teacher/lessons"           element={<Lessons />} />
            <Route path="/teacher/lessons/new"       element={<LessonBuilder />} />
            <Route path="/teacher/subjects"          element={<ModuleGate module="academy"><SubjectManager /></ModuleGate>} />
            <Route path="/teacher/subjects/:id"      element={<ModuleGate module="academy"><SubjectDetail /></ModuleGate>} />
            <Route path="/teacher/lessons/:id/edit"  element={<LessonBuilder />} />
            <Route path="/teacher/tests"                       element={<TestList />} />
            <Route path="/teacher/tests/new"                   element={<TestBuilder />} />
            <Route path="/teacher/tests/:id/edit"              element={<TestBuilder />} />
            <Route path="/teacher/tests/:testId/submissions"   element={<TestGrader />} />
            <Route path="/teacher/assignments"             element={<Assignments />} />
            <Route path="/teacher/assignments/new"        element={<AssignmentBuilder />} />
            <Route path="/teacher/assignments/:id/edit"   element={<AssignmentBuilder />} />
            <Route path="/teacher/checklists/new"         element={<ChecklistBuilder />} />
            <Route path="/teacher/checklists/:id/edit"    element={<ChecklistBuilder />} />
            <Route path="/teacher/profile"            element={<Profile />} />
            <Route path="/teacher/gradebook"         element={<GradeBook />} />
            <Route path="/teacher/prizes"            element={<FeatureGate feature="prizes" redirectTo="/teacher"><PrizeManager /></FeatureGate>} />
            <Route path="/teacher/room-bookings"     element={<FeatureGate feature="booking" redirectTo="/teacher"><BookingOverview /></FeatureGate>} />
            <Route path="/teacher/resources"         element={<FeatureGate feature="resources" redirectTo="/teacher"><TeacherResources /></FeatureGate>} />
            <Route path="/teacher/chat"              element={<NavVisibilityGate featureId="chat" role="teacher" redirectTo="/teacher"><ChatPage /></NavVisibilityGate>} />
            <Route path="/teacher/production"                   element={<FeatureGate feature="production" redirectTo="/teacher"><TeacherProduction /></FeatureGate>} />
            <Route path="/teacher/production/planning"         element={<Navigate to="/teacher/production" replace />} />
            <Route path="/teacher/production/planning/:id"     element={<FeatureGate feature="production" redirectTo="/teacher"><ProductionEditor /></FeatureGate>} />
            <Route path="/teacher/videos"             element={<FeatureGate feature="video_lab" redirectTo="/teacher"><TeacherVideoLibrary /></FeatureGate>} />
            <Route path="/teacher/videos/:id"         element={<FeatureGate feature="video_lab" redirectTo="/teacher"><VideoPlayer /></FeatureGate>} />
            <Route path="/teacher/video-lab"          element={<FeatureGate feature="video_lab" redirectTo="/teacher"><TeacherVideoLab /></FeatureGate>} />
            <Route path="/teacher/video-lab/:id"      element={<FeatureGate feature="video_lab" redirectTo="/teacher"><VideoLabPlayer /></FeatureGate>} />
            <Route path="/teacher/guide"                      element={<StudentGuide />} />
            <Route path="/teacher/students/:uid/plan"         element={<ModuleGate module="academy"><StudentPlan /></ModuleGate>} />
            <Route path="/teacher/semester-wheel"             element={<FeatureGate feature="semester" redirectTo="/teacher"><SemesterWheel /></FeatureGate>} />
            <Route path="/teacher/production-period"          element={<TeacherProductionPeriod />} />
            <Route path="/teacher/inventory"                  element={<FeatureGate feature="inventory" redirectTo="/teacher"><InventoryPage /></FeatureGate>} />
            <Route path="/teacher/equipment-requests"         element={<FeatureGate feature="equipment" redirectTo="/teacher"><EquipmentRequests /></FeatureGate>} />
            <Route path="/teacher/notebook"                   element={<ModuleGate module="academy"><Notebook /></ModuleGate>} />
            <Route path="/teacher/guest-teachers"            element={<ModuleGate module="academy"><GuestTeacherBank /></ModuleGate>} />
            <Route path="/teacher/actors"                    element={<ModuleGate module="academy"><ActorsLibrary /></ModuleGate>} />
            <Route path="/teacher/bug-reports"               element={<MyBugReports />} />
            <Route path="/teacher/my-bookings"               element={<ModuleGate module={["academy", "rental_inventory"]}><MyBookings /></ModuleGate>} />
            <Route path="/teacher/booking/equipment"         element={<FeatureGate feature="equipment" redirectTo="/teacher"><EquipmentBookingPage /></FeatureGate>} />
          </Route>

          {/* ── Admin ───────────────────────────────────────────────────── */}
          <Route element={<RoleRoute role="admin" skeleton={<AdminLayoutSkeleton />}><Suspense fallback={<AdminLayoutSkeleton />}><AdminLayout /></Suspense></RoleRoute>}>
            <Route path="/admin"           element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="/admin/dashboard"     element={<AdminDashboard />} />
            <Route path="/admin/users"         element={<UserManager />} />
            <Route path="/admin/cohorts"       element={<CohortManager />} />
            <Route path="/admin/cohorts/:id"   element={<CohortDetail />} />
            <Route path="/admin/school-info"   element={<SchoolInfo />} />
            <Route path="/admin/bookings"      element={<BookingHub />} />
            <Route path="/admin/food-box-orders" element={<FoodBoxOrders />} />
            <Route path="/admin/food-orders"    element={<Navigate to="/admin/food-box-orders" replace />} />
            <Route path="/admin/minivan"       element={<MinivanBookings />} />
            <Route path="/admin/email-config"  element={<EmailConfig />} />
            <Route path="/admin/preview"       element={<StudentPreview />} />
            <Route path="/admin/lessons"        element={<ModuleGate module="academy"><LessonCategories /></ModuleGate>} />
            <Route path="/admin/chat"          element={<ChatPage />} />
            <Route path="/admin/sharepoint"    element={<SharePointSettings />} />
            <Route path="/admin/calendar-sync" element={<OfficeCalendarSync />} />
            <Route path="/admin/guide"         element={<GuideEditor />} />
            <Route path="/admin/video-lab"     element={<AdminVideoLab />} />
            <Route path="/admin/video-lab/:id" element={<VideoLabPlayer />} />
            <Route path="/admin/nav-settings"       element={<NavSettings />} />
            <Route path="/admin/production-roles"   element={<ModuleGate module="production"><ProductionRoles /></ModuleGate>} />
            <Route path="/admin/semester-events"    element={<ModuleGate module="academy"><SemesterEvents /></ModuleGate>} />
            <Route path="/admin/qr-devices"         element={<FeatureGate feature="checkin_devices" redirectTo="/admin/dashboard"><QrDevices /></FeatureGate>} />
            <Route path="/admin/nfc-tags"           element={<FeatureGate feature="checkin_devices" redirectTo="/admin/dashboard"><NfcTags /></FeatureGate>} />
            <Route path="/admin/gdpr"               element={<GdprDashboard />} />
            <Route path="/admin/bug-reports"        element={<BugReportsPage />} />
            <Route path="/admin/client-errors"      element={<ClientErrorsPage />} />
            <Route path="/admin/contact-requests"   element={<ContactRequests />} />
            <Route path="/admin/experience-levels" element={<ModuleGate module="academy"><ExperienceLevels /></ModuleGate>} />
            <Route path="/admin/equipment"           element={<FeatureGate feature="equipment" redirectTo="/admin/dashboard"><AdminEquipmentPage /></FeatureGate>} />
            <Route path="/admin/inventory"           element={<FeatureGate feature="inventory" redirectTo="/admin/dashboard"><InventoryPage /></FeatureGate>} />
          </Route>

          {/* ── Equipment scanner (auth required, no layout) ─────────────── */}
          <Route path="/scan"            element={<ModuleGate module="rental_inventory"><JoinScanPage /></ModuleGate>} />
          <Route path="/scan/:sessionId" element={<ModuleGate module="rental_inventory"><ScanPage /></ModuleGate>} />

          {/* ── Public display (no auth) ────────────────────────────────── */}
          <Route path="/room-display" element={<ModuleGate module="academy"><RoomDisplay /></ModuleGate>} />
          <Route path="/qr-display"   element={<ModuleGate module="academy"><QrDisplay /></ModuleGate>} />
          <Route path="/privacy"      element={<PrivacyPolicy />} />
          <Route path="/contact"      element={<Contact />} />
          <Route path="/superadmin"   element={<SuperAdmin />} />
          {/* Order page and its terms: superadmin-only preview for now */}
          <Route path="/order" element={<OrderLayout />}>
            <Route index         element={<OrderPage />} />
            <Route path="terms"  element={<OrderTerms />} />
            <Route path="dpa"    element={<OrderDpa />} />
          </Route>
          <Route path="/upgrade"      element={<UpgradePage />} />
          <Route path="/shop"         element={<PublicShopGate><PublicShopPage /></PublicShopGate>} />

          {/* ── Fallback ────────────────────────────────────────────────── */}
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </MicrosoftAuthProvider>
    </AuthProvider>
    </SchoolProvider>
    </MotionConfig>
  )
}
