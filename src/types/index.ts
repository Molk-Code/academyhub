import type { Timestamp } from 'firebase/firestore'

// ─────────────────────────────────────────────────────────────────────────────
// Enums / union types
// ─────────────────────────────────────────────────────────────────────────────

export type UserRole = 'student' | 'teacher' | 'admin'

export type SubmissionStatus = 'draft' | 'submitted' | 'graded'

export type AssignmentType = 'practical' | 'test' | 'checklist'

export type QuestionType = 'multiple_choice' | 'multiple_select' | 'true_false' | 'short_answer' | 'ordering' | 'rating'

export type PointsReason = 'test_pass' | 'assignment_graded' | 'redemption' | 'bonus' | 'attendance' | 'absence_penalty'

export type ClaimStatus = 'pending' | 'fulfilled' | 'rejected'

export type EquipmentCondition = 'excellent' | 'good' | 'fair' | 'maintenance'

export type BookingStatus = 'requested' | 'approved' | 'rejected' | 'returned'

export type ResourceType = 'file' | 'video' | 'link' | 'youtube'

// ─────────────────────────────────────────────────────────────────────────────
// Embedded types
// ─────────────────────────────────────────────────────────────────────────────

export interface ResourceEmbed {
  type: ResourceType
  label: string
  url: string
  storagePath: string | null
}

export interface Question {
  id: string
  text: string
  type: QuestionType
  options: string[]            // for MC / MS / TF / ordering items
  correctAnswer: string        // for MC, TF, SA: index string or text
  correctAnswers?: string[]    // for multiple_select: array of index strings
  correctOrder?: string[]      // for ordering: correct sequence of option indices as strings
  ratingScale?: number         // for rating: max value (default 5)
  ratingLabels?: [string, string] // for rating: [low label, high label]
  points: number
}

export interface GradedAnswer {
  questionId: string
  answer?: string        // MC / TF / SA student answer
  answers?: string[]     // multiple_select student answers
  isCorrect: boolean | null  // null = pending (short_answer)
  pointsAwarded: number | null
}

export interface TestAnswer {
  questionId: string
  answer: string
  isCorrect: boolean | null
}

export interface TestDoc {
  id: string
  assignmentId: string
  title?: string
  subjectId?: string
  cohortId?: string
  questions: Question[]
  shuffleQuestions: boolean
  timeLimitMinutes: number | null
  maxAttempts: number
  isPublished?: boolean
  createdBy?: string
  createdAt?: import('firebase/firestore').Timestamp
}

export interface ChecklistItem {
  id: string
  text: string
}

export interface ChecklistAnswer {
  itemId: string
  checked: boolean
}

export interface ChecklistDoc {
  id: string
  assignmentId: string
  items: ChecklistItem[]
  isPublished?: boolean
  createdBy?: string
  createdAt?: import('firebase/firestore').Timestamp
}

// ─────────────────────────────────────────────────────────────────────────────
// Firestore document types
// ─────────────────────────────────────────────────────────────────────────────

export interface UserDoc {
  id:  string   // Firestore document ID (same as uid)
  uid: string
  email: string
  displayName: string
  role: UserRole
  roles: UserRole[]   // all roles this user can switch between
  avatarUrl: string | null
  cohortId: string | null
  enrolledAt: Timestamp
  totalPoints: number
  pointsRedeemed: number
  isActive: boolean
  bio?: string
  portfolioUrl?: string
  fcmTokens?: string[]
  schoolEmail?: string
  calendarColor?: string
  disabled?: boolean
  hasSeenWelcome?: boolean
  notifiedLevelIds?: string[]
}

export interface CohortDoc {
  id: string
  name: string
  startDate: Timestamp
  endDate: Timestamp
  teacherIds: string[]
  studentIds: string[]
  programYear: 1 | 2
  semesterStartDate?: string      // "YYYY-MM-DD" — Semester 1 start, overrides global
  semesterEndDate?: string        // "YYYY-MM-DD" — Semester 1 end
  semesterSem2StartDate?: string  // "YYYY-MM-DD" — Semester 2 start
  semesterSem2EndDate?: string    // "YYYY-MM-DD" — Semester 2 end
  color?: string
  archived?: boolean              // ended (class rollover): kept for history, hidden from pickers
  archivedAt?: Timestamp
  nextCohortId?: string           // the class its students moved on to
  previousCohortId?: string       // the class this one continued from
}

export interface ClassInviteDoc {
  id: string
  cohortId: string
  cohortName: string
  role: 'student'
  active: boolean
  createdBy: string
  createdAt: Timestamp
  useCount?: number
}

export interface SubjectResource {
  id: string
  type: 'link' | 'file'
  title: string
  url: string
  storagePath: string | null
}

export interface CurriculumItem {
  id: string
  order: number
  semester: number   // 1, 2, …
  title: string      // topic / module name
  content: string    // what is covered
  method: string     // how it's delivered – free text, e.g. "Lecture + Workshop"
  assignmentId?: string  // linked AssignmentDoc when method === 'Assignment'
}

