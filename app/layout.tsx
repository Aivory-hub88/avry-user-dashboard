import SessionKeepAlive from "@/components/auth/SessionKeepAlive"
import type { Metadata } from "next"
import { Inter_Tight, Nunito, Manrope } from "next/font/google"
import Sidebar from "@/components/shared/Sidebar"
import { MobileNavProvider, MobileTopBar } from "@/components/shared/MobileNav"
import ClientShell from "@/components/ClientShell"
import TourHost from "@/components/tour/TourHost"
import SessionExpiredNotice from "@/components/SessionExpiredNotice"
import LocaleWrapper from "@/components/LocaleWrapper"
import DashboardEntryGate from "@/components/routing/dashboard-entry-gate"
import DemoRouteGuard from "@/components/routing/demo-route-guard"
import PaidRouteLock from "@/components/upgrade/PaidRouteLock"
import UpgradeModal from "@/components/upgrade/UpgradeModal"
import { TokenInitializer } from "@/components/TokenInitializer"
import { STORAGE_OWNER_GUARD_JS } from "@/lib/storageOwnerGuard"
import { ModeProvider } from "@/contexts/ModeContext"
import { RouterProvider } from "@/contexts/RouterContext"
import { SettingsModalProvider } from "@/contexts/SettingsModalContext"
import { WorkspaceProvider } from "@/contexts/WorkspaceContext"
import "@/styles/globals.css"
import "@/styles/workflow-nodes.css"
import "@/styles/ios-app.css"
import IosDock from "@/components/app/IosDock"
import DesktopPush from "@/components/app/DesktopPush"

const nunito = Nunito({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-nunito",
})

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["200", "300", "400", "500", "600", "700", "800"],
  display: "swap",
  variable: "--font-manrope",
})

export const metadata: Metadata = {
  title: "Aivory Dashboard",
  description: "AI-powered workflow automation dashboard",
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${manrope.variable} ${nunito.variable}`} suppressHydrationWarning>
      <head>
        {/* Before hydration: drop another account's browser caches (lib/storageOwnerGuard). */}
        <script dangerouslySetInnerHTML={{ __html: STORAGE_OWNER_GUARD_JS }} />
        {/* The iOS shell sets window.__AIVORY_APP__ before the page loads; mark <html> at once so the app layout never flashes the desktop one. */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(window.__AIVORY_APP__&&window.__AIVORY_APP__.platform==='ios')document.documentElement.dataset.app='ios'}catch(e){}" }} />
      </head>
      <body className={`flex h-screen bg-[var(--bg-main)] overflow-hidden ${manrope.className}`}>
        <TokenInitializer />
        <SessionKeepAlive />
        <LocaleWrapper>
          <ModeProvider>
            <RouterProvider>
              <SettingsModalProvider>
                <WorkspaceProvider>
                  <DashboardEntryGate>
                    <DemoRouteGuard />
                    <MobileNavProvider>
                      <Sidebar />
                      <div className="flex h-full min-w-0 flex-1 flex-col">
                        <MobileTopBar />
                        <main className="flex-1 flex flex-col min-h-0 min-w-0 overflow-y-auto">
                          <PaidRouteLock>{children}</PaidRouteLock>
                        </main>
                      </div>
                    </MobileNavProvider>
                    <IosDock />
                    <DesktopPush />
                    <ClientShell />
                    <TourHost />
                    <UpgradeModal />
                    <SessionExpiredNotice />
                  </DashboardEntryGate>
                </WorkspaceProvider>
              </SettingsModalProvider>
            </RouterProvider>
          </ModeProvider>
        </LocaleWrapper>
      </body>
    </html>
  )
}
