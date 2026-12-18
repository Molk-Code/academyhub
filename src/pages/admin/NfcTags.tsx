import { useState } from 'react'
import { Link } from 'react-router-dom'
import { doc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { nanoid } from 'nanoid'
import { ArrowLeft, Copy, Check, Nfc, Plus, ToggleLeft, ToggleRight, Play, ShieldCheck, FlaskConical } from 'lucide-react'
import { db, functions } from '@/lib/firebase'
import { SCHOOL_ID } from '@/lib/school'
import { useAuth } from '@/contexts/AuthContext'
import { useCollection } from '@/hooks/useFirestore'
import { useCohorts } from '@/lib/queries'
import type { NfcTagDoc, NfcCheckInResult } from '@/types'

// Admin › Check-in Devices › NFC tags. Static tags (NTAG 213) are for testing;
// secure tags (NTAG 424 DNA) prove each tap with SUN/SDM (functions/src/nfc.ts).

const base = () => `${window.location.origin}/checkin/nfc`
const staticUrl = (id: string) => `${base()}?tag=${id}`
// What SDM fills in on every tap: 32 hex PICCData and 16 hex MAC (placeholders here)
const SECURE_URL_TEMPLATE = () => `${base()}?p=${'0'.repeat(32)}&c=${'0'.repeat(16)}`

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    await navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div>
      <p className="text-[11px] uppercase tracking-widest font-semibold text-zinc-500 mb-1">{label}</p>
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 break-all rounded-lg bg-zinc-950 border border-white/8 px-3 py-2 text-xs text-zinc-200">{value}</code>
        <button onClick={copy} className="btn-secondary py-2 px-3 text-xs flex items-center gap-1.5 flex-shrink-0" aria-label={`Copy ${label}`}>
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

function Instructions({ mode }: { mode: NfcTagDoc['mode'] }) {
  return mode === 'static' ? (
    <ol className="list-decimal pl-5 space-y-1 text-xs text-zinc-400">
      <li>In NXP TagWriter (or another NFC writing app), create a new dataset of type <strong className="text-zinc-200">URL</strong> (an NDEF URI record).</li>
      <li>Paste the URL above and write it to the NTAG 213 tag.</li>
      <li>Optional: if your app can mirror the tag's UID and NFC counter into the URL, add <code className="text-zinc-300">&amp;u=</code> (UID, 14 hex) and <code className="text-zinc-300">&amp;n=</code> (counter, 6 hex) at the end. The counter is then checked, but the mirror is unsigned, so anyone who copies the URL and raises the counter can still use it.</li>
      <li>Lock the tag (make it read-only) once it works, so it can't be rewritten.</li>
    </ol>
  ) : (
    <ol className="list-decimal pl-5 space-y-1 text-xs text-zinc-400">
      <li>Set the tag's application keys: the <strong className="text-zinc-200">SDM meta read key</strong> and <strong className="text-zinc-200">SDM file read key</strong> must be the values stored in the function secrets NFC_META_READ_KEY and NFC_FILE_READ_KEY. Keep them out of this page and out of chat.</li>
      <li>Write the URL above as an NDEF URL record to the NDEF file, then enable <strong className="text-zinc-200">Secure Dynamic Messaging (SDM / SUN)</strong> on that file.</li>
      <li>Mirror <strong className="text-zinc-200">encrypted PICC data</strong> (UID and read counter, encrypted with the meta read key) over the 32 zeros after <code className="text-zinc-300">p=</code>, and the <strong className="text-zinc-200">SDM MAC</strong> (file read key) over the 16 zeros after <code className="text-zinc-300">c=</code>.</li>
      <li><strong className="text-zinc-200">MAC input:</strong> set the SDM MAC input offset equal to the SDM MAC offset, so the MAC is calculated over empty input. This is the one configuration the server accepts. No encrypted file data.</li>
      <li>Enable the SDM read counter. Leave the counter limit off unless you want the tag to stop after a number of taps.</li>
      <li>Read the tag once and enter its UID (14 hex) on this tag here, then tap it on a phone to test.</li>
    </ol>
  )
}

export default function NfcTags() {
  const { profile } = useAuth()
  const { data: tags } = useCollection<NfcTagDoc>('nfc_tags')
  const { all: cohorts } = useCohorts()
  const [name, setName] = useState('')
  const [mode, setMode] = useState<NfcTagDoc['mode']>('static')
  const [uid, setUid] = useState('')
  const [cohortIds, setCohortIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [simTag, setSimTag] = useState('')
  const [simResult, setSimResult] = useState<string>('')
  const [simBusy, setSimBusy] = useState(false)

  const sorted = [...tags].sort((a, b) => a.name.localeCompare(b.name, 'sv'))
  const cohortName = (id: string) => cohorts.find(c => c.id === id)?.name ?? id

  async function addTag() {
    setFormError('')
    const cleanUid = uid.trim().toUpperCase()
    if (!name.trim()) return setFormError('Give the tag a name.')
    if (mode === 'secure' && !/^[0-9A-F]{14}$/.test(cleanUid)) return setFormError('A secure tag needs its UID: 14 hex characters, e.g. 04A1B2C3D4E5F6.')
    if (cleanUid && !/^[0-9A-F]{14}$/.test(cleanUid)) return setFormError('The UID is 14 hex characters.')
    if (mode === 'secure' && tags.some(t => t.mode === 'secure' && t.uid === cleanUid)) return setFormError('A secure tag with this UID already exists.')
    setSaving(true)
    try {
      await setDoc(doc(db, 'nfc_tags', nanoid(12)), {
        name: name.trim(), mode, active: true, cohortIds, lastCounter: 0, schoolId: SCHOOL_ID,
        ...(cleanUid ? { uid: cleanUid } : {}),
        createdAt: serverTimestamp(), createdBy: profile?.uid ?? null,
      })
      setName(''); setUid(''); setCohortIds([])
    } catch {
      setFormError('Could not save the tag.')
    } finally {
      setSaving(false)
    }
  }

  async function simulate() {
    if (!simTag) return
    setSimBusy(true); setSimResult('')
    try {
      const r = await httpsCallable<{ tag: string; simulate: boolean }, NfcCheckInResult>(functions, 'nfcCheckIn')({ tag: simTag, simulate: true })
      setSimResult(`${r.data.result}${r.data.lessonTitle ? ` · ${r.data.lessonTitle}` : ''}${r.data.pointsAwarded ? ` · +${r.data.pointsAwarded} pts` : ''}`)
    } catch (e: any) {
      setSimResult(`error: ${e?.message ?? 'failed'}`)
    } finally {
      setSimBusy(false)
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <Link to="/admin/qr-devices" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-200 mb-3">
          <ArrowLeft className="w-4 h-4" /> Check-in Devices
        </Link>
        <h1 className="page-title flex items-center gap-2"><Nfc className="w-6 h-6 text-orange-400" /> NFC tags</h1>
        <p className="text-sm text-zinc-500 mt-1">
          A teacher puts a tag on the table and opens check-in for the lesson. Students tap it with their phone.
          Tags aren't tied to a room: the lesson is picked by time and the student's class.
        </p>
      </div>

      {/* Add */}
      <div className="bg-zinc-900 rounded-2xl border border-white/10 p-5 space-y-4">
        <h2 className="font-semibold text-zinc-100">Add a tag</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-zinc-400 space-y-1">
            <span>Name</span>
            <input value={name} onChange={e => setName(e.target.value)} className="input w-full" placeholder="e.g. Teacher tag 1" />
          </label>
          <label className="text-xs font-semibold text-zinc-400 space-y-1">
            <span>Type</span>
            <select value={mode} onChange={e => setMode(e.target.value as NfcTagDoc['mode'])} className="input w-full">
              <option value="static">Static (NTAG 213): test mode, low assurance</option>
              <option value="secure">Secure (NTAG 424 DNA, SUN): high assurance</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-zinc-400 space-y-1">
            <span>UID {mode === 'secure' ? '(required)' : '(optional, for the counter mirror)'}</span>
            <input value={uid} onChange={e => setUid(e.target.value)} className="input w-full font-mono" placeholder="04A1B2C3D4E5F6" maxLength={14} />
          </label>
          <fieldset className="text-xs font-semibold text-zinc-400 space-y-1">
            <legend>Classes (none ticked = any class)</legend>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {cohorts.map(c => {
                const on = cohortIds.includes(c.id)
                return (
                  <button key={c.id} type="button" aria-pressed={on}
                    onClick={() => setCohortIds(on ? cohortIds.filter(x => x !== c.id) : [...cohortIds, c.id])}
                    className={`rounded-full px-2.5 py-1 text-xs border transition-colors ${on ? 'border-orange-500 bg-orange-500/15 text-orange-200' : 'border-white/10 text-zinc-400 hover:border-white/25'}`}>
                    {c.name}
                  </button>
                )
              })}
            </div>
          </fieldset>
        </div>
        {formError && <p className="text-sm text-rose-400">{formError}</p>}
        <button onClick={addTag} disabled={saving} className="btn-primary py-2 px-4 text-sm flex items-center gap-1.5">
          <Plus className="w-4 h-4" /> {saving ? 'Saving…' : 'Add tag'}
        </button>
      </div>

      {/* List */}
      <div className="space-y-3">
        {sorted.length === 0 && <p className="text-sm text-zinc-500 text-center py-8">No NFC tags yet.</p>}
        {sorted.map(t => (
          <div key={t.id} className={`bg-zinc-900 rounded-2xl border border-white/10 p-5 space-y-4 ${t.active === false ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-zinc-100 flex-1 min-w-0 truncate">{t.name}</p>
              {t.mode === 'static' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300">
                  <FlaskConical className="w-3.5 h-3.5" /> Test mode, low assurance
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5" /> Secure (SUN), high assurance
                </span>
              )}
              <button onClick={() => updateDoc(doc(db, 'nfc_tags', t.id), { active: t.active === false })}
                className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200" aria-pressed={t.active !== false}>
                {t.active === false ? <ToggleLeft className="w-5 h-5" /> : <ToggleRight className="w-5 h-5 text-emerald-400" />}
                {t.active === false ? 'Disabled' : 'Active'}
              </button>
            </div>
            <p className="text-xs text-zinc-500">
              {t.uid ? <>UID <span className="font-mono text-zinc-300">{t.uid}</span> · </> : null}
              {t.cohortIds?.length ? `Classes: ${t.cohortIds.map(cohortName).join(', ')}` : 'Any class'}
              {(t.lastCounter ?? 0) > 0 ? ` · last counter ${t.lastCounter}` : ''}
              {t.lastUsedAt ? ` · last used ${t.lastUsedAt.toDate().toLocaleString('sv-SE')}` : ''}
            </p>
            <CopyField label={t.mode === 'static' ? 'URL to write' : 'URL to write (SDM fills in the zeros)'} value={t.mode === 'static' ? staticUrl(t.id) : SECURE_URL_TEMPLATE()} />
            {t.mode === 'static' && (
              <p className="text-xs text-amber-300/80">
                Anyone with this URL can check in while a window is open, without being in the room. Use static tags for testing only.
              </p>
            )}
            <details className="group">
              <summary className="cursor-pointer text-xs font-semibold text-zinc-300">How to write this tag</summary>
              <div className="mt-2 space-y-2">
                <Instructions mode={t.mode} />
                <p className="text-[11px] text-zinc-600">
                  These steps are generic: menu names differ between TagWriter versions and haven't been checked against the app.
                </p>
              </div>
            </details>
          </div>
        ))}
      </div>

      {/* Simulate */}
      <div className="bg-zinc-900 rounded-2xl border border-dashed border-white/15 p-5 space-y-3">
        <h2 className="font-semibold text-zinc-100 flex items-center gap-2"><Play className="w-4 h-4 text-orange-400" /> Simulate tap</h2>
        <p className="text-xs text-zinc-500">
          Checks you in as yourself through the same function a phone uses, without a tag. Needs an open check-in window on a lesson
          of your class (or any open lesson if you have no class). Secure tags skip the crypto here and are recorded as simulated, low assurance.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select value={simTag} onChange={e => setSimTag(e.target.value)} className="input text-sm flex-1 min-w-[12rem]">
            <option value="">Choose a tag…</option>
            {sorted.map(t => <option key={t.id} value={t.id}>{t.name} ({t.mode})</option>)}
          </select>
          <button onClick={simulate} disabled={!simTag || simBusy} className="btn-secondary py-2 px-4 text-sm">{simBusy ? 'Tapping…' : 'Simulate tap'}</button>
        </div>
        {simResult && <p className="text-sm font-mono text-zinc-200" aria-live="polite">{simResult}</p>}
      </div>
    </div>
  )
}