export interface SubjectDoc {
  id: string
  title: string
  description: string
  color: string        // Tailwind bg class, e.g. 'bg-indigo-500'
  iconEmoji: string
  imageUrl?: string    // Cloudinary cover image; falls back to a `color` gradient
  imageFocus?: { x: number; y: number } | null  // framing point in % (object-position); null/absent = auto crop
  programYear: 1 | 2
  order: number
  createdBy: string
  curriculum: CurriculumItem[]
  resources: SubjectResource[]
  cohortIds?: string[] // empty/missing = visible to all cohorts
}

export interface ClassroomDoc {
  id: string
  name: string
  notes?: string
  order: number
}

export interface LessonBlockDoc {
  id: string
  name: string           // e.g. "Block 1"
  startTime: string      // "HH:MM"
  endTime: string        // "HH:MM"
  daysOfWeek: number[]   // 0=Sun 1=Mon … 6=Sat; empty = all days
  order: number
}

export interface LessonDoc {
  id: string
  subjectId: string
  categoryId?: string     // lesson category (e.g. "Theory", "Practical")
  cohortId: string
  title: string
  iconEmoji?: string
  description: string
  teacherId: string       // legacy – kept for backward compat
  teacherIds: string[]   // multi-teacher support
  guestTeacherIds?: string[]
  classroom: string
  startTime: Timestamp
  endTime: Timestamp
  isOnline: boolean
  resources: ResourceEmbed[]
  coveredCurriculumIds?: string[]   // curriculum item IDs covered in this lesson
  requiresPresence?: boolean        // false = no attendance scanning or absence penalty
  createdAt: Timestamp
  penaltiesAppliedAt?: Timestamp
  // NFC check-in is accepted only while this is open (teacher's "Open check-in")
  checkinWindow?: { opensAt: Timestamp; closesAt: Timestamp; openedBy: { uid: string; name: string } }
}

export interface SubjectTeacherDoc {
  id: string
  userId: string | null   // linked UserDoc uid (null for guest teachers)
  name: string
  title: string           // work title e.g. "Senior Cinematographer"
  description: string
  imageUrl: string | null
  storagePath: string | null
  portfolioUrl: string | null
  isGuest: boolean
  order: number
  expertise?: string
  guestTeacherId?: string
  bookingId?: string      // linked GuestTeacherBookingDoc id
}

export interface GuestTeacherBookingDoc {
  id: string
  guestTeacherId: string
  type: 'subject' | 'lesson'
  subjectId?: string
  subjectTitle?: string
  subjectTeacherId?: string
  lessonId?: string
  lessonTitle?: string
  lessonStart?: Timestamp
  lessonEnd?: Timestamp
  createdAt?: Timestamp
}

export interface GuestTeacherDocument {
  id: string
  name: string
  url: string
  storagePath: string
  mimeType: string
}

export interface GuestTeacherDoc {
  id: string
  name: string
  profilePictureUrl: string | null
  storagePath: string | null
  bio: string
  portfolioUrl: string | null
  notes: string
  expertise: string[]
  price: string
  location: string
  email?: string | null
  documents?: GuestTeacherDocument[]
  createdAt?: Timestamp
}

// Actors library: people students can cast, added by teachers
export interface ActorDoc {
  id: string
  name: string
  imageUrl: string | null
  storagePath: string | null
  location: string
  age: number | null
  email: string
  phone: string
  portfolioUrl: string
  createdBy: string
  createdAt?: Timestamp
  updatedAt?: Timestamp
}

export interface LessonCategoryDoc {
  id: string
  name: string
  color: string   // hex color e.g. "#f59e0b"
  order: number
}

export interface AssignmentDoc {
  id: string
  subjectId: string
  cohortId: string
  createdBy: string
  title: string
  description: string
  type: AssignmentType
  dueDate: Timestamp
  pointsValue: number
  passingScore: number | null   // null for practical
  resources: ResourceEmbed[]
  isPublished: boolean
  createdAt: Timestamp
}

export interface SubmissionDoc {
  id: string
  assignmentId: string
  studentId: string
  cohortId: string
  type: AssignmentType
  status: SubmissionStatus
  submittedAt: Timestamp | null
  gradedAt: Timestamp | null
  gradedBy: string | null
  score: number | null
  maxScore: number
  percentageScore: number | null
  passed: boolean | null
  feedback: string | null
  resources: ResourceEmbed[]     // student uploads
  testAnswers: GradedAnswer[] | null
  checklistAnswers?: ChecklistAnswer[] | null
  pointsAwarded: number | null
  attemptNumber: number
}

export interface PointsLogDoc {
  id: string
  studentId: string
  points: number
  reason: PointsReason
  referenceId: string
  awardedBy: string | null
  createdAt: Timestamp
}

export interface PrizeDoc {
  id: string
  title: string
  description: string
  imageUrl: string | null
  pointsCost: number
  quantity: number | null
  quantityClaimed: number
  isActive: boolean
  createdBy: string
  cohortIds: string[] | null
}

export interface PrizeClaimDoc {
  id: string
  prizeId: string
  studentId: string
  pointsSpent: number
  status: ClaimStatus
  claimedAt: Timestamp
  fulfilledAt: Timestamp | null
  fulfilledBy: string | null
  notes: string | null
}

