/**
 * Ask "are you sure?" and resolve true/false.
 * window.confirm always returns false inside the iOS app's WebView, so every "confirm, then do it"
 * button silently did nothing there. On iOS this draws a small in-page dialog instead (one tone,
 * flat); everywhere else it is plain window.confirm. Callers just `await askConfirm(...)`.
 */
const isIos = () =>
  typeof window !== "undefined" &&
  (window as unknown as { __AIVORY_APP__?: { platform?: string } }).__AIVORY_APP__?.platform === "ios"

export function askConfirm(message: string, opts: { yes?: string; no?: string } = {}): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false)
  if (!isIos()) return Promise.resolve(window.confirm(message))

  return new Promise((resolve) => {
    const root = document.createElement("div")
    root.setAttribute("data-no-swipe", "")
    root.setAttribute("role", "alertdialog")
    root.style.cssText =
      "position:fixed;inset:0;z-index:2147483000;display:flex;align-items:flex-end;justify-content:center;" +
      "background:rgba(0,0,0,.55);padding:16px 16px calc(env(safe-area-inset-bottom,0px) + 16px)"
    const sheet = document.createElement("div")
    sheet.style.cssText =
      "width:100%;max-width:420px;background:#141a1d;border:1px solid rgb(214 234 240/.09);border-radius:20px;" +
      "padding:18px;color:#f3f5f5;font:15px/1.4 -apple-system,system-ui,sans-serif"
    const text = document.createElement("p")
    text.textContent = message
    text.style.cssText = "margin:0 0 16px"
    const row = document.createElement("div")
    row.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px"
    const done = (v: boolean) => {
      root.remove()
      resolve(v)
    }
    const btn = (label: string, v: boolean, bold: boolean) => {
      const b = document.createElement("button")
      b.type = "button"
      b.textContent = label
      b.style.cssText =
        "min-height:44px;border:0;border-radius:12px;background:rgb(214 234 240/.08);color:#f3f5f5;font:inherit;" +
        `font-weight:${bold ? 600 : 400}`
      b.onclick = () => done(v)
      return b
    }
    row.append(btn(opts.no ?? "Cancel", false, false), btn(opts.yes ?? "Continue", true, true))
    sheet.append(text, row)
    root.append(sheet)
    root.onclick = (e) => {
      if (e.target === root) done(false)
    }
    document.body.append(root)
  })
}
