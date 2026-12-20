# iOS app: UI rules (standing)

Set by the product owner, 2026-12-20. Apply to every screen shown inside the Aivory iOS app. Do not wait to be told again.

1. **One tone for controls.** Every button, chip and control uses the same surface, `rgb(214 234 240 / 0.08)`, with `#f3f5f5` text. No white or light-filled button next to a dark one. Emphasis comes from weight (`font-medium` / `font-semibold`) or position, never from a second colour. Cards use `rgb(214 234 240 / 0.05)` with a `rgb(214 234 240 / 0.09)` border. Liquid Glass is only for the dock and round buttons; everything else is flat like the Claude iOS app.
2. **No website chrome inside the app.** No "AIVORY" banner, no hamburger, no web sidebar, on any page. Dock tabs draw their own header; every other page gets the iOS back bar (`MobileTopBar` in `components/shared/MobileNav.tsx`) or its own `data-ios-screen` header. Pages that are for the Mac app and the website only (Workflows, Automation Templates, Diagnostics, Blueprint, Roadmap) are not linked from the app.
3. **English by default.** All text is English unless the person chose Bahasa Indonesia (`aivory_locale`, `getInitialLocale()` in `hooks/useLocale.tsx`). Never hard-code Indonesian copy; branch on the locale.
4. **No "AI slop" UI.** No pastel warning boxes, pill badges, uppercase eyebrow labels, or stacked boxes. An error says what happened and what to do.
5. **No fake UI.** A control that does nothing is a lie: build it or leave it out. `window.confirm` does not work in the app; ask in place (see Revoke in `IosIntegrations`).
6. **Show a preview before deploying.**