export interface SubjectProgress {
  completed: number
  total: number
  percentage: number
}

export interface ProgressDoc {
  id: string
  studentId: string
  cohortId: string
  totalAssignments: number
  completedAssignments: number
  passedTests: number
  totalTests: number
  overallPercentage: number
  subjectProgress: Record<string, SubjectProgress>
  streakDays: number
  lastActivityAt: Timestamp
  updatedAt: Timestamp
}

// ── Equipment Booking System ──────────────────────────────────────────────────

export type EquipmentCategory = string

export interface EquipmentCategoryDoc {
  id: string
  name: string       // uppercase, e.g. "CAMERA"
  color: string      // tailwind-like color key, e.g. "blue"
  order: number
}
export type EquipmentBookingStatus = 'pending' | 'confirmed' | 'denied' | 'checked-out' | 'returned' | 'cancelled'
export type InventoryProjectStatus = 'active' | 'checked-out' | 'returned' | 'archived'
export type InventoryItemStatus = 'pending' | 'checked-out' | 'returned' | 'damaged' | 'missing'

export interface EquipmentDoc {
  id: string
  name: string
  category: EquipmentCategory
  description: string
  notes: string
  location: string
  priceExclVat: number
  priceInclVat: number
  available: number
  totalQuantity: number
  imageUrl: string              // main image (first of imageUrls)
  imageUrls?: string[]          // every image in display order; absent on older items
  qrCode: string
  gtinNo?: number               // equipment number inside its EAN-14 code (assigned on first EAN-14 label)
  plainLabelIsUnit1?: boolean   // the item's label without a unit number (from when it was a single item) is unit #1
  included: string[]
  linkUrl?: string              // product page elsewhere on the web, opened in a new tab
  accessoryIds?: string[]       // catalog items suggested when this one is added to the cart
  filmYear2Only: boolean
  allowedCohortIds?: string[]   // empty / absent = available to all
  requiresProduction?: boolean  // default true; false = bookable without a production
  maintenanceUnits?: number     // units away for service: can't be booked or checked out (= serviceUnits.length when that is set)
  maintenanceNote?: string      // why they're away, for a count without unit numbers (older entries)
  serviceUnits?: ServiceUnit[]  // which numbered units are away (#n as on the labels); that unit can't be checked out
  nextServiceDate?: string      // "YYYY-MM-DD": due for service from this day
  serviceIntervalMonths?: number // when set, logging a service suggests the next date this many months on
  isActive: boolean
  createdAt?: Timestamp
  updatedAt?: Timestamp
}

export interface EquipmentBookingItem {
  equipmentId: string
  equipmentName: string
  quantity: number
  kitId?: string      // booked as part of this kit (kits/{id})
  kitName?: string
  category?: string   // catalog category, stamped server-side when the booking is created
}

// Which catalog categories a staff member handles booking requests for
// (settings/equipment.responsibility[uid]). Unset = all categories.
export type EquipmentResponsibility = 'all' | 'none' | string[]

// One category's part of a booking, accepted or denied by whoever handles it
export interface BookingPartDecision {
  status: 'confirmed' | 'denied'
  byUid: string
  byName: string
  at?: Timestamp
  auto?: boolean   // denied because every item was marked not available
}

export interface EquipmentBookingDoc {
  id: string
  studentId: string
  studentName: string
  studentEmail: string
  cohortId: string
  projectName: string
  items: EquipmentBookingItem[]
  checkoutDate: string
  returnDate: string
  status: EquipmentBookingStatus
  teacherNotes: string
  linkedProjectId?: string   // set once "Set Up in Inventory" has created the inventory_projects doc
  linkedProjectIds?: string[]                        // every project set up from it (parts can go to different projects)
  categoryDecisions?: Record<string, BookingPartDecision>  // per-category accept/deny (decideEquipmentBookingParts)
  unavailableItems?: Record<string, { byUid: string; byName: string; at?: Timestamp }>  // bookingItemKey → marked not available (setEquipmentBookingItems)
  setUpCategories?: Record<string, string>           // category → project it was set up in
  closedByProject?: boolean  // closed automatically when its inventory project was archived/returned
  productionId?: string
  productionTitle?: string
  productionReadiness?: { score: number; hasBreakdown: boolean; hasCrew: boolean; hasCast: boolean; hasLocations: boolean; hasSchedule: boolean }
  createdAt?: Timestamp
  guestName?: string
  guestEmail?: string
  guestPhone?: string
  isGuest?: boolean
}

export interface EquipmentBookingMessageDoc {
  id: string
  senderId: string
  senderName: string
  senderRole: 'student' | 'staff'
  text: string
  createdAt?: Timestamp
}

export interface InventoryProjectDoc {
  id: string
  name: string
  borrowers: string[]
  borrowerIds: string[]
  equipmentManagerId: string
  equipmentManagerName: string
  cohortId: string
  checkoutDate: string
  returnDate: string
  status: InventoryProjectStatus
  bookingId?: string   // set when created via "Set Up in Inventory" from an equipment booking
  // Set by the requestEquipmentSignatures function when staff ask borrowers to sign
  signatureRequest?: { requestedAt?: Timestamp; requestedBy: string; requestedByName: string }
  pendingSignatureUids?: string[]   // asked to sign and not yet signed (server-maintained)
  createdAt?: Timestamp
  updatedAt?: Timestamp
}

