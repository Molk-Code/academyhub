// NFC check-in (functions/src/nfc.ts) against the Firestore emulator: result
// codes, the counter/attendance transaction, points once per lesson, and the
// rules that keep students from writing lessons, attendance or tags.
//   npm --prefix functions test
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createCipheriv } from 'node:crypto'

process.env.GCLOUD_PROJECT ||= 'demo-cineforge'
const META = '0102030405060708090a0b0c0d0e0f10'
const FILE = '1112131415161718191a1b1c1d1e1f20'
process.env.NFC_META_READ_KEY = META
process.env.NFC_FILE_READ_KEY = FILE
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
assert.ok(HOST && PROJECT.startsWith('demo-'), 'run via `firebase emulators:exec` against a demo- project')
const DOCS = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`

const { db, admin } = await import('../lib/lib.js')
const { runNfcCheckIn, sdmMac, keyFromHex } = await import('../lib/nfc.js')

const ts = d => admin.firestore.Timestamp.fromDate(d)
const NOW = new Date('2026-12-18T09:10:00Z').getTime()
const at = min => new Date(NOW + min * 60_000)
const UID = '04AABBCCDDEE11'

// A SUN URL as an NTAG 424 DNA would mirror it: ?p=<enc PICCData>&c=<SDMMAC>, empty MAC input
function sun(counter, uid = UID) {
  const plain = Buffer.concat([Buffer.from([0xc7]), Buffer.from(uid, 'hex'),
    Buffer.from([counter & 0xff, (counter >> 8) & 0xff, (counter >> 16) & 0xff]), Buffer.alloc(5)])
  const c = createCipheriv('aes-128-cbc', Buffer.from(META, 'hex'), Buffer.alloc(16)); c.setAutoPadding(false)
  const p = Buffer.concat([c.update(plain), c.final()]).toString('hex').toUpperCase()
  return { p, c: sdmMac(keyFromHex(FILE), { uid, counter }).toString('hex').toUpperCase() }
}

const tap = (uid, input, now = NOW, role = 'student') => runNfcCheckIn(uid, role, input, now)
const pointsRows = async uid => (await db.collection('points_log').where('studentId', '==', uid).get()).size
const totalPoints = async uid => (await db.collection('users').doc(uid).get()).data()?.totalPoints ?? 0

async function lesson(id, cohortId, { window = true, start = -10, end = 80 } = {}) {
  await db.collection('lessons').doc(id).set({
    title: `Lesson ${id}`, cohortId, startTime: ts(at(start)), endTime: ts(at(end)),
    ...(window ? { checkinWindow: { opensAt: ts(at(-5)), closesAt: ts(at(10)), openedBy: { uid: 'emu-teacher', name: 'T' } } } : {}),
  })
}

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await db.collection('schools').doc('molkom').set({ name: 'Test', tier: 'studio' })
  await db.collection('settings').doc('attendance').set({ pointsPerCheckIn: 5 })
  for (const [id, cohortId] of [['s1', 'A'], ['s2', 'A'], ['s3', 'B']]) {
    await db.collection('users').doc(id).set({ uid: id, role: 'student', displayName: id, cohortId, totalPoints: 0 })
  }
  await db.collection('nfc_tags').doc('t-static').set({ name: 'Table', mode: 'static', active: true, cohortIds: [], lastCounter: 0 })
  await db.collection('nfc_tags').doc('t-secure').set({ name: 'Secure', mode: 'secure', active: true, uid: UID, cohortIds: [], lastCounter: 0 })
})

test('static tag: ok once with points, then already_checked_in; points stay single', async () => {
  await lesson('L1', 'A')
  const r = await tap('s1', { tag: 't-static' })
  assert.equal(r.result, 'ok'); assert.equal(r.lessonId, 'L1'); assert.equal(r.pointsAwarded, 5); assert.equal(r.assurance, 'low')
  const att = (await db.doc('lessons/L1/attendance/s1').get()).data()
  assert.equal(att.method, 'nfc'); assert.equal(att.assurance, 'low'); assert.equal(att.tagId, 't-static')
  assert.equal((await tap('s1', { tag: 't-static' })).result, 'already_checked_in')
  assert.equal(await pointsRows('s1'), 1); assert.equal(await totalPoints('s1'), 5)
})

test('already_checked_in heals a points award that failed', async () => {
  await lesson('L1', 'A')
  assert.equal((await tap('s1', { tag: 't-static' })).result, 'ok')
  // Simulate the award having failed after the attendance write
  for (const d of (await db.collection('points_log').get()).docs) await d.ref.delete()
  await db.collection('users').doc('s1').update({ totalPoints: 0 })
  assert.equal((await tap('s1', { tag: 't-static' })).result, 'already_checked_in')
  assert.equal(await pointsRows('s1'), 1); assert.equal(await totalPoints('s1'), 5)
})

test('window_closed, no_lesson, invalid_tag, inactive tag', async () => {
  await lesson('L1', 'A', { window: false })
  const r = await tap('s1', { tag: 't-static' })
  assert.equal(r.result, 'window_closed'); assert.equal(r.lessonId, 'L1')
  assert.equal((await tap('s3', { tag: 't-static' })).result, 'no_lesson', 'class B has no lesson')
  assert.equal((await tap('s1', { tag: 'nope' })).result, 'invalid_tag')
  assert.equal((await tap('s1', { tag: 't-secure' })).result, 'invalid_tag', 'a secure tag cannot be used by id')
  await db.doc('nfc_tags/t-static').update({ active: false })
  assert.equal((await tap('s1', { tag: 't-static' })).result, 'invalid_tag')
  assert.equal((await db.collection('lessons').doc('L1').collection('attendance').get()).size, 0)
})

test('several open lessons: the one of the student\'s class, otherwise no_lesson', async () => {
  await lesson('LA', 'A'); await lesson('LB', 'B')
  assert.equal((await tap('s1', { tag: 't-static' })).lessonId, 'LA')
  assert.equal((await tap('s3', { tag: 't-static' })).lessonId, 'LB')
  await db.collection('users').doc('s4').set({ uid: 's4', role: 'student', cohortId: 'C' })
  assert.equal((await tap('s4', { tag: 't-static' })).result, 'no_lesson')
  await db.collection('users').doc('s5').set({ uid: 's5', role: 'student', cohortId: null })
  assert.equal((await tap('s5', { tag: 't-static' })).result, 'no_lesson', 'no class: no lesson')
})

test('tag limited to classes, feature off (Campus), simulate only for admins', async () => {
  await lesson('LB', 'B')
  await db.doc('nfc_tags/t-static').update({ cohortIds: ['A'] })
  assert.equal((await tap('s3', { tag: 't-static' })).result, 'not_allowed')
  await db.doc('nfc_tags/t-static').update({ cohortIds: [] })
  await db.collection('schools').doc('molkom').set({ name: 'Test', tier: 'campus' })
  assert.equal((await tap('s3', { tag: 't-static' })).result, 'not_allowed')
  await db.collection('schools').doc('molkom').set({ name: 'Test', modules: { academy: true }, features: { checkin_devices: false } })
  assert.equal((await tap('s3', { tag: 't-static' })).result, 'not_allowed')
  await db.collection('schools').doc('molkom').set({ name: 'Test', tier: 'studio' })
  // Simulated tap on a secure tag: admins only, no crypto, low assurance
  assert.equal((await tap('s3', { tag: 't-secure', simulate: true })).result, 'invalid_tag', 'student cannot simulate')
  await db.collection('users').doc('adm').set({ uid: 'adm', role: 'admin', cohortId: null })
  const r = await tap('adm', { tag: 't-secure', simulate: true }, NOW, 'admin')
  assert.equal(r.result, 'ok'); assert.equal(r.assurance, 'low')
  assert.equal((await db.doc(`lessons/LB/attendance/adm`).get()).data().simulated, true)
})

test('static counter mirror: soft replay check', async () => {
  await lesson('L1', 'A')
  assert.equal((await tap('s1', { tag: 't-static', u: UID, n: '00000A' })).result, 'ok')
  assert.equal((await db.doc('nfc_tags/t-static').get()).data().lastCounter, 10)
  assert.equal((await tap('s2', { tag: 't-static', u: UID, n: '00000A' })).result, 'replayed')
  assert.equal((await tap('s2', { tag: 't-static', u: UID, n: '00000B' })).result, 'ok')
  assert.equal((await tap('s2', { tag: 't-static', u: UID, n: 'zz' })).result, 'invalid_tag')
})

test('secure tag: ok, reload is already_checked_in, reuse by another student is replayed', async () => {
  await lesson('L1', 'A')
  const url = sun(42)
  const r = await tap('s1', url)
  assert.equal(r.result, 'ok'); assert.equal(r.assurance, 'high')
  assert.equal((await db.doc('lessons/L1/attendance/s1').get()).data().assurance, 'high')
  assert.equal((await db.doc('nfc_tags/t-secure').get()).data().lastCounter, 42)
  assert.equal((await tap('s1', url)).result, 'already_checked_in', 'reloading the page is not an error')
  assert.equal((await tap('s2', url)).result, 'replayed', 'a copied URL does not check anyone else in')
  assert.equal((await db.doc('lessons/L1/attendance/s2').get()).exists, false)
  assert.equal((await tap('s2', sun(43))).result, 'ok', 'the next real tap works')
  assert.equal((await tap('s2', sun(30))).result, 'already_checked_in', 'an old URL for someone already in: no error')
  await db.collection('users').doc('s6').set({ uid: 's6', role: 'student', cohortId: 'A' })
  assert.equal((await tap('s6', sun(30))).result, 'replayed', 'an older counter')
})

test('secure tag: tampered MAC, unknown UID and the window-closed tap consumes the counter', async () => {
  await lesson('L1', 'A', { window: false })
  const url = sun(7)
  assert.equal((await tap('s1', { ...url, c: '0000000000000000' })).result, 'invalid_tag')
  assert.equal((await tap('s1', sun(8, '04000000000001'))).result, 'invalid_tag')
  assert.equal((await tap('s1', url)).result, 'window_closed')
  assert.equal((await db.doc('nfc_tags/t-secure').get()).data().lastCounter, 7, 'consumed even though no check-in')
  // The teacher opens the window: the old URL is spent, a new tap works
  await lesson('L1', 'A')
  assert.equal((await tap('s1', url)).result, 'replayed')
  assert.equal((await tap('s1', sun(9))).result, 'ok')
})

test('concurrent taps with the same URL: only one check-in succeeds', async () => {
  await lesson('L1', 'A')
  const url = sun(100)
  const results = (await Promise.all([tap('s1', url), tap('s2', url)])).map(r => r.result).sort()
  assert.deepEqual(results, ['ok', 'replayed'])
})

// ── Rules ─────────────────────────────────────────────────────────────────────

function token(uid, role) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const t = Math.floor(Date.now() / 1000)
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid,
    iat: t, exp: t + 3600, auth_time: t, role, email_verified: true, email: `${uid}@example.test`,
    firebase: { sign_in_provider: 'password' },
  })}.`
}
const patch = (who, path, fields) => fetch(`${DOCS}/${path}?${Object.keys(fields).map(f => `updateMask.fieldPaths=${f}`).join('&')}`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${who}` },
  body: JSON.stringify({ fields }),
}).then(r => r.status)
const get = (who, path) => fetch(`${DOCS}/${path}`, { headers: { Authorization: `Bearer ${who}` } }).then(r => r.status)

test('rules: students cannot write lessons, checkinWindow, attendance or tags', async () => {
  await lesson('L1', 'A', { window: false })
  for (const [id, role] of [['s1', 'student'], ['emu-teacher', 'teacher'], ['emu-admin', 'admin']]) {
    await db.collection('users').doc(id).set({ uid: id, role, roles: [role] }, { merge: true })
  }
  const STUDENT = token('s1', 'student'), TEACHER = token('emu-teacher', 'teacher'), ADMIN = token('emu-admin', 'admin')
  const win = { checkinWindow: { mapValue: { fields: { opensAt: { timestampValue: at(-5).toISOString() }, closesAt: { timestampValue: at(10).toISOString() } } } } }
  assert.equal(await patch(STUDENT, 'lessons/L1', win), 403, 'student opens a window')
  assert.equal(await patch(STUDENT, 'lessons/L1', { title: { stringValue: 'x' } }), 403, 'student edits a lesson')
  assert.equal(await patch(STUDENT, 'lessons/L1/attendance/s1', { studentId: { stringValue: 's1' } }), 403, 'student writes attendance')
  assert.equal(await patch(STUDENT, 'nfc_tags/t-static', { lastCounter: { integerValue: '0' } }), 403, 'student resets a counter')
  assert.equal(await patch(TEACHER, 'nfc_tags/t-static', { active: { booleanValue: false } }), 403, 'teacher edits a tag')
  assert.equal(await get(STUDENT, 'nfc_tags/t-static'), 200, 'signed-in users read tags')
  assert.equal(await patch(TEACHER, 'lessons/L1', win), 200, 'teacher opens a window')
  assert.equal(await patch(ADMIN, 'nfc_tags/t-new', { name: { stringValue: 'New' }, mode: { stringValue: 'static' } }), 200, 'admin adds a tag')
})
