import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'crypto'
import { functions, db, LIMITS, REGION, SCHOOL_ID, requireMember, allow, requireAllowed } from './lib'
import { Timestamp } from 'firebase-admin/firestore'
import { checkLevelUp } from './points'
import { writePoints } from './jobs'

// ─────────────────────────────────────────────────────────────────────────────
// NFC check-in for lessons, alongside the rotating QR code (calendar.ts).
//
// Tags are not tied to a room: a teacher puts one on the table, and the lesson
// is picked by server time and the student's class, while the teacher has a
// check-in window open on it (lessons/{id}.checkinWindow).
//
// nfc_tags/{tagId}
//   static: NTAG 213, URL ?tag=<id>, optionally with the UID and counter mirror
//           (&u=<14 hex>&n=<6 hex>). The mirror is unsigned, so the counter check
//           is a soft check only: assurance 'low'.
//   secure: NTAG 424 DNA with SDM/SUN (NXP AN12196), URL ?t=<tagId>&p=<PICCData>&c=<MAC>.
//           The encrypted PICCData carries the UID and a read counter, and the
//           MAC proves the tag made it: assurance 'high'. Each tag has its own
//           keys, generated here (createSecureNfcTag) and kept in
//           nfc_tag_keys/{tagId}, which no client can read or write; t says
//           whose keys to use before p is decrypted.
// ─────────────────────────────────────────────────────────────────────────────

const TAG_ID = /^[A-Za-z0-9_-]{1,64}$/

// ── SUN / SDM crypto (AES mode) ──────────────────────────────────────────────

const HEX = /^[0-9a-fA-F]+$/
const isHex = (s: unknown, len: number): s is string => typeof s === 'string' && s.length === len && HEX.test(s)

export function keyFromHex(hex: string | undefined): Buffer | null {
  return hex && isHex(hex.trim(), 32) ? Buffer.from(hex.trim(), 'hex') : null
}

function aesEcbBlock(key: Buffer, block: Buffer): Buffer {
  const c = createCipheriv('aes-128-ecb', key, null)
  c.setAutoPadding(false)
  return Buffer.concat([c.update(block), c.final()])
}

// Doubling in GF(2^128) for the CMAC subkeys
function dbl(b: Buffer): Buffer {
  const out = Buffer.alloc(16)
  for (let i = 0; i < 16; i++) out[i] = ((b[i] << 1) | (i < 15 ? b[i + 1] >> 7 : 0)) & 0xff
  if (b[0] & 0x80) out[15] ^= 0x87
  return out
}

/** AES-CMAC (NIST SP 800-38B / RFC 4493), full 16 bytes */
export function aesCmac(key: Buffer, msg: Buffer): Buffer {
  const l = aesEcbBlock(key, Buffer.alloc(16))
  const k1 = dbl(l)
  const k2 = dbl(k1)
  const n = Math.max(1, Math.ceil(msg.length / 16))
  const complete = msg.length > 0 && msg.length % 16 === 0
  const last = Buffer.alloc(16)
  if (complete) {
    msg.copy(last, 0, (n - 1) * 16)
    for (let i = 0; i < 16; i++) last[i] ^= k1[i]
  } else {
    const rest = msg.subarray((n - 1) * 16)
    rest.copy(last)
    last[rest.length] = 0x80
    for (let i = 0; i < 16; i++) last[i] ^= k2[i]
  }
  let x: Buffer = Buffer.alloc(16)
  for (let b = 0; b < n - 1; b++) {
    const y = Buffer.alloc(16)
    for (let i = 0; i < 16; i++) y[i] = x[i] ^ msg[b * 16 + i]
    x = aesEcbBlock(key, y)
  }
  const y = Buffer.alloc(16)
  for (let i = 0; i < 16; i++) y[i] = x[i] ^ last[i]
  return aesEcbBlock(key, y)
}

export interface PiccData { uid: string; counter: number }