// inventory_projects/{id}/signatures — server-written by signEquipmentContract
export interface EquipmentSignatureDoc {
  id: string
  uid: string
  typedName: string
  accountName: string
  email: string
  signedAt?: Timestamp
  contractHash: string
  snapshot: {
    legalText: string
    projectName: string
    dateFrom: string
    dateTo: string
    items: { id: string; name: string }[]
  }
  ip: string
  userAgent: string
  method: string
}

export interface InventoryItemDoc {
  id: string
  equipmentId: string
  equipmentName: string
  checkoutTimestamp: string
  checkinTimestamp: string
  status: InventoryItemStatus
  damageNotes: string
  assignedTo: string
  addonSessionId?: string
  addonDate?: string
  addonCollectedBy?: string
  addonManager?: string
  isManualEntry?: boolean
  unit?: number          // physical unit scanned out (e.g. 1 for "#1"), when the code carries one
}

/** A numbered unit away for service */
export interface ServiceUnit { unit: number; note?: string; since: string }

// equipment/{id}/maintenance/{logId}: what was done to an item, by whom
export type MaintenanceType = 'service' | 'repair' | 'inspection' | 'cleaning' | 'other'
export interface MaintenanceLogDoc {
  id: string
  date: string               // "YYYY-MM-DD"
  type: MaintenanceType
  note: string
  cost?: number | null       // optional, in the school's currency
  performedBy: string        // a name: staff, a service shop…
  unit?: number | null       // the numbered unit (#n); absent/null = the whole item
  backInUse?: boolean        // the unit came back from service with this entry
  nextServiceDate?: string | null // next service date set with this entry (null: none planned)
  createdBy?: string         // uid of who logged it
  createdAt?: Timestamp
}

// kits/{id}: a named set of catalog items booked and checked out together
// (e.g. "FX6 camera kit"). An item listed twice is two units of it.
export interface KitDoc {
  id: string
  name: string
  itemIds: string[]
  notes?: string
  imageUrl?: string
  createdAt?: Timestamp
  updatedAt?: Timestamp
}

export interface InventoryPresetItem {
  equipmentId: string
  equipmentName: string
  quantity: number
}

export interface InventoryPresetDoc {
  id: string
  name: string
  items: InventoryPresetItem[]
  createdAt?: Timestamp
  updatedAt?: Timestamp
}

// ── Attendance ────────────────────────────────────────────────────────────────

export interface AttendanceSessionDoc {
  id: string
  lessonId: string
  token: string
  expiresAt: Timestamp
  createdBy: string
  isActive: boolean
  createdAt: Timestamp
  displayDeviceId?: string | null
}

export interface QrDisplayDeviceDoc {
  id: string
  name: string
  isActive: boolean
  createdAt: Timestamp
  // Live session state — written by AttendancePanel, read by QrDisplay
  activeToken: string | null
  tokenExpiresAt: Timestamp | null
  activeLessonId: string | null
}

export interface AttendanceRecordDoc {
  studentId: string
  displayName: string
  checkedInAt: Timestamp
  sessionId?: string            // QR check-in
  method?: 'nfc'                // NFC check-in (functions/src/nfc.ts)
  assurance?: 'low' | 'high'
  tagId?: string
}

// nfc_tags/{tagId}: check-in tags a teacher puts on the table (functions/src/nfc.ts)
export interface NfcTagDoc {
  id: string
  name: string
  mode: 'static' | 'secure'     // static = NTAG 213 (test, low assurance); secure = NTAG 424 DNA SUN
  active: boolean
  cohortIds?: string[]          // empty = any class
  uid?: string                  // 14 hex chars; required for secure tags
  lastCounter: number
  schoolId?: string
  createdAt?: Timestamp
  createdBy?: string
  lastUsedAt?: Timestamp
}

export type NfcResultCode = 'ok' | 'already_checked_in' | 'window_closed' | 'no_lesson' | 'invalid_tag' | 'replayed' | 'not_allowed'

export interface NfcCheckInResult {
  result: NfcResultCode
  lessonId?: string
  lessonTitle?: string
  startTime?: number
  endTime?: number
  pointsAwarded?: number
  assurance?: 'low' | 'high'
}

// ── Room Booking ──────────────────────────────────────────────────────────────

export interface RoomAvailabilityWindow {
  id: string
  days: number[]      // JS weekday numbers: 0=Sun, 1=Mon … 6=Sat
  startTime: string   // "HH:MM"
  endTime: string     // "HH:MM"
  startDate: string   // "YYYY-MM-DD" — period start (inclusive); ignored when useSemesterDates=true
  endDate: string     // "YYYY-MM-DD" — period end (inclusive); ignored when useSemesterDates=true
  useSemesterDates?: boolean  // when true, startDate/endDate are replaced by the active semester dates
}

export interface RoomDoc {
  id: string
  name: string        // e.g. "Room A"
  description: string
  isActive: boolean
  order: number
  availability: RoomAvailabilityWindow[]  // empty = always available
}

