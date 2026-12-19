// NFC check-in (functions/src/nfc.ts) against the Firestore emulator: result
// codes, the counter/attendance transaction, points once per lesson, and the
// rules that keep students from writing lessons, attendance or tags.
//   npm --prefix functions test
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createCipheriv } from 'node:crypto'

process.env.GCLOUD_PROJECT ||= 'demo-cineforge'
const META = '0102030405060708090A0B0C0D0E0F10'
const FILE = '1112131415161718191A1B1C1D1E1F20'
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
assert.ok(HOST && PROJECT.startsWith('demo-'), 'run via `firebase emulators:exec` against a demo- project')
const DOCS = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`

const { db, admin } = await import('../lib/lib.js')
const { runNfcCheckIn, sdmMac, keyFromHex, createSecureTag, regenerateTagKeys, deleteTag } = await import('../lib/nfc.js')

const ts = d => admin.firestore.Timestamp.fromDate(d)
const NOW = new Date('2026-12-18T09:10:00Z').getTime()
const at = min => new Date(NOW + min * 60_000)
const UID = '04AABBCCDDEE11'

// A SUN URL as an NTAG 424 DNA would mirror it: ?t=<tagId>&p=<enc PICCData>&c=<SDMMAC>, empty MAC input
function sun(counter, uid = UID, { t = 't-secure', meta = META, file = FILE } = {}) {
  const plain = Buffer.concat([Buffer.from([0xc7]), Buffer.from(uid, 'hex'),
    Buffer.from([counter & 0xff, (counter >> 8) & 0xff, (counter >> 16) & 0xff]), Buffer.alloc(5)])
  const c = createCipheriv('aes-128-cbc', Buffer.from(meta, 'hex'), Buffer.alloc(16)); c.setAutoPadding(false)
  const p = Buffer.concat([c.update(plain), c.final()]).toString('hex').toUpperCase()
  return { t, p, c: sdmMac(keyFromHex(file), { uid, counter }).toString('hex').toUpperCase() }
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
  await db.collection('nfc_tag_keys').doc('t-secure').set({ metaReadKey: META, fileReadKey: FILE, version: 1 })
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

test('secure tag: t is required and must name the tag whose keys made the URL', async () => {
  await lesson('L1', 'A')
  const { p, c } = sun(5)
  assert.equal((await tap('s1', { p, c })).result, 'invalid_tag', 'no t')
  assert.equal((await tap('s1', { t: 't-static', p, c })).result, 'invalid_tag', 't of a static tag')
  await db.collection('nfc_tags').doc('t-other').set({ name: 'Other', mode: 'secure', active: true, cohortIds: [], lastCounter: 0 })
  await db.collection('nfc_tag_keys').doc('t-other').set({ metaReadKey: '22'.repeat(16), fileReadKey: '33'.repeat(16), version: 1 })
  assert.equal((await tap('s1', { t: 't-other', p, c })).result, 'invalid_tag', 'another tag\'s keys')
  await db.doc('nfc_tag_keys/t-secure').delete()
  assert.equal((await tap('s1', { t: 't-secure', p, c })).result, 'invalid_tag', 'no keys stored')
  assert.equal((await db.doc('nfc_tags/t-secure').get()).data().lastCounter, 0, 'nothing consumed')
})

test('createSecureTag: fresh keys returned once, first tap binds the UID, then only that chip', async () => {
  await lesson('L1', 'A')
  const k = await createSecureTag('emu-admin', { name: 'Room tag', cohortIds: ['A', 7] })
  assert.match(k.metaReadKey, /^[0-9A-F]{32}$/); assert.match(k.fileReadKey, /^[0-9A-F]{32}$/)
  assert.notEqual(k.metaReadKey, k.fileReadKey)
  const tag = (await db.doc(`nfc_tags/${k.tagId}`).get()).data()
  assert.equal(tag.mode, 'secure'); assert.deepEqual(tag.cohortIds, ['A']); assert.equal(tag.uid, undefined)
  assert.equal(JSON.stringify(tag).includes(k.metaReadKey), false, 'keys are not on the readable tag doc')
  const keys = (await db.doc(`nfc_tag_keys/${k.tagId}`).get()).data()
  assert.equal(keys.metaReadKey, k.metaReadKey); assert.equal(keys.fileReadKey, k.fileReadKey)

  const chip = '04112233445566'
  const opts = { t: k.tagId, meta: k.metaReadKey, file: k.fileReadKey }
  assert.equal((await tap('s1', sun(1, chip, opts))).result, 'ok')
  assert.equal((await db.doc(`nfc_tags/${k.tagId}`).get()).data().uid, chip, 'bound on first tap')
  assert.equal((await tap('s2', sun(2, '04999999999999', opts))).result, 'invalid_tag', 'a cloned key on another chip')
  assert.equal((await tap('s2', sun(3, chip, opts))).result, 'ok')
})

test('regenerateTagKeys: the old keys stop working at once, the new ones work', async () => {
  await lesson('L1', 'A')
  assert.equal((await tap('s1', sun(10))).result, 'ok')
  const k = await regenerateTagKeys('emu-admin', 't-secure')
  assert.notEqual(k.metaReadKey, META)
  const tag = (await db.doc('nfc_tags/t-secure').get()).data()
  assert.equal(tag.keyVersion, 2); assert.equal(tag.uid, null); assert.equal(tag.lastCounter, 10)
  assert.equal((await tap('s2', sun(11))).result, 'invalid_tag', 'old keys')
  assert.equal((await tap('s2', sun(12, UID, { meta: k.metaReadKey, file: k.fileReadKey }))).result, 'ok', 'rewritten tag')
  await assert.rejects(regenerateTagKeys('emu-admin', 't-static'), /Unknown secure tag/)
  await assert.rejects(createSecureTag('emu-admin', { name: '  ' }), /name/)
})

test("a lesson for all classes (cohortId 'all') counts for every student; own class wins", async () => {
  await lesson('LALL', 'all')
  assert.equal((await tap('s1', { tag: 't-static' })).lessonId, 'LALL')
  await lesson('LA', 'A')
  const r = await tap('s2', { tag: 't-static' })
  assert.equal(r.result, 'ok'); assert.equal(r.lessonId, 'LA', 'own class before all')
  await db.doc('lessons/LALL').update({ checkinWindow: null })
  await db.doc('lessons/LA').update({ checkinWindow: null })
  assert.equal((await tap('s3', { tag: 't-static' })).result, 'window_closed', "an ongoing 'all' lesson with the window shut")
})

test('deleteTag: removes the tag and its keys, keeps attendance, then the tag no longer works', async () => {
  await lesson('L1', 'A')
  assert.equal((await tap('s1', sun(20))).result, 'ok')
  await deleteTag('t-secure')
  assert.equal((await db.doc('nfc_tags/t-secure').get()).exists, false)
  assert.equal((await db.doc('nfc_tag_keys/t-secure').get()).exists, false)
  assert.equal((await db.doc('lessons/L1/attendance/s1').get()).exists, true, 'history kept')
  assert.equal((await tap('s2', sun(21))).result, 'invalid_tag')
  await deleteTag('t-static')
  assert.equal((await tap('s2', { tag: 't-static' })).result, 'invalid_tag')
  await assert.rejects(deleteTag('t-static'), /Unknown tag/)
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
  for (const [who, label] of [[ADMIN, 'admin'], [TEACHER, 'teacher'], [STUDENT, 'student']]) {
    assert.equal(await get(who, 'nfc_tag_keys/t-secure'), 403, `${label} reads tag keys`)
    assert.equal(await patch(who, 'nfc_tag_keys/t-secure', { metaReadKey: { stringValue: '00' } }), 403, `${label} writes tag keys`)
  }
  const list = await fetch(`${DOCS}/nfc_tag_keys`, { headers: { Authorization: `Bearer ${ADMIN}` } }).then(r => r.status)
  assert.equal(list, 403, 'admin lists tag keys')
})