/**
 * Decrypt the 16-byte encrypted PICCData (AES-128-CBC, zero IV, SDM meta read
 * key). Tag byte: bit 7 = UID mirrored, bit 6 = counter mirrored, low nibble =
 * UID length (7). Returns null for anything that isn't a well-formed PICCData.
 */
export function decryptPiccData(metaReadKey: Buffer, encHex: string): PiccData | null {
  if (!isHex(encHex, 32)) return null
  const d = createDecipheriv('aes-128-cbc', metaReadKey, Buffer.alloc(16))
  d.setAutoPadding(false)
  const plain = Buffer.concat([d.update(Buffer.from(encHex, 'hex')), d.final()])
  const tag = plain[0]
  if (!(tag & 0x80) || !(tag & 0x40) || (tag & 0x0f) !== 7) return null
  const uid = plain.subarray(1, 8).toString('hex').toUpperCase()
  const counter = plain[8] | (plain[9] << 8) | (plain[10] << 16)   // little endian
  return { uid, counter }
}

/** Session MAC key: CMAC(file read key, SV2), SV2 = 3CC300010080 || UID || counter (LE), zero-padded to 16 */
export function sessionMacKey(fileReadKey: Buffer, picc: PiccData): Buffer {
  const ctr = Buffer.from([picc.counter & 0xff, (picc.counter >> 8) & 0xff, (picc.counter >> 16) & 0xff])
  const sv2 = Buffer.concat([Buffer.from('3CC300010080', 'hex'), Buffer.from(picc.uid, 'hex'), ctr])
  return aesCmac(fileReadKey, Buffer.concat([sv2, Buffer.alloc(16 - sv2.length)]))
}

/** SDMMAC as mirrored on the tag: the bytes at odd indices of the 16-byte CMAC */
export function sdmMac(fileReadKey: Buffer, picc: PiccData, macInput = ''): Buffer {
  const full = aesCmac(sessionMacKey(fileReadKey, picc), Buffer.from(macInput, 'ascii'))
  return Buffer.from([1, 3, 5, 7, 9, 11, 13, 15].map(i => full[i]))
}

/** Constant-time comparison of the MAC from the URL with the expected one */
export function verifySdmMac(fileReadKey: Buffer, picc: PiccData, macHex: string, macInput = ''): boolean {
  if (!isHex(macHex, 16)) return false
  return timingSafeEqual(sdmMac(fileReadKey, picc, macInput), Buffer.from(macHex, 'hex'))
}

// ── Check-in ────────────────────────────────────────────────────────────────

export type NfcResultCode =
  | 'ok' | 'already_checked_in' | 'window_closed' | 'no_lesson'
  | 'invalid_tag' | 'replayed' | 'not_allowed'

export interface NfcCheckInResult {
  result: NfcResultCode
  lessonId?: string
  lessonTitle?: string
  startTime?: number   // ms
  endTime?: number
  pointsAwarded?: number
  assurance?: 'low' | 'high'
}

interface NfcInput { tag?: unknown; t?: unknown; u?: unknown; n?: unknown; p?: unknown; c?: unknown; simulate?: unknown }

/** Same rule as resolveFeature(school, 'checkin_devices') in src/lib/features.ts (Campus excluded) */
export function checkinDevicesOn(s: FirebaseFirestore.DocumentData): boolean {
  const override = s.features?.checkin_devices
  if (override === false) return false
  if (override === true) return true
  if (s.modules) return s.modules.academy === true
  return !s.tier || s.tier === 'studio' || s.tier === 'academy'
}

type ResolvedTag = { ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData; counter: number | null; assurance: 'low' | 'high'; bindUid?: string }