export interface TimeBlockDoc {
  id: string
  label: string       // e.g. "09:00–11:00"
  startTime: string   // "HH:MM"
  endTime: string     // "HH:MM"
  days: number[]      // JS weekday numbers: 0=Sun, 1=Mon … 6=Sat
  order: number
}

export interface RoomBookingDoc {
  id: string
  roomId: string
  blockId?: string    // optional time block reference
  startTime: string   // "HH:MM" — the window's start time
  endTime: string     // "HH:MM" — the window's end time
  date: string        // "YYYY-MM-DD"
  studentId: string
  studentName: string
  createdAt: Timestamp
}

// ─────────────────────────────────────────────────────────────────────────────
// Auth / session types
// ─────────────────────────────────────────────────────────────────────────────

export interface AuthClaims {
  role: UserRole
  cohortId: string | null
}

export interface RoomBookingLimit {
  max: number | null          // null = unlimited
  period: 'day' | 'week'
}

export interface BookingSettingsDoc {
  id: string
  maxBookingsPerWeek: number | null  // room bookings per student per period; null = unlimited
  maxBookingsPeriod?: 'day' | 'week' // period the limit above applies to (default 'week')
  roomLimitsByCohort?: Record<string, RoomBookingLimit>  // per-class overrides of the rule above
  foodBoxLeadDays?: number           // working days in advance required for food box orders (default 5)
}

export interface VehicleDoc {
  id: string
  name: string
  isActive: boolean
  order?: number
  leadDays?: number  // working days in advance required to book (default 5)
}

export interface SemesterSettingsDoc {
  id: string
  startDate: string   // semester 1 start "YYYY-MM-DD"
  endDate: string     // semester 1 end   "YYYY-MM-DD"
  sem2Start?: string  // semester 2 start "YYYY-MM-DD"
  sem2End?: string    // semester 2 end   "YYYY-MM-DD"
}

// ── Chat ──────────────────────────────────────────────────────────────────────

export interface ChatAttachment {
  url: string
  name: string
  type: string   // MIME type
  size: number   // bytes
}

export interface ChatChannelDoc {
  id: string
  name: string
  description?: string
  order: number
  createdAt: Timestamp
  createdBy: string
  isPublic: boolean
  allowedRoles: UserRole[]
  allowedCohortIds: string[]
  allowedTeamIds: string[]    // production team IDs granted access
  memberIds: string[]
  isDM?: boolean
  lastMessageAt?: Timestamp
}

export interface Commandment {
  id: string
  text: string
  description?: string
  order: number
}

export interface ProductionTeamDoc {
  id: string
  cohortId: string
  name: string
  color: string         // hex color e.g. "#ef4444"
  emoji: string
  memberIds: string[]
  commandments: Commandment[]
  order: number
  createdAt: Timestamp
  createdBy: string
}

export interface ChatSettingsDoc {
  retentionDays: number | null  // null = keep forever
}

// ── Video ─────────────────────────────────────────────────────────────────────

export type VideoReviewStatus = 'pending' | 'reviewed'

export interface VideoDoc {
  id: string
  sharePointItemId: string
  name: string
  uploaderId: string
  uploaderName: string
  cohortId: string
  subjectId: string
  studentId: string
  durationSeconds: number | null
  fileSizeBytes: number
  mimeType: string
  thumbnailUrl: string | null
  createdAt: Timestamp
  reviewStatus: VideoReviewStatus
  grade: number | null
  gradedBy: string | null
  gradedAt: Timestamp | null
  feedback: string | null
}

export interface VideoCommentDoc {
  id: string
  videoId: string
  userId: string
  userName: string
  userAvatarUrl: string | null
  userRole: UserRole
  timestamp: number   // seconds
  text: string
  createdAt: Timestamp
}

// ── SharePoint / Microsoft Graph ──────────────────────────────────────────────

export interface SharePointConfigDoc {
  id: string
  tenantId: string
  clientId: string
  siteUrl: string
  siteId: string
  basePath: string
}

export interface ChatMessageDoc {
  id: string
  authorId: string
  authorName: string
  authorAvatarUrl: string | null
  content: string
  attachments: ChatAttachment[]
  reactions: Record<string, string[]>  // emoji → [userId, ...]
  createdAt: Timestamp
  editedAt?: Timestamp
}

// ── Absence Reports ───────────────────────────────────────────────────────────

export interface AbsenceReportDoc {
  id: string
  studentId: string
  studentName: string
  cohortId: string
  date: string          // YYYY-MM-DD
  type: 'full_day' | 'lesson'
  lessonId?: string
  lessonTitle?: string
  lessonStartTime?: string  // HH:mm
  lessonEndTime?: string    // HH:mm
  reason: string
  reportedAt: Timestamp
  status: 'pending' | 'reviewed'
}

// ── Food Box Orders ───────────────────────────────────────────────────────────

