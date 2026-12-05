// NOPRA headline and Actions deadline against the Firestore emulator: the
// reminder goes out once when the deadline arrives, never without one, and
// teachers may set only the headline and deadline without signing a step.
//   npm --prefix functions test
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.GCLOUD_PROJECT ||= 'demo-cineforge'
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
assert.ok(HOST && PROJECT.startsWith('demo-'), 'run via `firebase emulators:exec` against a demo- project')
const DOCS = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`

const { db, admin } = await import('../lib/lib.js')
const { runNopraDeadlineReminders, nopraDeadlineText } = await import('../lib/notifications-scheduled.js')

const ts = d => admin.firestore.Timestamp.fromDate(d)
const NOW = new Date('2026-12-10T13:00:00Z')
const minutes = m => new Date(NOW.getTime() + m * 60_000)
const notificationsFor = async uid => (await db.collection('notifications').where('uid', '==', uid).get()).docs.map(d => d.data())

function token(uid, role) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const t = Math.floor(Date.now() / 1000)
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid,
    iat: t, exp: t + 3600, auth_time: t, role, email_verified: true, email: `${uid}@example.test`,
    firebase: { sign_in_provider: 'password' },
  })}.`
}
const TEACHER = token('emu-teacher', 'teacher')
const str = v => ({ stringValue: v })
const patch = (path, mask, fields) => fetch(`${DOCS}/${path}?${mask.map(f => `updateMask.fieldPaths=${f}`).join('&')}`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEACHER}` },
  body: JSON.stringify({ fields }),
}).then(r => r.status)

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await db.collection('schools').doc('molkom').set({ name: 'Test', tier: 'studio', productType: 'education' })
  await db.collection('users').doc('emu-teacher').set({ uid: 'emu-teacher', role: 'teacher', displayName: 'Teacher' })
  await db.collection('users').doc('s1').set({ uid: 's1', role: 'student', displayName: 'Student' })
})

test('reminder text: headline first, then the first action line, with the time', () => {
  assert.deepEqual(nopraDeadlineText({ title: 'Better sound', action: 'Book the boom' }, '14:00'),
    { title: 'Reminder from NOPRA', body: "Today's deadline at 14:00: Better sound" })
  assert.equal(nopraDeadlineText({ action: '\n  Book the boom\nRecord room tone' }, null).body, "Today's deadline: Book the boom")
  assert.equal(nopraDeadlineText({}, null).body, "Today's deadline for your Actions")
})

test('sends once when the deadline arrives; none without a deadline or before it', async () => {
  const plan = (id, actionDeadline) => db.collection('development_plans').doc(id).set({
    studentId: id, action: 'Book the boom', ...(actionDeadline ? { actionDeadline } : {}),
  })
  for (const id of ['s1', 's2', 's3', 's4']) await db.collection('users').doc(id).set({ uid: id })
  await plan('s1', { at: ts(minutes(-3)), date: '2026-12-10', time: '13:57', setBy: { uid: 'emu-teacher', name: 'T' } })
  await plan('s2')                                                                  // no deadline: nothing
  await plan('s3', { at: ts(minutes(60)), date: '2026-12-10', time: '15:00' })      // later today: not yet
  await plan('s4', { at: ts(minutes(-60 * 24)), date: '2026-12-09', time: null })   // yesterday: too old

  assert.deepEqual(await runNopraDeadlineReminders(NOW), { sent: 1 })
  assert.deepEqual(await runNopraDeadlineReminders(minutes(5)), { sent: 0 }, 'a second run does not repeat it')
  const got = await notificationsFor('s1')
  assert.equal(got.length, 1)
  assert.equal(got[0].title, 'Reminder from NOPRA')
  assert.equal(got[0].body, "Today's deadline at 13:57: Book the boom")
  assert.equal(got[0].url, '/my-plan?tab=plan&step=action')
  for (const id of ['s2', 's3', 's4']) assert.equal((await notificationsFor(id)).length, 0, id)

  // Moving the deadline reminds again at the new time
  await db.collection('development_plans').doc('s1').update({ 'actionDeadline.at': ts(minutes(30)), 'actionDeadline.time': '13:30' })
  assert.deepEqual(await runNopraDeadlineReminders(minutes(31)), { sent: 1 })
})

test('rules: a teacher sets the headline and deadline, but not unsigned step text', async () => {
  await db.collection('development_plans').doc('s1').set({ studentId: 's1', action: 'Book the boom' })
  const deadline = { mapValue: { fields: {
    at: { timestampValue: '2026-12-12T07:00:00Z' }, date: str('2026-12-12'), time: { nullValue: null },
    setBy: { mapValue: { fields: { uid: str('emu-teacher'), name: str('Teacher') } } },
  } } }
  assert.equal(await patch('development_plans/s1', ['title', 'updatedAt'], { title: str('Better sound'), updatedAt: { timestampValue: '2026-12-10T13:00:00Z' } }), 200)
  assert.equal(await patch('development_plans/s1', ['actionDeadline'], { actionDeadline: deadline }), 200)
  assert.equal(await patch('development_plans/s1', ['actionDeadline'], {}), 200, 'and removes it')
  assert.equal(await patch('development_plans/s1', ['action'], { action: str('unsigned change') }), 403)
  assert.equal(await patch('development_plans/s1', ['title', 'goal'], { title: str('x'), goal: str('unsigned') }), 403)
  // A new plan with only a headline
  assert.equal(await patch('development_plans/s9', ['studentId', 'cohortId', 'title'], { studentId: str('s9'), cohortId: { nullValue: null }, title: str('Theme') }), 200)
  assert.equal(await patch('development_plans/s8', ['studentId', 'title'], { studentId: str('s1'), title: str('Theme') }), 403, 'studentId must match')
})