async function resolveTag(input: NfcInput, simulate: boolean): Promise<ResolvedTag | null> {
  // secure: NTAG 424 DNA, ?t=<tagId>&p=&c= with the tag's own keys
  if (input.p !== undefined || input.c !== undefined) {
    if (typeof input.t !== 'string' || !TAG_ID.test(input.t) || !isHex(input.p, 32) || !isHex(input.c, 16)) return null
    const [snap, keySnap] = await Promise.all([
      db.collection('nfc_tags').doc(input.t).get(),
      db.collection('nfc_tag_keys').doc(input.t).get(),
    ])
    const data = snap.data()
    const keys = keySnap.data()
    if (!data || data.mode !== 'secure' || !keys) return null
    const metaKey = keyFromHex(keys.metaReadKey)
    const fileKey = keyFromHex(keys.fileReadKey)
    if (!metaKey || !fileKey) return null
    const picc = decryptPiccData(metaKey, input.p)
    if (!picc || !verifySdmMac(fileKey, picc, input.c)) return null
    // The first valid tap binds the chip's UID; after that only that chip
    if (data.uid && String(data.uid).toUpperCase() !== picc.uid) return null
    return { ref: snap.ref, data, counter: picc.counter, assurance: 'high', bindUid: data.uid ? undefined : picc.uid }
  }

  // static: NTAG 213, ?tag=<id>[&u=<uid>&n=<counter>]
  if (typeof input.tag !== 'string' || !TAG_ID.test(input.tag)) return null
  const snap = await db.collection('nfc_tags').doc(input.tag).get()
  if (!snap.exists) return null
  const data = snap.data()!
  // Admin "Simulate tap" on a secure tag: no crypto, recorded as low assurance
  if (data.mode === 'secure' && !simulate) return null
  let counter: number | null = null
  if (input.n !== undefined || input.u !== undefined) {
    if (!isHex(input.n, 6) || !isHex(input.u, 14)) return null
    if (data.uid && String(data.uid).toUpperCase() !== String(input.u).toUpperCase()) return null
    counter = parseInt(input.n, 16)
  }
  return { ref: snap.ref, data, counter, assurance: 'low' }
}

type LessonPick = { kind: 'open'; id: string; data: FirebaseFirestore.DocumentData } | { kind: 'closed' | 'none'; id?: string; data?: FirebaseFirestore.DocumentData }

const ms = (t: unknown) => (t as Timestamp | undefined)?.toMillis?.() ?? 0

// The student's lesson right now: one of their class with an open window; else
// a lesson of theirs going on now (window_closed); else none.
/** What currentLesson saw, for the no_lesson diagnostic log: ids and counts only, nothing personal. */
export interface LessonDiag {
  step: 'no_cohort' | 'no_ongoing' | 'ongoing_window_shut' | 'found'
  userCohortId: string | null
  anyCohort: boolean
  windowNotExpired: number      // query: checkinWindow.closesAt >= now
  windowOpened: number          // ... and checkinWindow.opensAt <= now
  presenceRequired: number      // ... and requiresPresence !== false
  cohortMatched: number         // ... and cohortId is the student's or 'all'
  openWindowCohortIds: string[] // cohortId of each lesson left after the presence filter
  nearInTimeRange: number       // fallback query: class or 'all', startTime now-12h .. now+30min
  ongoing: number               // ... ongoing and requiresPresence !== false
}