export interface FoodBoxOrderDoc {
  id: string
  studentId: string
  studentName: string
  cohortId: string | null
  date: string             // "YYYY-MM-DD"
  pickupTime?: string      // "HH:MM" — when food is picked up
  adminPickupTime?: string  // "HH:MM" — overridden by admin
  adminDate?: string        // "YYYY-MM-DD" — date overridden by admin
  pickupTimeModified?: boolean  // any admin schedule change
  // Morning coffee
  morningStudents: string[]
  morningDiet: string
  // Lunchbox
  lunchStudents: string[]
  lunchCanHeat: boolean | null
  lunchDiet: string
  // Dinnerbox
  dinnerStudents: string[]
  dinnerCanHeat: boolean | null
  dinnerDiet: string
  // Meta
  otherNotes: string
  contactPerson: string
  phoneNumber: string
  status: 'pending' | 'confirmed' | 'cancelled'
  createdAt: Timestamp
}

// ── Vehicle Bookings ──────────────────────────────────────────────────────────

export interface MinivanBookingDoc {
  id: string
  studentId: string
  studentName: string
  cohortId: string | null
  vehicle: string          // vehicle name
  dateFrom: string         // "YYYY-MM-DD"
  timeFrom: string         // "HH:MM"
  dateTo: string           // "YYYY-MM-DD"
  timeTo: string           // "HH:MM"
  adminTimeFrom?: string   // "HH:MM" — overridden by admin
  adminTimeTo?: string     // "HH:MM" — overridden by admin
  adminDateFrom?: string   // "YYYY-MM-DD" — overridden by admin
  adminDateTo?: string     // "YYYY-MM-DD" — overridden by admin
  scheduleModified?: boolean  // any admin schedule change (date or time)
  destination: string
  purpose: string
  driverName: string
  contactPerson: string
  phoneNumber: string
  notes: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: Timestamp
}

// ── Email Config ──────────────────────────────────────────────────────────────

export interface EmailConfigDoc {
  id: string
  foodBoxEmail: string     // recipient for food box orders
  minivanEmail: string     // recipient for minivan bookings
  fromName: string
  fromEmail: string        // verified sender address in Resend
}

// ── Team Resources ────────────────────────────────────────────────────────────

export interface ResourceFolderDoc {
  id: string
  name: string
  emoji: string
  cohortId: string | null
  createdBy: string
  createdAt: Timestamp
  order: number
}

export interface TeamResourceDoc {
  id: string
  title: string
  url: string
  type: ResourceType
  storagePath: string | null
  cohortId: string | null   // null = visible to all cohorts
  teamIds: string[] | null  // null = all teams / all students; otherwise specific team IDs
  folderId: string | null
  createdBy: string
  createdAt: Timestamp
  description?: string
}

// ── Video Lab (Beta) ──────────────────────────────────────────────────────────

export interface VideoLabDoc {
  id: string
  cloudinaryPublicId: string
  title: string
  description: string
  subjectId?: string
  uploaderId: string
  uploaderName: string
  duration: number   // seconds
  tags: string[]
  createdAt: Timestamp
}

export interface VideoLabCommentDoc {
  id: string
  text: string
  timestampSeconds: number
  userId: string
  userName: string
  createdAt: Timestamp
}

// ── Production Bible / Student Guide ─────────────────────────────────────────

export interface GuideSectionDoc {
  id: string
  title: string
  icon: string   // emoji
  order: number
  isPublished: boolean
}

export interface GuideArticleDoc {
  id: string
  sectionId: string
  title: string
  content: string  // markdown
  order: number
  isPublished: boolean
  updatedAt: Timestamp
}

export interface GuideContactDoc {
  id: string
  name: string
  role: string
  phone?: string
  email?: string
  order: number
}

// ── Semester Events (Annual Wheel) ───────────────────────────────────────────

export type SemesterEventCategory = string

export interface SemesterCategoryDoc {
  id: string
  name: string
  color: string   // hex e.g. '#3b82f6'
  createdAt: Timestamp
}

export interface SemesterEventDoc {
  id: string
  title: string
  description: string
  color: string             // hex e.g. '#3b82f6'
  startDate: string         // 'MM-DD'
  endDate: string           // 'MM-DD'
  category: SemesterEventCategory
  isActive: boolean
  createdBy: string
  createdAt: Timestamp
}

// ── Individual Development Plan (NOPRA) ───────────────────────────────────────

export type NopraStepKey = 'situation' | 'goal' | 'obstacles' | 'resources' | 'action' | 'evaluation'

export interface DevelopmentPlan {
  id: string          // = studentId
  studentId: string
  cohortId: string | null
  situation: string
  goal: string
  obstacles: string
  resources: string
  action: string
  evaluation: string
  updatedAt: Timestamp
  createdAt: Timestamp
  /** Steps a teacher last wrote; the student's next save of a step clears its entry */
  teacherEdits?: Partial<Record<NopraStepKey, PlanTeacherEdit>>
  /** Headline: the theme of this plan */
  title?: string
  /** When the Actions are due. No deadline, no reminder */
  actionDeadline?: PlanDeadline
}

export interface PlanDeadline {
  /** The reminder instant: date + time, or 08:00 that day when no time was set */
  at: Timestamp
  date: string          // 'YYYY-MM-DD'
  time: string | null   // 'HH:mm', or null for the whole day
  setBy: { uid: string; name: string }
}

