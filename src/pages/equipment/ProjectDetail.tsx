import { useState, useEffect, useRef, useMemo } from 'react'
import {
  collection, addDoc, updateDoc, deleteDoc, doc,
  serverTimestamp, onSnapshot, writeBatch, getDocs, getDoc, query,
} from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { checkOutEquipmentUnits, bookingErrorMessage } from '@/lib/equipmentAvailability'
import { useCollection, where } from '@/hooks/useFirestore'
import type { EquipmentDoc, InventoryProjectDoc, InventoryItemDoc, KitDoc } from '@/types'
import {
  Package, Calendar, Users, Clock, AlertTriangle, Check, Trash2, Plus,
  Edit2, CheckCircle2, ArchiveRestore, ZapOff, Scan, Smartphone, ScanBarcode, ArrowRightLeft,
} from 'lucide-react'
import { startCameraScan, savedScanKind, saveScanKind, type ScanKind, type ScanControls } from '@/lib/cameraScanner'
import { ScanKindToggle, BarcodeGuide, ZoomButtons } from './ScanKindToggle'
import { QRCodeSVG } from 'qrcode.react'
import { buildEquipmentContractHtml } from '@/lib/equipmentContract'
import { isOverdue, formatDate, overdueDays, parseScanText, scannedUnit, beep, itemDisplayName, checkoutScan, matchCheckinScan, checkoutKit, kitSummary } from './inventoryShared'
import { kitIdFromCode } from '@/lib/kits'
import { EquipmentPicker } from './EquipmentPicker'
import { BorrowerPicker, borrowerIdsFor, useBorrowerCandidates } from './BorrowerPicker'
import { ContractSignatures } from './ContractSignatures'
import { ScanFlash, useScanFlash, NotInProjectModal, type NotInProjectData } from './ScanFeedback'
import { RentalSummaryButton } from './RentalSummary'
import { reportClientError } from '@/lib/clientErrorReport'
import { InfoModal } from './EquipmentInfoModal'
import { useCohorts } from '@/lib/queries'
import { projectSummaryInput } from '@/lib/rentalSummary'

// Why a checkout scan didn't save, in a few words for the scan log
function scanFailReason(code: string): string {
  if (code === 'permission-denied') return 'no permission'
  if (code === 'unavailable' || code === 'deadline-exceeded') return 'no connection'
  if (code === 'aborted') return 'another scan got there first'
  if (code === 'unauthenticated') return 'signed out'
  return code ? `error: ${code}` : 'unknown error'
}