async function currentLesson(cohortId: string | null, nowMs: number, anyCohort: boolean): Promise<LessonPick & { diag: LessonDiag }> {
  const now = Timestamp.fromMillis(nowMs)
  const openSnap = await db.collection('lessons').where('checkinWindow.closesAt', '>=', now).get()
  const opened = openSnap.docs.filter(d => ms(d.data().checkinWindow?.opensAt) <= nowMs)
  const presence = opened.filter(d => d.data().requiresPresence !== false)
  // 'all' is a lesson for every class (e.g. from the calendar sync), as elsewhere in the app
  const open = presence
    .filter(d => anyCohort || (cohortId && (d.data().cohortId === cohortId || d.data().cohortId === 'all')))
    // the student's own class before 'all', then the one closest to its start
    .sort((a, b) =>
      Number(a.data().cohortId !== cohortId) - Number(b.data().cohortId !== cohortId) ||
      Math.abs(ms(a.data().startTime) - nowMs) - Math.abs(ms(b.data().startTime) - nowMs))
  const diag: LessonDiag = {
    step: 'found', userCohortId: cohortId, anyCohort,
    windowNotExpired: openSnap.size, windowOpened: opened.length, presenceRequired: presence.length, cohortMatched: open.length,
    openWindowCohortIds: presence.slice(0, 20).map(d => String(d.data().cohortId ?? '(none)')),
    nearInTimeRange: 0, ongoing: 0,
  }
  if (open.length) return { kind: 'open', id: open[0].id, data: open[0].data(), diag }
  if (!cohortId) return { kind: 'none', diag: { ...diag, step: 'no_cohort' } }

  const near = await db.collection('lessons')
    .where('cohortId', 'in', [cohortId, 'all'])
    .where('startTime', '>=', Timestamp.fromMillis(nowMs - 12 * 3600_000))
    .where('startTime', '<=', Timestamp.fromMillis(nowMs + 30 * 60_000))
    .get()
  const ongoingDocs = near.docs.filter(d => {
    const l = d.data()
    return l.requiresPresence !== false && ms(l.startTime) - 30 * 60_000 <= nowMs && nowMs <= Math.max(ms(l.endTime), ms(l.startTime))
  })
  diag.nearInTimeRange = near.size; diag.ongoing = ongoingDocs.length
  const ongoing = ongoingDocs[0]
  return ongoing ? { kind: 'closed', id: ongoing.id, data: ongoing.data(), diag: { ...diag, step: 'ongoing_window_shut' } } : { kind: 'none', diag: { ...diag, step: 'no_ongoing' } }
}

// Points for a check-in, through the same idempotent path as the QR check-in
// (one points_log row per student and lesson). Safe to call again: on a retry
// after a failed award it heals, otherwise it changes nothing.
async function awardAttendancePoints(uid: string, lessonId: string, points: number): Promise<void> {
  if (points <= 0) return
  const res = await writePoints([{ studentId: uid, points, reason: 'attendance', referenceId: lessonId }])
  const newTotal = ((await db.collection('users').doc(uid).get()).data()?.totalPoints ?? 0) as number
  if (res.applied.length || res.skipped.length) await checkLevelUp(uid, newTotal)
}