export interface PlanTeacherEdit {
  uid: string
  name: string
  at: Timestamp
}

export interface PlanComment {
  id: string
  studentId: string
  teacherId: string
  teacherName: string
  teacherAvatarUrl: string | null
  step: NopraStepKey
  text: string
  createdAt: Timestamp
}

// ── Schools (multi-tenant registry) ──────────────────────────────────────────

export type SchoolStatus = 'active' | 'trial' | 'suspended'
export type SchoolTier   = 'studio' | 'academy' | 'campus' | 'rental'

export interface SchoolDoc {
  id: string              // = schoolId slug
  schoolId: string
  name: string
  status: SchoolStatus
  tier: SchoolTier
  isBeta: boolean
  onboardingDate: Timestamp
  contactEmail?: string
  // fields also used by SchoolContext (preserved)
  shortName?: string
  logoUrl?: string | null
  primaryColor?: string
  features?: Record<string, boolean>
  maxStudents?: number
  subscriptionStatus?: string
  storageQuotaGB?: number
  storageUsedBytes?: number
  roomDisplayUrl?: string
  productType?: 'education' | 'rental'
  /** Sellable modules; absent on legacy schools (tier decides) */
  modules?: { rentalInventory: boolean; production: boolean; academy: boolean }
  /** Public rental shop open to signed-out visitors: the school admin's choice (module-based schools; default off) */
  publicShop?: boolean
  /** The superadmin's override of the shop: 'on'/'off' wins over publicShop; absent leaves it to the school admin */
  publicShopOverride?: 'on' | 'off'
  /** The shop has a password (its hash is in shop_private/config, functions only) */
  shopLocked?: boolean
  /** Plan name shown in the superadmin */
  planName?: string
  /** Plan per module, from the order (functions/src/pricing.ts). Absent: no plan limits or plan features apply */
  planSelection?: Partial<Record<'academy' | 'production' | 'rentalInventory', string>>
  /** Asset limit (Rental & Inventory); absent = unlimited */
  maxAssets?: number
  /** Counted by functions (usage.ts) for schools with a plan */
  usage?: { assets?: number; students?: number; countedAt?: Timestamp }
  /** Old client-side shop password, no longer used (it was readable by anyone) */
  shopPassword?: string
}

export interface TeacherAssessment {
  id: string              // = studentId
  studentId: string
  strengths: string
  developments: string
  updatedBy: string
  updatedByName: string
  updatedAt: Timestamp
}

// ── Personal To-Do ────────────────────────────────────────────────────────────

export type TodoCategory = 'urgent' | 'todo'

export interface TodoDoc {
  id: string
  studentId: string
  title: string
  description: string
  category: TodoCategory
  isCompleted: boolean
  completedAt: Timestamp | null
  createdAt: Timestamp
  order: number
}

export interface PersonalEventDoc {
  id: string
  userId: string
  role: 'student' | 'teacher'
  title: string
  startTime: Timestamp
  endTime: Timestamp | null
  allDay: boolean
  location?: string
  notes?: string
  inviteeIds?: string[]
  organizerName?: string
  createdAt: Timestamp
}

// ── Office 365 calendar sync ──────────────────────────────────────────────────
// One doc per external Outlook calendar the admin has wired up via Power Automate.
// Each sync has its own webhook secret and maps to one CineForge cohort (or 'all').

export interface OfficeCalendarSyncDoc {
  id: string
  name: string                 // display name, e.g. "Åk 1 Film - Creating & Producing"
  cohortId: string | 'all'     // which CineForge calendar these events show up on
  enabled: boolean             // toggle in the app — webhook no-ops when off
  webhookSecret: string        // shared secret Power Automate sends as x-webhook-secret
  eventCount?: number
  lastReceivedAt?: Timestamp | null
  lastReconciledAt?: Timestamp | null   // last daily check-up run (reconcileOfficeCalendar)
  lastReconcile?: { deleted: number; added: number; updated: number }
  lastImportedAt?: Timestamp | null     // last manual .ics import (importCalendarIcs)
  lastImport?: { deleted: number; added: number; updated: number; by: string; byName: string }
  warnAfterDays?: number                // warn in the admin UI after this many silent days (default 3)
  createdAt: Timestamp
  createdBy: string
  updatedAt?: Timestamp
}

export interface SyncedEventDoc {
  id: string                   // `${syncId}_${externalEventId}`
  syncId: string
  cohortId: string | 'all'
  externalId: string
  title: string
  startTime: Timestamp
  endTime: Timestamp | null
  allDay: boolean
  location?: string | null
  source: 'office365'
  updatedAt: Timestamp
  // User-editable overrides (not touched by webhook)
  customTitle?: string | null
  customLocation?: string | null
  teacherIds?: string[]
  guestTeacherIds?: string[]
  notes?: string | null
  subjectId?: string | null
  categoryId?: string | null
  description?: string | null
  iconEmoji?: string | null
  isOnline?: boolean | null
  requireAttendance?: boolean
  classroom?: string | null
  coveredCurriculumIds?: string[]
}

// ── Production Planning ───────────────────────────────────────────────────────