export function ProjectDetail({
  project,
  onBack,
  onUpdate,
  onDelete,
}: {
  project: InventoryProjectDoc
  onBack: () => void
  onUpdate: (data: Partial<InventoryProjectDoc>) => Promise<void>
  onDelete: () => Promise<void>
}) {
  const { data: unsortedItems } = useCollection<InventoryItemDoc>(`inventory_projects/${project.id}/items`)
  // Alphabetical, with numbers in names compared naturally ("Battery 2" before "Battery 10")
  const items = useMemo(
    () => [...unsortedItems].sort((a, b) =>
      a.equipmentName.localeCompare(b.equipmentName, 'sv', { numeric: true, sensitivity: 'base' })),
    [unsortedItems],
  )
  const { data: equipmentAll } = useCollection<EquipmentDoc>('equipment')
  const catalog = useMemo(() => new Map(equipmentAll.map(e => [e.id, e])), [equipmentAll])
  // Tapping an item's name opens the same info card as the rental catalog
  const [infoItem, setInfoItem] = useState<EquipmentDoc | null>(null)
  const { all: cohorts } = useCohorts()
  const [pricingEnabled, setPricingEnabled] = useState(true)
  useEffect(() => {
    getDoc(doc(db, 'settings', 'equipment'))
      .then(snap => { if (snap.exists()) setPricingEnabled(snap.data().pricingEnabled !== false) })
      .catch(() => {})
  }, [])
  const { data: kits } = useCollection<KitDoc>('kits')
  const [kitPick, setKitPick] = useState('')
  const [kitBusy, setKitBusy] = useState(false)
  // Other active projects an item can be moved to
  const { data: activeProjects } = useCollection<InventoryProjectDoc>(
    'inventory_projects',
    [where('status', 'in', ['active', 'checked-out'])],
  )
  const moveTargets = useMemo(
    () => activeProjects.filter(p => p.id !== project.id).sort((a, b) => a.name.localeCompare(b.name, 'sv')),
    [activeProjects, project.id],
  )
  // Remote-scan listeners outlive renders; read the latest lists through refs
  const equipmentRef = useRef(equipmentAll)
  equipmentRef.current = equipmentAll
  const moveTargetsRef = useRef(moveTargets)
  moveTargetsRef.current = moveTargets

  // Scan feedback: the scanned item flashes on screen; a check-in of an item
  // not out in this project opens a popup naming where it is checked out
  const { flash, show: showFlash } = useScanFlash()
  const [notInProject, setNotInProject] = useState<NotInProjectData | null>(null)

  function flashItem(name: string, equipmentId: string | undefined, label: string, warn = false) {
    const equip = equipmentId ? equipmentRef.current.find(e => e.id === equipmentId) : undefined
    setNotInProject(null)
    showFlash({ name, imageUrl: equip?.imageUrl || null, label, warn })
  }

  async function reportNotInProject(name: string, equipmentId: string | undefined) {
    const equip = equipmentId ? equipmentRef.current.find(e => e.id === equipmentId) : undefined
    const opened = { name, imageUrl: equip?.imageUrl || null, known: !!equip, otherProjects: equip ? null : [] }
    setNotInProject(opened)
    if (!equip) return
    const found: string[] = []
    await Promise.all(moveTargetsRef.current.map(async p => {
      const snap = await getDocs(query(
        collection(db, `inventory_projects/${p.id}/items`),
        where('equipmentId', '==', equip.id),
      )).catch(() => null)
      if (snap?.docs.some(d => d.data().status === 'checked-out')) found.push(p.name)
    }))
    found.sort((a, b) => a.localeCompare(b, 'sv'))
    // Only fill in the popup if it still shows this scan
    setNotInProject(cur => (cur === opened ? { ...opened, otherProjects: found } : cur))
  }

  const [moveOpen, setMoveOpen] = useState<Record<string, string>>({}) // itemId → chosen target project id
  const [moving, setMoving] = useState<string | null>(null)

  const [scanMode, setScanMode] = useState<'checkout' | 'checkin'>('checkout')
  const [scanActive, setScanActive] = useState(false)
  // USB/Bluetooth barcode scanners act as a keyboard: they type the code and press Enter.
  // On by default on computers, so a plugged-in scanner just works when a
  // project is open. Not on touch devices: there the scan box would pop up the
  // on-screen keyboard. Paused while the camera or a phone is scanning.
  const usbByDefault = typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches
  const [usbActive, setUsbActive] = useState(usbByDefault)
  const [usbInput, setUsbInput] = useState('')
  const usbInputRef = useRef<HTMLInputElement>(null)
  // Scanners type far faster than a person; used to submit a scan that ends
  // without Enter (scanner configured with no suffix) once typing pauses.
  const usbTimingRef = useRef<{ first: number; last: number }>({ first: 0, last: 0 })
  const usbIdleRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [scanEntries, setScanEntries] = useState<{ name: string; time: string; note?: string; warn?: boolean }[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [actionState, setActionState] = useState<'idle' | 'complete' | 'archive' | 'unarchive'>('idle')
  const [manualInput, setManualInput] = useState('')
  const [showPicker, setShowPicker] = useState(false)
  const [inlineDamage, setInlineDamage] = useState<Record<string, string>>({})
  const [damageEdit, setDamageEdit] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState(project.name)
  const [editReturn, setEditReturn] = useState(project.returnDate)
  const [editBorrowers, setEditBorrowers] = useState<string[]>(project.borrowers ?? [])
  const [savingEdit, setSavingEdit] = useState(false)
  const borrowerCandidates = useBorrowerCandidates()

  // Remote scanner session
  const [remoteSessionId, setRemoteSessionId] = useState<string | null>(null)
  const [remoteScanCount, setRemoteScanCount] = useState(0)

  const videoRef = useRef<HTMLVideoElement>(null)
  const [scanKind, setScanKind] = useState<ScanKind>(savedScanKind)
  const controlsRef = useRef<ScanControls | null>(null)
  const [zoom, setZoom] = useState<ScanControls['zoom']>()
  const lastScanRef = useRef<string>('')
  const lastScanTimeRef = useRef<number>(0)

  const activeItems = useMemo(() => ['active', 'checked-out'].includes(project.status), [project.status])
  const overdue = isOverdue(project.returnDate) && activeItems

  const returnedCount = items.filter(i => i.status === 'returned').length
  const checkedOutCount = items.filter(i => i.status === 'checked-out').length
  const missingCount = items.filter(i => i.status === 'missing').length
  const pendingCount = items.filter(i => i.status === 'pending').length

  // Listen to remote check-in signals from mobile
  const handledCheckinsRef = useRef(new Set<string>())
  useEffect(() => {
    if (!remoteSessionId || scanMode !== 'checkin') return
    const unsub = onSnapshot(
      collection(db, `scan_sessions/${remoteSessionId}/checkins`),
      async snap => {
        for (const change of snap.docChanges()) {
          if (change.type !== 'added') continue
          // Re-subscribing (items changed) replays every earlier check-in as "added"
          if (handledCheckinsRef.current.has(change.doc.id)) continue
          handledCheckinsRef.current.add(change.doc.id)
          const { equipmentName, equipmentId, unit } = change.doc.data()
          const match = matchCheckinScan(items, equipmentId ?? '', equipmentName, unit ?? null)
          if (match) flashItem(itemDisplayName(match), match.equipmentId || equipmentId, 'Returned')
          else { beep(220); reportNotInProject(equipmentName, equipmentId) }
          if (match) {
            await updateDoc(doc(db, `inventory_projects/${project.id}/items`, match.id), {
              status: 'returned', checkinTimestamp: new Date().toISOString(),
            })
          }
          beep(660)
          setScanEntries(prev => [{ name: equipmentName, time: new Date().toLocaleTimeString() }, ...prev.slice(0, 19)])
          setRemoteScanCount(c => c + 1)
        }
      },
    )
    return unsub
  }, [remoteSessionId, scanMode, items, project.id])

  // Count remote checkout scans by watching new items tagged with this session
  useEffect(() => {
    if (!remoteSessionId || scanMode !== 'checkout') return
    const unsub = onSnapshot(
      collection(db, `inventory_projects/${project.id}/items`),
      snap => {
        snap.docChanges().forEach(change => {
          if (change.type === 'removed') return
          const data = change.doc.data()
          // New rows and filled booked rows alike; the checkout time tells scans apart
          const key = `${change.doc.id}:${data.checkoutTimestamp}`
          if (data.scannedViaSession === remoteSessionId && data.status === 'checked-out' && !handledCheckinsRef.current.has(key)) {
            handledCheckinsRef.current.add(key)
            const name = itemDisplayName(data as InventoryItemDoc)
            beep(880)
            flashItem(name, data.equipmentId, data.notInBooking ? 'Checked out — not in the booking' : 'Checked out', !!data.notInBooking)
            setScanEntries(prev => [{ name, time: new Date().toLocaleTimeString() }, ...prev.slice(0, 19)])
            setRemoteScanCount(c => c + 1)
          }
        })
      },
    )
    return unsub
  }, [remoteSessionId, scanMode, project.id])

  const [remoteError, setRemoteError] = useState('')

  async function startRemoteSession() {
    setRemoteError('')
    try {
      const ref = await addDoc(collection(db, 'scan_sessions'), {
        projectId: project.id,
        projectName: project.name,
        mode: scanMode,
        active: true,
        createdAt: serverTimestamp(),
      })
      setUsbActive(false)
      setRemoteSessionId(ref.id)
      setRemoteScanCount(0)
      setScanEntries([])
    } catch (e: any) {
      setRemoteError(e?.message ?? 'Failed to start remote session')
    }
  }

  async function stopRemoteSession() {
    if (!remoteSessionId) return
    await updateDoc(doc(db, 'scan_sessions', remoteSessionId), { active: false }).catch(() => {})
    setRemoteSessionId(null)
    setUsbActive(usbByDefault)
  }

  async function startScanner(kind: ScanKind = scanKind) {
    setUsbActive(false)
    setScanActive(true)
    try {
      controlsRef.current = await startCameraScan(videoRef.current!, kind, text => {
        const now = Date.now()
        if (text === lastScanRef.current && now - lastScanTimeRef.current < 1500) return
        lastScanRef.current = text
        lastScanTimeRef.current = now
        beep(scanMode === 'checkout' ? 880 : 660)
        handleScan(text)
      })
      setZoom(controlsRef.current.zoom)
    } catch {
      setScanActive(false)
    }
  }

  // QR codes or barcodes; remembered per device. Switching while scanning restarts the camera.
  function changeScanKind(kind: ScanKind) {
    setScanKind(kind)
    saveScanKind(kind)
    if (scanActive) {
      controlsRef.current?.stop()
      controlsRef.current = null
      setZoom(undefined)
      startScanner(kind)
    }
  }

  function stopScanner() {
    controlsRef.current?.stop()
    controlsRef.current = null
    setZoom(undefined)
    setScanActive(false)
    setUsbActive(usbByDefault)
  }

  function submitUsbScan(raw = usbInput) {
    if (usbIdleRef.current) { clearTimeout(usbIdleRef.current); usbIdleRef.current = null }
    const text = raw.trim()
    setUsbInput('')
    if (!text) return
    beep(scanMode === 'checkout' ? 880 : 660)
    handleScan(text)
  }

  function onUsbInputChange(value: string) {
    const now = Date.now()
    const t = usbTimingRef.current
    if (!usbInput) t.first = now
    t.last = now
    setUsbInput(value)
    if (usbIdleRef.current) clearTimeout(usbIdleRef.current)
    // No Enter after a burst of scanner-speed typing → treat the pause as the end.
    usbIdleRef.current = setTimeout(() => {
      const perChar = (t.last - t.first) / Math.max(1, value.length - 1)
      if (value.trim().length >= 4 && perChar < 35) submitUsbScan(value)
    }, 250)
  }

  // While USB mode is on, send keystrokes to the scan box even if it lost focus
  // (clicked elsewhere on the page) — otherwise scans silently go nowhere.
  useEffect(() => {
    if (!usbActive) return
    function onKey(e: KeyboardEvent) {
      const el = document.activeElement as HTMLElement | null
      if (el === usbInputRef.current) return
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return
      usbInputRef.current?.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [usbActive])

  // Cleanup remote session on unmount
  useEffect(() => {
    return () => { if (remoteSessionId) updateDoc(doc(db, 'scan_sessions', remoteSessionId), { active: false }).catch(() => {}) }
  }, [remoteSessionId])

  // The catalog's "available" count is recomputed from project items by the
  // onInventoryItemWritten Cloud Function — no counting needed here.

  // A kit (scanned label or "Add kit"): every item in it, each on its own row
  async function addKit(kitId: string, log: (name: string, note: string, warn?: boolean) => void) {
    const kit = kits.find(k => k.id === kitId)
    if (!kit) { log('Unknown kit', 'This kit label is not in Equipment → Kits', true); beep(220); return }
    setKitBusy(true)
    try {
      const r = await checkoutKit({
        projectId: project.id, items, kit,
        nameOf: id => equipmentAll.find(e => e.id === id)?.name,
        newRow: { checkinTimestamp: '', status: 'checked-out', damageNotes: '', assignedTo: project.borrowers?.[0] ?? '' },
      })
      const warn = r.missing.length > 0
      log(kit.name, kitSummary('Kit', r), warn)
      showFlash({ name: kit.name, imageUrl: kit.imageUrl || null, label: warn ? `${r.out.length} of ${r.out.length + r.missing.length} out — some missing` : 'Kit checked out', warn })
      if (warn) beep(220)
    } finally {
      setKitBusy(false)
    }
  }

  async function handleScan(text: string) {
    const time = new Date().toLocaleTimeString()
    const log = (name: string, note: string, warn = false) =>
      setScanEntries(prev => [{ name, time, note, warn }, ...prev.slice(0, 19)])
    const kitId = kitIdFromCode(text)
    if (kitId) {
      if (scanMode === 'checkout') await addKit(kitId, log)
      else { log('Kit label', 'To return a kit, scan its items one by one', true); beep(220) }
      return
    }
    const { base, unit: codeUnit, gtinNo } = parseScanText(text)
    const lower = base.toLowerCase()
    const matchedEquip = (gtinNo ? equipmentAll.find(e => e.gtinNo === gtinNo) : undefined)
      ?? equipmentAll.find(e => e.id === base || e.qrCode === base || e.name === base)
      // Caps Lock flips the case of everything a scanner types
      ?? equipmentAll.find(e => e.id.toLowerCase() === lower || (e.qrCode ?? '').toLowerCase() === lower)
    // A first label without a number can be unit #1 (see scannedUnit)
    const unit = scannedUnit(matchedEquip, codeUnit)
    const displayName = matchedEquip
      ? (unit ? `${matchedEquip.name} #${unit}` : matchedEquip.name)
      : text
    if (scanMode === 'checkout') {
      // Atomic: another scanner on this project can't take the same row or unit
      let result
      try {
        result = await checkoutScan({
          projectId: project.id, items, equipmentId: matchedEquip?.id ?? '', scannedName: displayName, unit,
          newRow: {
            equipmentId: matchedEquip?.id ?? '',
            equipmentName: displayName,
            checkinTimestamp: '',
            status: 'checked-out',
            damageNotes: '',
            assignedTo: project.borrowers?.[0] ?? '',
          },
        })
      } catch (err) {
        console.error('Checkout scan failed', err)
        // Say why, and send it to Client errors so a failing scan can be traced
        const code = String((err as { code?: string } | null)?.code ?? '').replace(/^(firestore|functions)\//, '')
        reportClientError(`Checkout scan failed (${code || 'no code'}): ${(err as Error | null)?.message ?? String(err)}`,
          (err as Error | null)?.stack, `checkout scan "${text}" → ${displayName}, project ${project.id}`)
        log(displayName, `Could not save (${scanFailReason(code)}) — scan again`, true)
        flashItem(displayName, matchedEquip?.id, 'Not saved — scan again', true)
        beep(220)
        return
      }
      if (result.kind === 'duplicate') {
        const where = result.elsewhere ? `Already out in ${result.elsewhere}` : 'Already checked out in this project'
        log(displayName, where, true)
        flashItem(displayName, matchedEquip?.id, result.elsewhere ? `Out in ${result.elsewhere}` : 'Already scanned out', true)
        beep(220)
        return
      }
      if (result.kind === 'refused') {
        log(displayName, result.message, true)
        flashItem(displayName, matchedEquip?.id, 'None free on these dates', true)
        beep(220)
        return
      }
      if (result.kind === 'booked') {
        log(displayName, 'Checked out — booked')
        flashItem(displayName, matchedEquip?.id, 'Checked out')
        return
      }
      // Nothing booked was left for it: added — flagged when the project came from a booking
      const extra = !!project.bookingId
      const note = !matchedEquip ? 'Not in the equipment list — added by its code' : extra ? 'Not in the booking — added as extra' : 'Checked out'
      log(displayName, note, !matchedEquip || extra)
      flashItem(displayName, matchedEquip?.id, !matchedEquip ? 'Added by its code — not in the equipment list' : extra ? 'Checked out — not in the booking' : 'Checked out', !matchedEquip || extra)
      if (!matchedEquip || extra) beep(220)
    } else {
      const match = matchCheckinScan(items, matchedEquip?.id ?? '', displayName, unit)
      log(match ? itemDisplayName(match) : displayName,
        match ? 'Returned' : matchedEquip ? 'Not checked out in this project' : 'Not in the equipment list',
        !match)
      if (!match) { beep(220); reportNotInProject(displayName, matchedEquip?.id) }
      if (match) {
        flashItem(itemDisplayName(match), match.equipmentId || matchedEquip?.id, 'Returned')
        await updateDoc(doc(db, `inventory_projects/${project.id}/items`, match.id), {
          status: 'returned',
          checkinTimestamp: new Date().toISOString(),
        })
      }
    }
  }

  async function addItemManual(name: string, equipmentId = '') {
    if (!name.trim()) return
    if (equipmentId) {
      // A catalog item: the server adds it only if one is free on the project's dates
      try {
        await checkOutEquipmentUnits(project.id, [{ equipmentId, equipmentName: name.trim() }], project.borrowers?.[0] ?? '')
        setManualInput('')
      } catch (err) {
        flashItem(name.trim(), equipmentId, bookingErrorMessage(err, 'Could not add the item. Try again.'), true)
      }
      return
    }
    await addDoc(collection(db, `inventory_projects/${project.id}/items`), {
      equipmentId,
      equipmentName: name.trim(),
      checkoutTimestamp: new Date().toISOString(),
      checkinTimestamp: '',
      status: 'checked-out',
      damageNotes: '',
      assignedTo: project.borrowers?.[0] ?? '',
      // Typed by name, not chosen from the catalog picker — tracked separately in Statistics
      ...(equipmentId ? {} : { isManualEntry: true }),
    })
    setManualInput('')
  }

  // Dismiss the inline "describe damage" input for an item — used whenever a
  // different action is taken on it, so a stale open input doesn't linger.
  function clearInlineDamage(itemId: string) {
    setInlineDamage(prev => { const n = { ...prev }; delete n[itemId]; return n })
    setDamageEdit(prev => { const n = { ...prev }; delete n[itemId]; return n })
  }

  // Imported-from-booking items start as "pending" so each one gets handled
  // (condition checked, handed over) before it's actually checked out.
  async function checkOutItem(item: InventoryItemDoc) {
    clearInlineDamage(item.id)
    await updateDoc(doc(db, `inventory_projects/${project.id}/items`, item.id), {
      status: 'checked-out',
      checkoutTimestamp: new Date().toISOString(),
    })
  }

  async function returnItem(item: InventoryItemDoc) {
    clearInlineDamage(item.id)
    await updateDoc(doc(db, `inventory_projects/${project.id}/items`, item.id), {
      status: 'returned',
      checkinTimestamp: new Date().toISOString(),
    })
    // Covers both checked-out → returned and missing → returned ("Found") — both
    // are non-available states beforehand, so this is always a +1.
  }

  // Undo an accidental return — checkoutTimestamp is left untouched, so the
  // item goes back to being checked out from its original checkout time.
  async function undoReturn(item: InventoryItemDoc) {
    clearInlineDamage(item.id)
    await updateDoc(doc(db, `inventory_projects/${project.id}/items`, item.id), {
      status: 'checked-out',
      checkinTimestamp: '',
    })
  }

  async function markMissing(item: InventoryItemDoc) {
    clearInlineDamage(item.id)
    // checked-out → missing: both already non-available, no count change.
    await updateDoc(doc(db, `inventory_projects/${project.id}/items`, item.id), { status: 'missing' })
  }

  async function saveDamage(item: InventoryItemDoc, note: string) {
    // checked-out → damaged: both already non-available, no count change.
    await updateDoc(doc(db, `inventory_projects/${project.id}/items`, item.id), {
      status: 'damaged',
      damageNotes: note,
    })
    clearInlineDamage(item.id)
  }

  async function resolveDamage(item: InventoryItemDoc) {
    clearInlineDamage(item.id)
    await updateDoc(doc(db, `inventory_projects/${project.id}/items`, item.id), {
      status: 'returned',
      damageNotes: '',
      checkinTimestamp: new Date().toISOString(),
    })
  }

  // Move an item to another active project as-is (status, times, notes kept).
  // It stays in the same availability state, so the equipment count is untouched.
  async function moveItem(item: InventoryItemDoc, targetId: string) {
    const target = moveTargets.find(p => p.id === targetId)
    if (!target) return
    setMoving(item.id)
    try {
      const { id: _id, ...data } = item
      const batch = writeBatch(db)
      batch.set(doc(collection(db, `inventory_projects/${targetId}/items`)), {
        ...data,
        assignedTo: target.borrowers?.[0] ?? '',
        movedFrom: { projectId: project.id, projectName: project.name, at: new Date().toISOString() },
      })
      batch.delete(doc(db, `inventory_projects/${project.id}/items`, item.id))
      await batch.commit()
      setMoveOpen(prev => { const n = { ...prev }; delete n[item.id]; return n })
    } finally {
      setMoving(null)
    }
  }

  async function removeItem(item: InventoryItemDoc) {
    await deleteDoc(doc(db, `inventory_projects/${project.id}/items`, item.id))
    // Deleting a not-yet-returned item would otherwise permanently understate
    // availability — give the unit back unless it was already returned, or
    // was still pending (never decremented in the first place).
  }

  async function markAllReturned() {
    await onUpdate({ status: 'returned' })
    for (const item of items.filter(i => i.status === 'checked-out')) {
      await updateDoc(doc(db, `inventory_projects/${project.id}/items`, item.id), {
        status: 'returned',
        checkinTimestamp: new Date().toISOString(),
      })
    }
  }

  async function archiveProject() {
    await onUpdate({ status: 'archived' })
  }

  async function unarchiveProject() {
    await onUpdate({ status: 'active' })
  }

  async function withActionFlash(state: 'complete' | 'archive' | 'unarchive', action: () => Promise<void>) {
    setActionState(state)
    await Promise.all([action(), new Promise(r => setTimeout(r, 600))])
    setActionState('idle')
  }

  function startEdit() {
    setEditName(project.name)
    setEditReturn(project.returnDate)
    setEditBorrowers(project.borrowers ?? [])
    setEditing(true)
  }

  async function saveEdit() {
    setSavingEdit(true)
    try {
      const borrowerIds = borrowerIdsFor(editBorrowers, borrowerCandidates, project.borrowerIds ?? [])
      await onUpdate({
        name: editName, returnDate: editReturn, borrowers: editBorrowers, borrowerIds,
        // Someone removed is no longer asked to sign; someone added is asked
        // with Send for signing under Contract signatures
        ...(project.pendingSignatureUids && { pendingSignatureUids: project.pendingSignatureUids.filter(id => borrowerIds.includes(id)) }),
      })
      setEditing(false)
    } finally {
      setSavingEdit(false)
    }
  }

  function generateContract() {
    const win = window.open('', '_blank')
    if (!win) return
    win.document.write(buildEquipmentContractHtml({
      projectName: project.name,
      borrowerName: project.borrowers?.join(', ') ?? '',
      signers: project.borrowers ?? [],
      dateFrom: formatDate(project.checkoutDate),
      dateTo: formatDate(project.returnDate),
      items: items.map(i => ({
        product: i.equipmentName,
        time: i.checkoutTimestamp ? new Date(i.checkoutTimestamp).toLocaleString() : '',
      })),
    }))
    win.document.close()
    let printed = false
    const doPrint = () => { if (printed) return; printed = true; win.print() }
    win.addEventListener('load', doPrint)
    setTimeout(doPrint, 500)
  }

  const itemStatusClass = (s: string) =>
    s === 'checked-out' ? 'item-status-checked-out' :
    s === 'returned' ? 'item-status-returned' :
    s === 'damaged' ? 'item-status-damaged' :
    s === 'pending' ? 'item-status-pending' : 'item-status-missing'

  const statusRowClass = (s: string) => `status-row-${s}`

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <ScanFlash flash={flash} />
      {notInProject && <NotInProjectModal data={notInProject} onClose={() => setNotInProject(null)} />}
      {infoItem && <InfoModal item={infoItem} cohorts={cohorts} pricingEnabled={pricingEnabled} onClose={() => setInfoItem(null)} />}
      {showPicker && (
        <EquipmentPicker
          onClose={() => setShowPicker(false)}
          onPick={item => { setShowPicker(false); addItemManual(item.name, item.id) }}
        />
      )}

      <button className="back-btn" onClick={onBack}>← Dashboard</button>

      {overdue && (
        <div className="missing-warning-banner">
          <AlertTriangle size={18} />
          <span>This project is <strong>{overdueDays(project.returnDate)} days overdue</strong>. Please return equipment.</span>
        </div>
      )}

      <div className="project-detail-header">
        <div style={{ flex: 1 }}>
          {editing ? (
            // Fields wrap onto their own lines on a phone instead of squeezing the date
            <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: '.5rem' }}>
              <label style={{ flex: '2 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4, fontSize: '.75rem', color: '#a9aeb8', fontWeight: 600 }}>
                Project name
                <input
                  className="manual-add-input"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </label>
              <label style={{ flex: '1 1 160px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4, fontSize: '.75rem', color: '#a9aeb8', fontWeight: 600 }}>
                Return date
                <input
                  className="manual-add-input"
                  type="date"
                  value={editReturn}
                  onChange={e => setEditReturn(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', minHeight: 40 }}
                />
              </label>
              <div className="form-group" style={{ flexBasis: '100%', margin: 0 }}>
                <span style={{ display: 'block', fontSize: '.75rem', color: '#a9aeb8', fontWeight: 600, marginBottom: 4 }}>Borrowers</span>
                <BorrowerPicker borrowers={editBorrowers} onChange={setEditBorrowers} candidates={borrowerCandidates} />
              </div>
              <div style={{ display: 'flex', gap: '.5rem', flexBasis: '100%' }}>
                <button className="manual-add-btn" onClick={saveEdit} disabled={savingEdit}>{savingEdit ? 'Saving…' : 'Save'}</button>
                <button className="secondary-btn" style={{ padding: '.4rem .8rem' }} onClick={() => setEditing(false)}>Cancel</button>
              </div>
            </div>
          ) : (
            <>
              <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: '#dfe2eb', margin: '0 0 .5rem' }}>
                {project.name}
              </h1>
              <div className="project-detail-meta">
                {project.borrowers?.length > 0 && (
                  <span><Users size={14} /> {project.borrowers.join(', ')}</span>
                )}
                <span><Calendar size={14} /> {formatDate(project.checkoutDate)} – {formatDate(project.returnDate)}</span>
                {project.equipmentManagerName && (
                  <span><Clock size={14} /> {project.equipmentManagerName}</span>
                )}
              </div>
            </>
          )}
        </div>
        <button className="secondary-btn" style={{ padding: '.4rem .75rem' }} onClick={() => editing ? setEditing(false) : startEdit()} aria-label={editing ? 'Stop editing project' : 'Edit project'} aria-expanded={editing}>
          <Edit2 size={14} />
        </button>
      </div>

      <div className="project-actions">
        <button className="primary-btn" onClick={generateContract}>
          Download Contract PDF
        </button>
        <RentalSummaryButton
          input={() => projectSummaryInput(project, items)}
          catalog={catalog}
          className="secondary-btn"
        />
        {((['active', 'checked-out'].includes(project.status) && actionState === 'idle') || actionState === 'complete') && (
          <button
            className="secondary-btn"
            disabled={actionState === 'complete'}
            style={actionState === 'complete' ? { background: '#4edea3', borderColor: '#4edea3', color: '#000' } : undefined}
            onClick={() => withActionFlash('complete', async () => { await markAllReturned(); await archiveProject() })}
          >
            {actionState === 'complete' ? <><Check size={16} /> Done!</> : <><CheckCircle2 size={16} /> Complete & Archive</>}
          </button>
        )}
        {((project.status === 'returned' && actionState === 'idle') || actionState === 'archive') && (
          <button
            className="secondary-btn"
            disabled={actionState === 'archive'}
            style={actionState === 'archive' ? { background: '#4edea3', borderColor: '#4edea3', color: '#000' } : undefined}
            onClick={() => withActionFlash('archive', archiveProject)}
          >
            {actionState === 'archive' ? <><Check size={16} /> Archived!</> : <><ArchiveRestore size={16} /> Archive</>}
          </button>
        )}
        {((project.status === 'archived' && actionState === 'idle') || actionState === 'unarchive') && (
          <button
            className="secondary-btn"
            disabled={actionState === 'unarchive'}
            style={actionState === 'unarchive' ? { background: '#4edea3', borderColor: '#4edea3', color: '#000' } : undefined}
            onClick={() => withActionFlash('unarchive', unarchiveProject)}
          >
            {actionState === 'unarchive' ? <><Check size={16} /> Unarchived!</> : <><ArchiveRestore size={16} /> Unarchive</>}
          </button>
        )}
        {confirmDelete ? (
          <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
            <span style={{ fontSize: '.85rem', color: '#ff5449' }}>Delete this project permanently?</span>
            <button
              className="danger-btn"
              disabled={deleting}
              onClick={async () => { setDeleting(true); await onDelete() }}
            >
              {deleting ? 'Deleting…' : 'Yes, delete'}
            </button>
            <button className="secondary-btn" onClick={() => setConfirmDelete(false)}>Cancel</button>
          </div>
        ) : (
          <button className="secondary-btn danger-btn" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={16} /> Delete
          </button>
        )}
      </div>

      <ContractSignatures project={project} items={items} />

      {/* Scanner */}
      {/* On computers the USB scanner listens silently (hidden input below) —
          only the camera / phone sessions light up the scan panel. */}
      <div className={`scan-monitor${(scanActive || (usbActive && !usbByDefault) || !!remoteSessionId) ? ' active' : ''}`}>
        {/* Mode tabs + action buttons */}
        <div className="scan-monitor-header">
          <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
            <button
              className={`category-btn${scanMode === 'checkout' ? ' active' : ''}`}
              style={{ borderRadius: 6 }}
              disabled={scanActive || !!remoteSessionId}
              onClick={() => { setScanMode('checkout'); usbInputRef.current?.focus({ preventScroll: true }) }}
            >Checkout</button>
            <button
              className={`category-btn${scanMode === 'checkin' ? ' active' : ''}`}
              style={{ borderRadius: 6 }}
              disabled={scanActive || !!remoteSessionId}
              onClick={() => { setScanMode('checkin'); usbInputRef.current?.focus({ preventScroll: true }) }}
            >Check-in</button>
          </div>
          <div className="scan-monitor-actions">
            {/* Local camera */}
            {!remoteSessionId && <ScanKindToggle value={scanKind} onChange={changeScanKind} />}
            {!remoteSessionId && (
              scanActive
                ? <button className="scan-stop-btn" onClick={stopScanner}><ZapOff size={14} /> Stop</button>
                : <button className="manual-add-btn" onClick={() => startScanner()}><Scan size={14} /> This Device</button>
            )}
            {/* USB / Bluetooth barcode scanner */}
            {!remoteSessionId && !scanActive && !usbByDefault && (
              usbActive
                ? <button className="scan-stop-btn" onClick={() => { setUsbActive(false); setUsbInput('') }}><ZapOff size={14} /> Stop</button>
                : <button className="manual-add-btn" onClick={() => { setUsbActive(true); setTimeout(() => usbInputRef.current?.focus({ preventScroll: true }), 0) }}><ScanBarcode size={14} /> USB Scanner</button>
            )}
            {/* Remote scanner */}
            {!scanActive && (
              remoteSessionId
                ? <button className="scan-stop-btn" onClick={stopRemoteSession}><ZapOff size={14} /> Stop</button>
                : <button className="manual-add-btn" style={{ background: 'rgba(76,217,100,.12)', borderColor: 'rgba(76,217,100,.3)', color: '#4edea3' }} onClick={startRemoteSession}>
                    <Smartphone size={14} /> Mobile
                  </button>
            )}
          </div>
        </div>

        {/* Local scan status */}
        {scanActive && (
          <div className="scan-monitor-status" style={{ marginBottom: '.75rem' }}>
            <div className="scan-pulse" />
            Scanning on this device ({scanMode})…
          </div>
        )}
        <div style={{ position: 'relative', display: scanActive ? 'block' : 'none' }}>
          <video ref={videoRef} playsInline muted style={{ width: '100%', maxHeight: scanKind === 'barcode' ? 300 : 240, borderRadius: 8, display: 'block', background: '#000', objectFit: 'cover' }} />
          {scanKind === 'barcode' && <BarcodeGuide />}
          {scanKind === 'barcode' && <ZoomButtons key={String(!!zoom)} zoom={zoom} />}
        </div>

        {/* USB scanner input — the scanner types here and presses Enter */}
        {usbActive && (
          <div style={usbByDefault ? { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0, pointerEvents: 'none' } : { marginBottom: '.75rem' }}>
            {!usbByDefault && (
              <div className="scan-monitor-status" style={{ marginBottom: '.5rem' }}>
                <div className="scan-pulse" />
                Ready for barcode scanner ({scanMode}) — just scan, anywhere on this page
              </div>
            )}
            <input
              ref={usbInputRef}
              value={usbInput}
              onChange={e => onUsbInputChange(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); submitUsbScan() } }}
              placeholder="Scan a barcode…"
              autoComplete="off"
              spellCheck={false}
              tabIndex={usbByDefault ? -1 : undefined}
              aria-hidden={usbByDefault || undefined}
              style={{ width: '100%', padding: '10px 12px', background: '#262a31', border: '1px solid #4edea3', borderRadius: 8, color: '#dfe2eb', fontFamily: 'monospace', fontSize: '.9rem', outline: 'none' }}
            />
          </div>
        )}

        {/* Remote session: QR code for mobile to scan */}
        {remoteSessionId && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem', padding: '1rem 0' }}>
            <div className="scan-monitor-status">
              <div className="scan-pulse" />
              Remote session active ({scanMode}) — {remoteScanCount} scanned
            </div>
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, display: 'inline-block' }}>
              <QRCodeSVG value={`${window.location.origin}/scan/${remoteSessionId}`} size={200} level="H" />
            </div>
            <p style={{ fontSize: '.8rem', color: '#979ca7', textAlign: 'center', maxWidth: 280 }}>
              Scan this QR code on a mobile device to start scanning equipment into this project.
              In the installed app you can also choose Inventory → Phone scanner, then scan the code (no extra sign-in).
            </p>
            <p style={{ fontSize: '.6875rem', color: '#8c919b', fontFamily: 'monospace', wordBreak: 'break-all', textAlign: 'center', maxWidth: 320 }}>
              {window.location.origin}/scan/{remoteSessionId}
            </p>
          </div>
        )}

        {remoteError && (
          <div style={{ background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.3)', borderRadius: 8, padding: '8px 12px', fontSize: '.8rem', color: '#f87171', display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={13} /> {remoteError}
          </div>
        )}

        {scanEntries.length === 0 && !scanActive && (!usbActive || usbByDefault) && !remoteSessionId && (
          <div className="scan-waiting">
            {usbByDefault
              ? <>A plugged-in barcode scanner works automatically on this page. Or use <strong>This Device</strong> to scan QR codes or barcodes (choose above) with this camera, or <strong>Mobile</strong> to use a phone as a scanner.</>
              : <>Use <strong>This Device</strong> to scan QR codes or barcodes (choose above) with this camera, <strong>USB Scanner</strong> for a plugged-in or Bluetooth barcode scanner, or <strong>Mobile</strong> to use a phone as a scanner.</>}
          </div>
        )}

        {scanEntries.length > 0 && (
          <>
            <div className="scan-list">
              {scanEntries.map((e, i) => (
                <div className="scan-entry" key={i}>
                  <span className="scan-entry-name">
                    {e.name}
                    {e.note && <span style={{ marginLeft: 8, fontSize: '.72rem', color: e.warn ? '#f5a623' : '#4edea3' }}>{e.note}</span>}
                  </span>
                  <span className="scan-entry-time">{e.time}</span>
                </div>
              ))}
            </div>
            <div className="scan-count">{scanEntries.length} scanned this session</div>
          </>
        )}

        {scanActive && (
          <button className="scan-done-btn" onClick={stopScanner}>
            <Check size={16} /> Done Scanning
          </button>
        )}
      </div>

      {/* Manual add */}
      <div className="manual-add-section">
        <button className="equip-picker-open-btn" onClick={() => setShowPicker(true)}>
          <Plus size={16} /> Add Equipment from Catalog
        </button>
        <div className="manual-add-row">
          <input
            className="manual-add-input"
            placeholder="Or type equipment name..."
            value={manualInput}
            onChange={e => setManualInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && addItemManual(manualInput)}
          />
          <button
            className="manual-add-btn"
            disabled={!manualInput.trim()}
            onClick={() => addItemManual(manualInput)}
          >
            <Plus size={14} /> Add
          </button>
        </div>
        {kits.length > 0 && (
          <div className="manual-add-row" style={{ marginTop: 8 }}>
            <select className="manual-add-input" aria-label="Kit to check out" value={kitPick} onChange={e => setKitPick(e.target.value)}>
              <option value="">Add a kit…</option>
              {[...kits].sort((a, b) => a.name.localeCompare(b.name)).map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select>
            <button className="manual-add-btn" disabled={!kitPick || kitBusy}
              onClick={async () => {
                const time = new Date().toLocaleTimeString()
                await addKit(kitPick, (name, note, warn = false) => setScanEntries(prev => [{ name, time, note, warn }, ...prev.slice(0, 19)]))
                setKitPick('')
              }}>
              <Plus size={14} /> Add kit
            </button>
          </div>
        )}
      </div>

      {/* Return summary */}
      {items.length > 0 && (
        <div className="return-summary-bar">
          {pendingCount > 0 && <span className="return-stat pending"><Clock size={14} /> {pendingCount} pending</span>}
          <span className="return-stat returned"><Check size={14} /> {returnedCount} returned</span>
          <span className="return-stat checked-out"><Package size={14} /> {checkedOutCount} out</span>
          {missingCount > 0 && <span className="return-stat missing"><AlertTriangle size={14} /> {missingCount} missing</span>}
        </div>
      )}

      {/* Items list */}
      {items.length === 0 ? (
        <div className="inv-empty">No items added yet</div>
      ) : (
        <div className="project-items-list">
          {items.map(item => (
            <div key={item.id}>
              <div className={`project-item-row ${statusRowClass(item.status)}`}>
                {catalog.get(item.equipmentId) ? (
                  <button
                    type="button"
                    className="project-item-name project-item-name-link"
                    title="Show image and info"
                    onClick={() => setInfoItem(catalog.get(item.equipmentId) ?? null)}
                  >
                    {itemDisplayName(item)}
                  </button>
                ) : (
                  <span className="project-item-name">{itemDisplayName(item)}</span>
                )}
                <span className="project-item-time">
                  {item.status === 'returned' && item.checkinTimestamp
                    ? new Date(item.checkinTimestamp).toLocaleString()
                    : item.checkoutTimestamp ? new Date(item.checkoutTimestamp).toLocaleString() : ''}
                </span>
                {item.status === 'returned' ? (
                  <button
                    className={`project-item-status ${itemStatusClass(item.status)}`}
                    style={{ cursor: 'pointer', border: 'none' }}
                    title="Undo — check this item back out"
                    onClick={() => undoReturn(item)}
                  >
                    {item.status}
                  </button>
                ) : (
                  <span className={`project-item-status ${itemStatusClass(item.status)}`}>{item.status}</span>
                )}
                <div className="item-action-btns">
                  {item.status === 'pending' && (
                    <button className="item-checkout-btn" title="Check Out" onClick={() => checkOutItem(item)}>
                      <Package size={14} /> Check Out
                    </button>
                  )}
                  {item.status === 'checked-out' && (
                    <>
                      <button className="item-return-btn" title="Return" onClick={() => returnItem(item)}>
                        <Check size={16} /><span className="item-action-label">Return</span>
                      </button>
                      <button
                        className="item-damage-toggle-btn"
                        title="Mark Damaged"
                        onClick={() => setInlineDamage(prev => ({ ...prev, [item.id]: '' }))}
                      >
                        <AlertTriangle size={14} /><span className="item-action-label">Damaged</span>
                      </button>
                      <button className="item-missing-btn" title="Mark Missing" onClick={() => markMissing(item)}>
                        <span className="item-action-icon">?</span><span className="item-action-label">Missing</span>
                      </button>
                    </>
                  )}
                  {item.status === 'damaged' && (
                    <button className="item-return-btn" title="Resolved" onClick={() => resolveDamage(item)}>
                      <Check size={16} /><span className="item-action-label">Resolved</span>
                    </button>
                  )}
                  {item.status === 'missing' && (
                    <button className="item-return-btn" title="Found" onClick={() => returnItem(item)}>
                      <Check size={16} /><span className="item-action-label">Found</span>
                    </button>
                  )}
                  <button
                    className="item-missing-btn"
                    title="Move to another project"
                    onClick={() => setMoveOpen(prev => {
                      const n = { ...prev }
                      if (item.id in n) delete n[item.id]; else n[item.id] = ''
                      return n
                    })}
                  >
                    <ArrowRightLeft size={14} /><span className="item-action-label">Move</span>
                  </button>
                  <button className="item-remove-btn" title="Remove" onClick={() => removeItem(item)}>
                    <Trash2 size={14} /><span className="item-action-label">Remove</span>
                  </button>
                </div>
              </div>
              {item.status === 'damaged' && item.damageNotes && (
                <div className="checkin-inline-damage">
                  <span style={{ fontSize: '.8rem', color: '#f6ae2d' }}>{item.damageNotes}</span>
                </div>
              )}
              {moveOpen[item.id] !== undefined && (
                <div className="checkin-inline-damage">
                  {moveTargets.length > 0 ? (
                    <>
                      <select
                        className="checkin-damage-input"
                        value={moveOpen[item.id]}
                        onChange={e => setMoveOpen(prev => ({ ...prev, [item.id]: e.target.value }))}
                      >
                        <option value="">Move to project…</option>
                        {moveTargets.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name}{p.borrowers?.length ? ` — ${p.borrowers.join(', ')}` : ''}
                          </option>
                        ))}
                      </select>
                      <button
                        className="checkin-damage-save-btn"
                        disabled={!moveOpen[item.id] || moving === item.id}
                        onClick={() => moveItem(item, moveOpen[item.id])}
                      >
                        <ArrowRightLeft size={13} /> {moving === item.id ? 'Moving…' : 'Move'}
                      </button>
                    </>
                  ) : (
                    <span style={{ fontSize: '.8rem', color: '#979ca7' }}>No other active projects to move to.</span>
                  )}
                </div>
              )}
              {inlineDamage[item.id] !== undefined && (
                <div className="checkin-inline-damage">
                  <input
                    className="checkin-damage-input"
                    placeholder="Describe damage..."
                    value={damageEdit[item.id] ?? ''}
                    onChange={e => setDamageEdit(prev => ({ ...prev, [item.id]: e.target.value }))}
                  />
                  <button
                    className="checkin-damage-save-btn"
                    disabled={!damageEdit[item.id]?.trim()}
                    onClick={() => saveDamage(item, damageEdit[item.id] ?? '')}
                  >
                    Save Damage
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
