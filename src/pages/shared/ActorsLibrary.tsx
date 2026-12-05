import { useMemo, useRef, useState } from 'react'
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore'
import { Drama, Globe, ImagePlus, Mail, MapPin, Pencil, Phone, Plus, Search, Trash2, X } from 'lucide-react'
import { db } from '@/lib/firebase'
import { uploadWithQuota, deleteWithTracking } from '@/lib/uploadWithQuota'
import { useAuth } from '@/contexts/AuthContext'
import { useCollection, orderBy } from '@/hooks/useFirestore'
import { cn, initials, avatarColor } from '@/lib/utils'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import EmptyState from '@/components/common/EmptyState'
import type { ActorDoc } from '@/types'

const PANEL = 'rounded-2xl bg-zinc-900 border border-white/[0.06] shadow-xl'
const MAX_IMAGE_MB = 10

const EMPTY_FORM = { name: '', location: '', age: '', email: '', phone: '', portfolioUrl: '' }
type Form = typeof EMPTY_FORM

const withScheme = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`)

// Actors students can cast. Everyone in the school sees the library; teachers
// and admins add, edit and remove actors.
export default function ActorsLibrary() {
  const { profile, role, roles } = useAuth()
  const canEdit = roles.some(r => r === 'teacher' || r === 'admin') || role === 'teacher' || role === 'admin'
  const { data: actors, loading } = useCollection<ActorDoc>('actors', [orderBy('name', 'asc')])

  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<ActorDoc | 'new' | null>(null)

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return actors
    return actors.filter(a => [a.name, a.location, a.age != null ? String(a.age) : ''].some(v => v?.toLowerCase().includes(q)))
  }, [actors, search])

  async function remove(a: ActorDoc) {
    if (!window.confirm(`Remove ${a.name} from the Actors library?`)) return
    await deleteDoc(doc(db, 'actors', a.id))
    if (a.storagePath) { try { await deleteWithTracking(a.storagePath) } catch {} }
  }

  if (loading) return <LoadingSpinner />

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h1 className="page-title">Actors Library</h1>
          <p className="text-sm text-zinc-400 mt-1">Actors to cast for your productions, with how to reach them.</p>
        </div>
        {canEdit && (
          <button onClick={() => setEditing('new')} className="btn-primary text-sm">
            <Plus className="w-4 h-4" aria-hidden="true" /> Add actor
          </button>
        )}
      </div>

      {actors.length > 0 && (
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by name, location or age…"
            aria-label="Search actors"
            className="input pl-9 text-sm"
          />
        </div>
      )}

      {actors.length === 0 ? (
        <div className={PANEL}>
          <EmptyState
            icon={Drama}
            title="No actors yet"
            description={canEdit ? 'Add the first actor so students can find someone to cast.' : 'Your teachers add actors here.'}
            action={canEdit ? <button type="button" onClick={() => setEditing('new')} className="btn-primary text-sm">Add actor</button> : undefined}
          />
        </div>
      ) : shown.length === 0 ? (
        <p className="text-sm text-zinc-400">No actors match “{search}”.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map(a => (
            <li key={a.id} className={cn(PANEL, 'p-5 flex flex-col gap-4')}>
              <div className="flex items-center gap-4">
                {a.imageUrl ? (
                  <img src={a.imageUrl} alt="" className="w-20 h-20 rounded-full object-cover ring-2 ring-white/10 flex-shrink-0" />
                ) : (
                  <div className={cn('w-20 h-20 rounded-full flex items-center justify-center ring-2 ring-white/10 flex-shrink-0 text-xl font-bold text-white', avatarColor(a.name))} aria-hidden="true">
                    {initials(a.name)}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold text-base text-zinc-100 break-words">{a.name}</h2>
                  <p className="text-sm text-zinc-400 flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                    {a.age != null && <span>{a.age} years</span>}
                    {a.location && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" aria-hidden="true" />{a.location}</span>}
                  </p>
                </div>
                {canEdit && (
                  <div className="flex flex-col gap-1 self-start">
                    <button onClick={() => setEditing(a)} aria-label={`Edit ${a.name}`} className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button onClick={() => remove(a)} aria-label={`Remove ${a.name}`} className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {(a.email || a.phone || a.portfolioUrl) && (
                <div className="mt-auto space-y-1.5 text-sm">
                  {a.email && (
                    <a href={`mailto:${a.email}`} className="flex items-center gap-2 text-zinc-300 hover:text-white min-w-0">
                      <Mail className="w-4 h-4 text-zinc-500 flex-shrink-0" aria-hidden="true" /><span className="truncate">{a.email}</span>
                    </a>
                  )}
                  {a.phone && (
                    <a href={`tel:${a.phone.replace(/\s+/g, '')}`} className="flex items-center gap-2 text-zinc-300 hover:text-white">
                      <Phone className="w-4 h-4 text-zinc-500 flex-shrink-0" aria-hidden="true" />{a.phone}
                    </a>
                  )}
                  {a.portfolioUrl && (
                    <a href={withScheme(a.portfolioUrl)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 font-semibold text-brand-400 hover:text-brand-300">
                      <Globe className="w-4 h-4 flex-shrink-0" aria-hidden="true" /> Portfolio
                    </a>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && profile && (
        <ActorForm actor={editing === 'new' ? null : editing} uid={profile.uid} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

function ActorForm({ actor, uid, onClose }: { actor: ActorDoc | null; uid: string; onClose: () => void }) {
  const [form, setForm] = useState<Form>(actor ? {
    name: actor.name, location: actor.location ?? '', age: actor.age != null ? String(actor.age) : '',
    email: actor.email ?? '', phone: actor.phone ?? '', portfolioUrl: actor.portfolioUrl ?? '',
  } : EMPTY_FORM)
  const [image, setImage] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(actor?.imageUrl ?? null)
  const [removeImage, setRemoveImage] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  function pickImage(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) { setError('Choose an image file (JPG, PNG, WebP…).'); return }
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) { setError(`The image is too big (max ${MAX_IMAGE_MB} MB).`); return }
    setError('')
    setImage(file)
    setRemoveImage(false)
    setPreview(URL.createObjectURL(file))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const name = form.name.trim()
    if (!name) { setError('Name is required.'); return }
    const age = form.age.trim() ? Number(form.age) : null
    if (age != null && (!Number.isInteger(age) || age < 0 || age > 120)) { setError('Age must be a whole number between 0 and 120.'); return }
    setSaving(true)
    setError('')
    try {
      let imageUrl = removeImage ? null : actor?.imageUrl ?? null
      let storagePath = removeImage ? null : actor?.storagePath ?? null
      if (image) {
        storagePath = `actors/${Date.now()}_${image.name.replace(/[^\w.-]+/g, '_')}`
        imageUrl = await uploadWithQuota(image, storagePath)
      }
      const data = {
        name,
        location: form.location.trim(),
        age,
        email: form.email.trim(),
        phone: form.phone.trim(),
        portfolioUrl: form.portfolioUrl.trim(),
        imageUrl,
        storagePath,
        updatedAt: serverTimestamp(),
      }
      if (actor) await updateDoc(doc(db, 'actors', actor.id), data)
      else await addDoc(collection(db, 'actors'), { ...data, createdBy: uid, createdAt: serverTimestamp() })
      // The old picture goes once the new one (or none) is saved
      if (actor?.storagePath && actor.storagePath !== storagePath) { try { await deleteWithTracking(actor.storagePath) } catch {} }
      onClose()
    } catch (err) {
      console.error('Actors library: save failed', err)
      // A full school storage quota says so; anything else is most likely the connection
      setError(err instanceof Error && err.message.startsWith('Storage limit') ? err.message : "Couldn't save. Check your connection and try again.")
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-sm overflow-y-auto py-8 px-4" onClick={onClose}>
      <form
        onSubmit={save}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="actor-form-title"
        className={cn(PANEL, 'w-full max-w-lg p-5 space-y-4')}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="actor-form-title" className="text-base font-semibold text-zinc-100">{actor ? `Edit ${actor.name}` : 'Add actor'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-4">
          {preview ? (
            <img src={preview} alt="" className="w-20 h-20 rounded-full object-cover ring-2 ring-white/10 flex-shrink-0" />
          ) : (
            <div className="w-20 h-20 rounded-full bg-zinc-800 flex items-center justify-center ring-2 ring-white/10 flex-shrink-0" aria-hidden="true">
              <Drama className="w-8 h-8 text-zinc-500" />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary text-sm py-1.5">
              <ImagePlus className="w-4 h-4" aria-hidden="true" /> {preview ? 'Change image' : 'Add image'}
            </button>
            {preview && (
              <button type="button" onClick={() => { setImage(null); setPreview(null); setRemoveImage(true) }} className="btn-secondary text-sm py-1.5">
                Remove
              </button>
            )}
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => pickImage(e.target.files?.[0])} />
          </div>
        </div>

        <label className="block">
          <span className="label text-xs">Name *</span>
          <input className="input py-2 text-sm" value={form.name} onChange={set('name')} required autoFocus maxLength={120} />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_7rem] gap-3">
          <label className="block">
            <span className="label text-xs">Location</span>
            <input className="input py-2 text-sm" value={form.location} onChange={set('location')} placeholder="e.g. Karlstad" maxLength={120} />
          </label>
          <label className="block">
            <span className="label text-xs">Age</span>
            <input className="input py-2 text-sm" type="number" inputMode="numeric" min={0} max={120} value={form.age} onChange={set('age')} />
          </label>
        </div>
        <label className="block">
          <span className="label text-xs">Email</span>
          <input className="input py-2 text-sm" type="email" value={form.email} onChange={set('email')} autoComplete="off" maxLength={200} />
        </label>
        <label className="block">
          <span className="label text-xs">Phone number</span>
          <input className="input py-2 text-sm" type="tel" value={form.phone} onChange={set('phone')} autoComplete="off" maxLength={40} />
        </label>
        <label className="block">
          <span className="label text-xs">Portfolio link</span>
          <input className="input py-2 text-sm" type="text" inputMode="url" value={form.portfolioUrl} onChange={set('portfolioUrl')} placeholder="https://…" maxLength={500}
            onBlur={() => setForm(f => ({ ...f, portfolioUrl: f.portfolioUrl.trim() && !/^https?:\/\//i.test(f.portfolioUrl.trim()) ? withScheme(f.portfolioUrl.trim()) : f.portfolioUrl }))} />
        </label>
        <p className="text-xs text-zinc-400">Students and teachers at the school can see everything here. Only add contact details the actor has agreed to share.</p>

        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary text-sm">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary text-sm disabled:opacity-50">{saving ? 'Saving…' : actor ? 'Save' : 'Add actor'}</button>
        </div>
      </form>
    </div>
  )
}