export async function runNfcCheckIn(uid: string, role: string | undefined, input: NfcInput, nowMs = Date.now()): Promise<NfcCheckInResult> {
  const simulate = input.simulate === true && role === 'admin'

  const [schoolSnap, userSnap] = await Promise.all([
    db.collection('schools').doc(SCHOOL_ID).get(),
    db.collection('users').doc(uid).get(),
  ])
  if (!checkinDevicesOn(schoolSnap.data() ?? {})) return { result: 'not_allowed' }

  const tag = await resolveTag(input, simulate)
  if (!tag || tag.data.active === false) return { result: 'invalid_tag' }

  const user = userSnap.data() ?? {}
  const cohortId: string | null = user.cohortId ?? null
  const allowed: string[] = Array.isArray(tag.data.cohortIds) ? tag.data.cohortIds : []
  const cohortOk = !allowed.length || simulate || (!!cohortId && allowed.includes(cohortId))

  // Only an admin's simulated tap without a class of their own may use any open lesson
  const pick: LessonPick & { diag?: LessonDiag } = cohortOk ? await currentLesson(cohortId, nowMs, simulate && !cohortId) : { kind: 'none' as const }
  const lessonInfo = (id?: string, l?: FirebaseFirestore.DocumentData) => (id && l ? {
    lessonId: id, lessonTitle: String(l.title ?? ''), startTime: ms(l.startTime), endTime: ms(l.endTime),
  } : {})
  const info = lessonInfo(pick.id, pick.data)

  const settingsSnap = await db.collection('settings').doc('attendance').get()
  const pointsPerCheckIn: number = settingsSnap.exists ? (settingsSnap.data()?.pointsPerCheckIn ?? 0) : 0
  const attendanceRef = pick.id ? db.collection('lessons').doc(pick.id).collection('attendance').doc(uid) : null

  // One transaction for the counter and the attendance write, so a replayed URL
  // can never succeed twice. Every valid tap with a counter consumes it, even
  // when it can't check in (window closed, no lesson): the student taps again.
  const outcome = await db.runTransaction(async tx => {
    const [tagNow, existing] = await Promise.all([tx.get(tag.ref), attendanceRef ? tx.get(attendanceRef) : Promise.resolve(null)])
    const already = !!existing?.exists
    const last = tagNow.data()?.lastCounter
    if (tag.counter !== null && typeof last === 'number' && tag.counter <= last) {
      // A reload of the URL that already checked this student in is not an error
      return already ? 'already_checked_in' as const : 'replayed' as const
    }
    const tagUpdate: Record<string, unknown> = { lastUsedAt: Timestamp.now() }
    if (tag.counter !== null) tagUpdate.lastCounter = tag.counter
    if (tag.bindUid) tagUpdate.uid = tag.bindUid
    tx.update(tag.ref, tagUpdate)

    if (!cohortOk) return 'not_allowed' as const
    if (pick.kind === 'none') return 'no_lesson' as const
    if (pick.kind === 'closed') return 'window_closed' as const
    if (already) return 'already_checked_in' as const
    tx.set(attendanceRef!, {
      studentId:     uid,
      displayName:   user.displayName ?? 'Student',
      checkedInAt:   Timestamp.now(),
      pointsAwarded: pointsPerCheckIn,
      method:        'nfc',
      assurance:     tag.assurance,
      tagId:         tag.ref.id,
      ...(simulate ? { simulated: true } : {}),
    })
    return 'ok' as const
  })

  if (outcome === 'ok' || outcome === 'already_checked_in') {
    // On already_checked_in this heals an award that failed after an earlier check-in
    await awardAttendancePoints(uid, pick.id!, pointsPerCheckIn)
  }
  if (outcome === 'ok') return { result: 'ok', ...info, pointsAwarded: pointsPerCheckIn, assurance: tag.assurance }
  if (outcome === 'no_lesson' || outcome === 'window_closed') {
    // Diagnostic: which step found nothing. Ids and counts only: no uid, names or tag data.
    console.log(`nfcCheckIn ${outcome}`, JSON.stringify({ nowIso: new Date(nowMs).toISOString(), tagCohortIds: allowed, ...pick.diag }))
  }
  if (outcome === 'not_allowed') return { result: 'not_allowed' }
  return { result: outcome, ...info }
}

export const nfcCheckIn = functions.region(REGION)
  .runWith(LIMITS)
  .https.onCall(async (data, context): Promise<NfcCheckInResult> => {
    const uid = await requireMember(context)
    if (!(await allow(uid, 'nfc_checkin', 10))) {
      throw new functions.https.HttpsError('resource-exhausted', 'Too many attempts — wait a minute and try again.')
    }
    try {
      return await runNfcCheckIn(uid, context.auth?.token.role as string | undefined, (data ?? {}) as NfcInput)
    } catch (err: any) {
      // Never pass crypto or lookup details back to the client
      console.error('nfcCheckIn error:', err?.code, err?.message)
      throw new functions.https.HttpsError('internal', 'Check-in failed. Try again.')
    }
  })

// ── Secure tag keys (admin) ──────────────────────────────────────────────────

export interface SecureTagKeys { tagId: string; metaReadKey: string; fileReadKey: string }

const newKey = () => randomBytes(16).toString('hex').toUpperCase()

function requireAdmin(context: functions.https.CallableContext): string {
  if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in required.')
  if (context.auth.token.role !== 'admin') throw new functions.https.HttpsError('permission-denied', 'Only admins can manage NFC tags.')
  return context.auth.uid
}

