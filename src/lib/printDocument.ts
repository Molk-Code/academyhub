// Show a generated HTML document (contract, printout) and offer to print it.
// On desktop it opens in a new window and prints, as before. In the installed
// app and on phones and tablets a blank new window has no way back to the app,
// so the document opens in a full-screen in-app view with Back and Print; the
// system back gesture closes it too.

function prefersInAppView(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
    || window.matchMedia('(pointer: coarse)').matches
}

export function printDocument(html: string, opts: { autoPrint?: boolean } = {}) {
  const autoPrint = opts.autoPrint ?? true
  if (prefersInAppView()) {
    openInAppView(html)
    return
  }
  const win = window.open('', '_blank')
  if (!win) {
    openInAppView(html)
    return
  }
  win.document.write(html)
  win.document.close()
  if (!autoPrint) return
  let printed = false
  const doPrint = () => { if (printed) return; printed = true; win.focus(); win.print() }
  win.addEventListener('load', doPrint)
  setTimeout(doPrint, 500)
}

const VIEW_ID = 'cf-document-view'

function openInAppView(html: string) {
  document.getElementById(VIEW_ID)?.remove()

  const overlay = document.createElement('div')
  overlay.id = VIEW_ID
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:#e4e4e7'

  const bar = document.createElement('div')
  bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;'
    + 'padding:calc(env(safe-area-inset-top) + 8px) 12px 8px;background:#18181b;border-bottom:1px solid rgba(255,255,255,.1)'
  const btn = (label: string, primary: boolean) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.style.cssText = 'min-height:44px;padding:0 16px;border-radius:12px;font:600 15px/1 system-ui,sans-serif;border:0;cursor:pointer;'
      + (primary ? 'background:#ea580c;color:#fff' : 'background:transparent;color:#f4f4f5')
    return b
  }
  const back = btn('‹ Back', false)
  const print = btn('Print / Save PDF', true)
  bar.append(back, print)

  const frame = document.createElement('iframe')
  frame.title = 'Document'
  frame.srcdoc = html
  frame.style.cssText = 'flex:1;width:100%;border:0;background:#fff;padding-bottom:env(safe-area-inset-bottom)'

  overlay.append(bar, frame)
  document.body.appendChild(overlay)
  const prevOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'

  // A history entry so the phone's back gesture closes the view, not the page
  history.pushState({ ...history.state, cfDocumentView: true }, '')
  let closed = false
  const teardown = () => {
    if (closed) return
    closed = true
    window.removeEventListener('popstate', onPop)
    document.removeEventListener('keydown', onKey)
    overlay.remove()
    document.body.style.overflow = prevOverflow
  }
  const onPop = () => teardown()
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
  const close = () => {
    if (closed) return
    if (history.state?.cfDocumentView) history.back()  // popstate tears down
    else teardown()
  }
  window.addEventListener('popstate', onPop)
  document.addEventListener('keydown', onKey)
  back.addEventListener('click', close)
  print.addEventListener('click', () => {
    try { frame.contentWindow?.focus(); frame.contentWindow?.print() } catch { window.print() }
  })
  back.focus()
}
