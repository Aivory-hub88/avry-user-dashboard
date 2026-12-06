"use client"
import { asset } from "@/lib/asset";

import Link from "next/link"
import Image from "next/image"
import { usePathname } from "next/navigation"
import { useEffect, useState, useSyncExternalStore } from "react"
import { CircleHelp, X } from "lucide-react"
import { START_TOUR_EVENT } from "@/lib/productTours"
import { useMobileNav } from "./MobileNav"
import { useTranslations } from "next-intl"
import { getWorkflowCount } from "@/hooks/useWorkflows"
import { useAgentApprovals } from "@/hooks/useAgentApprovals"
import { AuthManager } from "@/lib/authManager"
import { canAccessNavKey, isNavKeyAllowedForTeam } from "@/lib/moduleAccess"
import { LOCKED_NAV_KEYS } from "@/lib/freePreview"
import { useIsFreeAccount } from "@/hooks/usePlanAccess"
import { LockIcon } from "@/components/upgrade/UpgradeModal"
import { useTeamAccess } from "@/hooks/useTeamAccess"
import LanguagePill from "./LanguagePill"
import { useSidebarCollapse } from "@/hooks/useSidebarCollapse"
import UserProfile from "../UserProfile"

function ChevronLeft() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m15 18-6-6 6-6"/>
    </svg>
  )
}

function ChevronRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6"/>
    </svg>
  )
}

function ConsoleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
      <line x1="8" y1="21" x2="16" y2="21"/>
      <line x1="12" y1="17" x2="12" y2="21"/>
    </svg>
  )
}

function DashboardIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7"/>
      <rect x="14" y="3" width="7" height="7"/>
      <rect x="14" y="14" width="7" height="7"/>
      <rect x="3" y="14" width="7" height="7"/>
    </svg>
  )
}

function DiagnosticsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
    </svg>
  )
}

function BlueprintIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5.5 8.5 9 12l-3.5 3.5L2 12l3.5-3.5Z" />
      <path d="m12 2 3.5 3.5L12 9 8.5 5.5 12 2Z" />
      <path d="M18.5 8.5 22 12l-3.5 3.5L15 12l3.5-3.5Z" />
      <path d="m12 15 3.5 3.5L12 22l-3.5-3.5L12 15Z" />
    </svg>
  )
}

function RoadmapIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 21V9a2 2 0 0 1 2-2h2"/>
      <path d="M14 21V13a2 2 0 0 1 2-2h2"/>
      <path d="M10 9a2 2 0 0 1 2-2h2"/>
      <path d="M18 13a2 2 0 0 1 2-2h2"/>
    </svg>
  )
}

function MailIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="4" width="20" height="16" rx="2"/>
      <path d="m22 7-10 6L2 7"/>
    </svg>
  )
}

function WorkflowsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7"/>
      <rect x="14" y="3" width="7" height="7"/>
      <rect x="14" y="14" width="7" height="7"/>
      <rect x="3" y="14" width="7" height="7"/>
    </svg>
  )
}

function ExecutionLogsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14 2 14 8 20 8"/>
      <line x1="16" y1="13" x2="8" y2="13"/>
      <line x1="16" y1="17" x2="8" y2="17"/>
      <polyline points="10 9 9 9 8 9"/>
    </svg>
  )
}

function IntegrationsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="5" r="3"/>
      <circle cx="6" cy="12" r="3"/>
      <circle cx="18" cy="19" r="3"/>
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
    </svg>
  )
}

function AgentsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="10" rx="2"/>
      <circle cx="12" cy="5" r="2"/>
      <path d="M12 7v4"/>
      <line x1="8" y1="16" x2="8" y2="16"/>
      <line x1="16" y1="16" x2="16" y2="16"/>
    </svg>
  )
}

function WorkspaceIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2L2 7l10 5 10-5-10-5z" />
      <path d="M2 17l10 5 10-5" />
      <path d="M2 12l10 5 10-5" />
    </svg>
  )
}

function CrmIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  )
}

function SettingsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3"/>
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
    </svg>
  )
}

function HomeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
      <polyline points="9 22 9 12 15 12 15 22"/>
    </svg>
  )
}

function ProfileIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
      <circle cx="12" cy="7" r="4"/>
    </svg>
  )
}

function ExploreIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 2 7 12 12 22 7 12 2"/>
      <polyline points="2 12 12 17 22 12"/>
      <polyline points="2 17 12 22 22 17"/>
    </svg>
  )
}

const NAV_ICONS: Record<string, React.FC> = {
  console: ConsoleIcon,
  workspace: WorkspaceIcon,
  crm: CrmIcon,
  diagnostics: DiagnosticsIcon,
  blueprint: BlueprintIcon,
  roadmap: RoadmapIcon,
  workflows: WorkflowsIcon,
  executionLogs: ExecutionLogsIcon,
  integrations: IntegrationsIcon,
  mail: MailIcon,
  agents: AgentsIcon,
  settings: SettingsIcon,
  home: HomeIcon,
  profile: ProfileIcon,
  templates: ExploreIcon,
}

const PHONE_QUERY = "(max-width: 767px)"
const subscribePhone = (cb: () => void) => {
  const mq = window.matchMedia(PHONE_QUERY)
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}
const isPhone = () => window.matchMedia(PHONE_QUERY).matches

export default function Sidebar() {
  const pathname = usePathname() || ""
  const [workflowCount, setWorkflowCount] = useState(0)
  const { total: approvalCount } = useAgentApprovals()
  // account_type + allowedModules drive per-module gating (demo accounts see
  // only their granted subset). Read after mount to stay SSR-safe and avoid
  // a hydration mismatch.
  const [accountType, setAccountType] = useState<string | null>(null)
  const [allowedModules, setAllowedModules] = useState<string[] | null | undefined>(null)
  const team = useTeamAccess()
  const t = useTranslations("nav")
  const { collapsed: storedCollapsed, toggle } = useSidebarCollapse()
  // Phones get an off-canvas drawer (always full width when open), not the icon rail.
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false)
  const { open, setOpen } = useMobileNav()
  const collapsed = storedCollapsed && !phone

  useEffect(() => {
    const update = () => setWorkflowCount(getWorkflowCount())
    update()
    window.addEventListener("storage", update)
    window.addEventListener("aivory_workflows_updated", update)
    return () => {
      window.removeEventListener("storage", update)
      window.removeEventListener("aivory_workflows_updated", update)
    }
  }, [])

  useEffect(() => {
    const readAccountType = () => {
      const user = AuthManager.getUser()
      setAccountType(user?.account_type ?? null)
      setAllowedModules(user?.allowed_modules ?? null)
    }
    readAccountType()
    window.addEventListener("authManager:login", readAccountType)
    window.addEventListener("authManager:logout", readAccountType)
    return () => {
      window.removeEventListener("authManager:login", readAccountType)
      window.removeEventListener("authManager:logout", readAccountType)
    }
  }, [])

  const isFree = useIsFreeAccount()

  const navItems = [
    // Approvals now live inside Console itself (agent column badges + the
    // rail's "Waiting on you"), not a separate page — this badge is the one
    // place left that surfaces the total across every agent.
    { key: "console",       href: "/console", badge: approvalCount > 0 ? approvalCount : null },
    { key: "workspace",     href: "/workspace", label: "Workspace" },
    { key: "crm",           href: "/crm", label: "CRM" },
    { key: "agents",        href: "/agents" },
    { key: "diagnostics",   href: "/diagnostics" },
    { key: "blueprint",     href: "/blueprint" },
    { key: "roadmap",       href: "/roadmap" },
    { key: "workflows",     href: "/workflows", badge: workflowCount > 0 ? workflowCount : null },
    { key: "executionLogs", href: "/logs" },
    { key: "integrations",  href: "/integrations" },
    { key: "mail",          href: "/mail", label: "Aivory Mail" },
    { key: "templates",     href: "/templates", label: "Automation Templates" },
    { key: "profile",       href: "/overview", label: "Overview" },
  ].filter((item) => canAccessNavKey(accountType, item.key, allowedModules))
    .filter((item) => !team.restricted || isNavKeyAllowedForTeam(item.key, team.modules))

  return (
    <>
    {open && <div aria-hidden onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-black/55 md:hidden" />}
    <aside
      id="app-sidebar"
      inert={phone && !open}
      className={`flex flex-col h-full bg-[var(--bg-elevated)] border-r border-white/5 transition-all duration-300
        max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:w-[min(280px,85vw)] max-md:overflow-y-auto max-md:shadow-2xl
        ${open ? "max-md:translate-x-0" : "max-md:-translate-x-full max-md:invisible"}
        ${collapsed ? "md:w-12" : "md:w-[220px]"}`}
    >
      {/* Logo / Header */}
      <div className="flex items-center gap-2 px-4 pt-8 pb-4">
        {!collapsed ? (
          <div className="flex items-center">
            <Image
              src={asset("/Aivory_logo_2026.svg?v=20261104")}
              alt="Aivory"
              width={91}
              height={13}
              className="h-[13px] w-auto object-contain"
            />
          </div>
        ) : (
          <div className="flex items-center justify-center w-full py-1">
            <Image
              src={asset("/Aivory_icon_2026.svg?v=20261104")}
              alt="Aivory"
              width={32}
              height={32}
              className="object-contain"
            />
          </div>
        )}
      </div>

      {/* Collapsible Toggle Button (phones: close the drawer instead) */}
      {phone ? (
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close menu"
          className="absolute right-2 top-5 flex h-10 w-10 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
        >
          <X className="h-5 w-5" />
        </button>
      ) : (
      <button
        onClick={toggle}
        className="flex items-center justify-center w-full py-2 text-zinc-400 hover:text-zinc-100 transition-colors"
        title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      >
        {collapsed ? <ChevronRight /> : <ChevronLeft />}
      </button>
      )}

      {/* Navigation */}
      <nav className="flex flex-col gap-0.5 px-2 shrink-0">
        {navItems.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(item.href + "/")
          const Icon = NAV_ICONS[item.key]
          const label = (item as any).label || t(item.key)

          return (
            <Link
              key={item.href}
              href={item.href}
              data-tour={`nav-${item.key}`}
              onClick={() => setOpen(false)}
              className={`flex items-center rounded-lg text-sm transition-colors cursor-pointer group
                ${collapsed
                  ? "justify-center w-9 h-9 mx-auto"
                  : "gap-2 px-3 py-2"
                }
                ${isActive
                  ? "text-zinc-100 bg-white/5"
                  : "text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
                }
              `}
            >
              <Icon />
              {!collapsed && (
                <div className="flex items-center justify-between flex-1">
                  <span>{label}</span>
                  {"badge" in item && item.badge !== null && (
                    <span className="bg-white/10 text-zinc-300 text-xs px-2 py-0.5 rounded-full">
                      {item.badge}
                    </span>
                  )}
                  {isFree && LOCKED_NAV_KEYS.includes(item.key) && (
                    <span className="text-zinc-500" title="Available on paid plans">
                      <LockIcon />
                    </span>
                  )}
                </div>
              )}
              {!collapsed && (
                <span className="sr-only">{label}</span>
              )}
            </Link>
          )
        })}
      </nav>

      {/* Bottom Section */}
      <div className="mt-auto shrink-0 pt-4 border-t border-white/5">
        <UserProfile collapsed={collapsed} />
        <div className="px-2">
          <LanguagePill collapsed={collapsed} />
          <button
            type="button"
            data-tour="tour-button"
            onClick={() => {
              setOpen(false)
              window.dispatchEvent(new Event(START_TOUR_EVENT))
            }}
            className={`flex w-full items-center rounded-lg text-sm transition-colors cursor-pointer text-zinc-400 hover:text-zinc-100 hover:bg-white/5
              ${collapsed ? "justify-center w-9 h-9 mx-auto" : "gap-2 px-3 py-2"}
            `}
            aria-label="Take a tour of this page"
          >
            <CircleHelp className="h-4 w-4" />
            {!collapsed && <span>Tour</span>}
          </button>
          <Link
            href="/"
            className={`flex items-center rounded-lg text-sm transition-colors cursor-pointer group
              ${collapsed
                ? "justify-center w-9 h-9 mx-auto"
                : "gap-2 px-3 py-2"
              }
              text-zinc-400 hover:text-zinc-100 hover:bg-white/5
            `}
          >
            <HomeIcon />
            {!collapsed && <span>{t("home")}</span>}
          </Link>
        </div>
      </div>
    </aside>
    </>
  )
}