/** A secure tag with its own fresh keys. The keys are returned once and never again. */
export async function createSecureTag(adminUid: string, input: { name?: unknown; cohortIds?: unknown }): Promise<SecureTagKeys> {
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 120) : ''
  if (!name) throw new functions.https.HttpsError('invalid-argument', 'Give the tag a name.')
  const cohortIds = Array.isArray(input.cohortIds) ? input.cohortIds.filter((c): c is string => typeof c === 'string').slice(0, 50) : []
  const tagRef = db.collection('nfc_tags').doc()
  const keys = { metaReadKey: newKey(), fileReadKey: newKey() }
  const batch = db.batch()
  batch.set(tagRef, {
    name, mode: 'secure', active: true, cohortIds, lastCounter: 0, keyVersion: 1,
    schoolId: SCHOOL_ID, createdAt: Timestamp.now(), createdBy: adminUid,
  })
  batch.set(db.collection('nfc_tag_keys').doc(tagRef.id), { ...keys, version: 1, createdAt: Timestamp.now(), createdBy: adminUid })
  await batch.commit()
  return { tagId: tagRef.id, ...keys }
}

/**
 * New keys for a secure tag. Taps from the chip as written now stop verifying
 * at once; it works again once rewritten with the new keys. The UID binding
 * is cleared so the rewritten (or a replacement) chip binds on its first tap;
 * lastCounter stays, as the chip's read counter carries on across a rewrite.
 */
export async function regenerateTagKeys(adminUid: string, tagId: unknown): Promise<SecureTagKeys> {
  if (typeof tagId !== 'string' || !TAG_ID.test(tagId)) throw new functions.https.HttpsError('invalid-argument', 'Unknown tag.')
  const tagRef = db.collection('nfc_tags').doc(tagId)
  const keys = { metaReadKey: newKey(), fileReadKey: newKey() }
  await db.runTransaction(async tx => {
    const keysRef = db.collection('nfc_tag_keys').doc(tagId)
    const [tag, old] = await Promise.all([tx.get(tagRef), tx.get(keysRef)])
    if (!tag.exists || tag.data()?.mode !== 'secure') throw new functions.https.HttpsError('not-found', 'Unknown secure tag.')
    const version = Math.max(tag.data()?.keyVersion ?? 0, old.data()?.version ?? 0) + 1
    tx.update(tagRef, { keyVersion: version, uid: null, keysRotatedAt: Timestamp.now() })
    tx.set(keysRef, { ...keys, version, createdAt: Timestamp.now(), createdBy: adminUid })
  })
  return { tagId, ...keys }
}

export const createSecureNfcTag = functions.region(REGION).runWith(LIMITS).https.onCall(async (data, context) => {
  const uid = requireAdmin(context)
  await requireAllowed(uid, 'nfc_keys', 10)
  return createSecureTag(uid, (data ?? {}) as { name?: unknown; cohortIds?: unknown })
})

export const regenerateNfcTagKeys = functions.region(REGION).runWith(LIMITS).https.onCall(async (data, context) => {
  const uid = requireAdmin(context)
  await requireAllowed(uid, 'nfc_keys', 10)
  return regenerateTagKeys(uid, (data ?? {}).tagId)
})

/** Deletes a tag and its keys. Attendance already recorded with the tag is kept. */
export async function deleteTag(tagId: unknown): Promise<{ deleted: true }> {
  if (typeof tagId !== 'string' || !TAG_ID.test(tagId)) throw new functions.https.HttpsError('invalid-argument', 'Unknown tag.')
  const tagRef = db.collection('nfc_tags').doc(tagId)
  if (!(await tagRef.get()).exists) throw new functions.https.HttpsError('not-found', 'Unknown tag.')
  const batch = db.batch()
  batch.delete(tagRef)
  batch.delete(db.collection('nfc_tag_keys').doc(tagId))
  await batch.commit()
  return { deleted: true }
}

export const deleteNfcTag = functions.region(REGION).runWith(LIMITS).https.onCall(async (data, context) => {
  const uid = requireAdmin(context)
  await requireAllowed(uid, 'nfc_keys', 10)
  return deleteTag((data ?? {}).tagId)
})