export interface ProductionDoc {
  id: string
  title: string
  cohortId: string
  createdBy: string
  collaborators: string[]   // can edit
  viewerIds: string[]       // view-only (populated from team shares)
  sharedTeams: { teamId: string; teamName: string }[]
  sharedCohortIds?: string[] // view-only — other classes shared with, by cohort id
  isPublic: boolean         // kept in sync as (sharedCohortIds.length > 0), for legacy badges/checks
  createdAt: Timestamp
  updatedAt: Timestamp
  lastEditedBy?: string
  screenplayUrl?: string
  screenplayName?: string
  periodId?: string
  productionType?: 'period' | 'side' | 'custom'
  description?: string   // custom projects only — their sole content besides the title
  productionPeriodId?: string | null
  budgetLimit?: number
}

export interface ProductionLocationDoc {
  id: string
  scriptName?: string // how this location reads in the script (e.g. "CHURCH")
  name: string         // real-world venue name
  address: string      // street address
  zipCode?: string     // postal / zip code
  state?: string       // city / municipality / region
  notes?: string
}

export interface ProductionSceneDoc {
  id: string
  sceneNumber: number
  dayNight: 'Day' | 'Night'
  intExt: 'INT' | 'EXT'
  location: string
  locationId?: string   // reference to ProductionLocationDoc.id
  description: string
  castIds: number[]
  pages?: number        // eighths of a script page: 1=1/8, 8=1 page, 9=1 1/8, etc.
  costumeIds?: string[] // refs into productions/{id}/costumes
  makeupIds?: string[]  // refs into productions/{id}/makeup
  propsIds?: string[]   // refs into productions/{id}/props
  notes: string
}

export interface ProductionCastDoc {
  id: string
  characterName: string
  actorName: string
  castId: number
  scenes: number[]
}

export interface ProductionShotDoc {
  id: string
  sceneId: string
  shotNumber: number
  subject: string
  size: string
  angle: string
  movement: string
  notes: string
}

export interface ProductionCostumeDoc {
  id: string
  order: number
  characterName: string   // character (or item, for props) this entry is for
  description: string
  responsible: string
  notes: string
}

export type ProductionMakeupDoc = ProductionCostumeDoc
export type ProductionPropsDoc  = ProductionCostumeDoc

export interface LocationMove {
  id: string
  afterSceneId: string  // scene doc id, or '__start__' for before first scene
  minutes: number
  note?: string
}

export interface ProductionShootingDayDoc {
  id: string
  dayNumber: number
  date: string
  workHours: string   // legacy display string e.g. "08:00–17:00"
  startTime?: string  // "HH:mm"
  endTime?: string    // "HH:mm"
  rtsTime?: string      // "HH:mm" — ready to shoot
  lunchStart?: string   // "HH:mm" — lunch break start
  lunchDuration?: number // minutes
  sceneIds: string[]
  notes: string
  locationMoves?: LocationMove[]
}

export interface CrewRoleDoc {
  id: string
  name: string
  order: number
  dayRate?: number
}

export interface ProductionCrewAssignmentDoc {
  id: string
  roleId: string
  roleName: string
  assignedUid?: string | null
  assignedName: string
}

export interface ProductionFeedbackDoc {
  id: string
  tab: string
  comment: string
  teacherId: string
  teacherName: string
  createdAt: Timestamp
}

// ── Production Period ─────────────────────────────────────────────────────────

export interface ProductionPeriodDoc {
  id: string
  title: string
  cohortId: string
  startDate: string      // yyyy-MM-dd
  endDate: string        // yyyy-MM-dd
  workingDays: string[]  // list of available shooting dates (yyyy-MM-dd)
  createdBy: string
  notes: string
  budgetPerProduction?: number
  budgetCurrency?: string
  budgetNotes?: string
}

export interface PeriodAllocationDoc {
  id: string
  productionId: string
  productionTitle: string  // denormalized
  date: string             // yyyy-MM-dd
  startTime: string        // HH:mm
  endTime: string          // HH:mm
  location: string
  crewNeeded: string[]     // user uids
  notes: string
  color: string            // hex, auto-assigned per production
}


// ── Meeting Agenda ────────────────────────────────────────────────────────────

export interface MeetingDoc {
  id: string
  title: string
  date: Timestamp
  cohortId: string
  status: 'draft' | 'published' | 'in-progress' | 'completed' | 'archived'
  createdBy: string
  collaboratorIds: string[]
  minutesNotes: string
  isRecurring: boolean
  recurringDay?: string
  recurringTime?: string
  createdAt: Timestamp
  publishedAt?: Timestamp
}

export interface MeetingItemDoc {
  id: string
  type: 'info' | 'discussion' | 'reminder' | 'decision'
  title: string
  body: string
  addedBy: string
  addedByName: string
  order: number
  isDone: boolean
  comments: Array<{ uid: string; name: string; text: string; createdAt: any }>
  decisionOutcome: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ── Notification inbox ───────────────────────────────────────────────────────

export interface NotificationDoc {
  id: string
  uid: string
  title: string
  body: string
  url?: string
  isRead: boolean
  createdAt: Timestamp
  type?: string
  levelName?: string
}

export interface ExperienceLevel {
  id: string
  name: string
  pointsRequired: number
}
