// Actors library rules against the Firestore emulator: everyone signed in
// reads it, teachers and admins keep it, and only its own fields are stored.
//   npm --prefix functions test
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.GCLOUD_PROJECT ||= 'demo-cineforge'
const PROJECT = process.env.GCLOUD_PROJECT
const HOST = process.env.FIRESTORE_EMULATOR_HOST
assert.ok(HOST && PROJECT.startsWith('demo-'), 'run via `firebase emulators:exec` against a demo- project')
const DOCS = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`

function token(uid, role) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const t = Math.floor(Date.now() / 1000)
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid,
    iat: t, exp: t + 3600, auth_time: t, role, email_verified: true, email: `${uid}@example.test`,
    firebase: { sign_in_provider: 'password' },
  })}.`
}
const WHO = { teacher: token('emu-teacher', 'teacher'), student: token('emu-student', 'student'), admin: token('emu-admin', 'admin') }
const str = v => ({ stringValue: v })
const call = (method, path, who, fields) => fetch(`${DOCS}/${path}`, {
  method, headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${WHO[who]}` } : {}) },
  body: fields ? JSON.stringify({ fields }) : undefined,
}).then(r => r.status)
const owner = (method, path, fields) => fetch(`${DOCS}/${path}`, {
  method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: fields ? JSON.stringify({ fields }) : undefined,
})
const actor = (createdBy, extra = {}) => ({
  name: str('Anna Actor'), location: str('Karlstad'), age: { integerValue: '34' }, email: str('anna@example.test'),
  phone: str('070-000 00 00'), portfolioUrl: str('https://example.test'), imageUrl: { nullValue: null },
  storagePath: { nullValue: null }, createdBy: str(createdBy), ...extra,
})

beforeEach(async () => {
  await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
  await owner('PATCH', 'schools/molkom', { name: str('Test') })
  for (const [uid, role] of [['emu-student', 'student'], ['emu-teacher', 'teacher'], ['emu-admin', 'admin']]) {
    await owner('PATCH', `users/${uid}`, { uid: str(uid), role: str(role), displayName: str(uid) })
  }
})

test('teachers and admins add, edit and remove actors; students only read', async () => {
  assert.equal(await call('POST', 'actors?documentId=a1', 'teacher', actor('emu-teacher')), 200)
  assert.equal(await call('POST', 'actors?documentId=a2', 'admin', actor('emu-admin')), 200)
  assert.equal(await call('GET', 'actors/a1', 'student'), 200)
  assert.equal(await call('GET', 'actors', 'student'), 200)
  assert.equal(await call('GET', 'actors/a1', null), 403, 'signed out')
  assert.equal(await call('POST', 'actors?documentId=s1', 'student', actor('emu-student')), 403)
  assert.equal(await call('PATCH', 'actors/a1?updateMask.fieldPaths=name', 'student', { name: str('x') }), 403)
  assert.equal(await call('DELETE', 'actors/a1', 'student'), 403)
  assert.equal(await call('PATCH', 'actors/a1?updateMask.fieldPaths=location', 'admin', { location: str('Molkom') }), 200, 'anyone on staff edits')
  assert.equal(await call('DELETE', 'actors/a2', 'teacher'), 200)
})

test('only the library fields, a name, and the creator signed as themselves', async () => {
  assert.equal(await call('POST', 'actors?documentId=b1', 'teacher', actor('emu-teacher', { role: str('admin') })), 403, 'unknown field')
  assert.equal(await call('POST', 'actors?documentId=b2', 'teacher', actor('emu-teacher', { name: str('') })), 403, 'empty name')
  assert.equal(await call('POST', 'actors?documentId=b3', 'teacher', actor('emu-admin')), 403, 'createdBy someone else')
})

test('Academy module off: the library is closed, even for admins', async () => {
  await owner('PATCH', 'schools/molkom', { name: str('Test'), modules: { mapValue: { fields: { academy: { booleanValue: false } } } } })
  assert.equal(await call('POST', 'actors?documentId=c1', 'admin', actor('emu-admin')), 403)
  assert.equal(await call('GET', 'actors', 'teacher'), 403)
})
