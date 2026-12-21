'use client'

import GlassSwitch from '@/components/shared/GlassSwitch'
import { useState, useEffect, useCallback } from 'react'
import { logout } from '@/lib/auth'
import CopySecretRow from '@/components/ui/CopySecretRow'
import { getMarketingUrl } from '@/lib/config'
import { useSettingsModal, SettingsTab } from '@/contexts/SettingsModalContext'
import { ActivateFeaturesSection } from '@/components/settings/ActivateFeaturesSection'
import { ByokSection } from '@/components/settings/ByokSection'
import { NotificationsSection } from '@/components/settings/NotificationsSection'
import { TeamsManager } from '@/components/workspace/TeamsManager'
import { PasskeysSection } from './PasskeysSection'
import { DiagnosticDataSection } from '@/components/settings/DiagnosticDataSection'
import { CREDIT_PACKS, NOT_ACTIVATED_HINT, isActivated, planLabel } from '@/lib/tiers'
import CreditUsageMeter, { useCreditStatus } from '@/components/credits/CreditUsageMeter'
import Link from "next/link"
import {
  listMcpImageTokens,
  createMcpImageToken,
  revokeMcpImageToken,
  McpImageToken,
  CreatedMcpImageToken,
} from '@/lib/mcpImageTokens'

export interface User {
  user_id: string
  email: string
  account_type: string
  tier?: string
}

interface SettingsModalProps {
  user: User | null
}

type TabType = SettingsTab

export function SettingsModal({ user }: SettingsModalProps) {
  const { isOpen, activeTab, openSettingsModal, closeSettingsModal } = useSettingsModal()
  const setActiveTab = (tab: TabType) => openSettingsModal(tab)
  const onClose = closeSettingsModal

  // Local Settings State
  const [autoRefill, setAutoRefill] = useState(true)
  const [useSearchHistory, setUseSearchHistory] = useState(true)
  const [useNotes, setUseNotes] = useState(true)
  
  // Credits State
  const [isAddingCredits, setIsAddingCredits] = useState(false)

  // MCP image download-credentials state (see lib/mcpImageTokens.ts).
  // `od-mcp` is the only image today — this list stays hardcoded until a
  // second Aivory-built MCP server needs the same distribution path.
  const DOWNLOADABLE_IMAGES = ['od-mcp'] as const
  const [imageTokens, setImageTokens] = useState<McpImageToken[]>([])
  const [imageTokensLoading, setImageTokensLoading] = useState(false)
  const [imageTokensError, setImageTokensError] = useState<string | null>(null)
  const [creatingTokenFor, setCreatingTokenFor] = useState<string | null>(null)
  const [newTokenLabel, setNewTokenLabel] = useState('')
  const [tokenCreateLoading, setTokenCreateLoading] = useState(false)
  const [createdToken, setCreatedToken] = useState<CreatedMcpImageToken | null>(null)
  const [userIdCopied, setUserIdCopied] = useState(false)
  const [revokingTokenId, setRevokingTokenId] = useState<string | null>(null)

  const loadImageTokens = useCallback(async () => {
    setImageTokensLoading(true)
    setImageTokensError(null)
    try {
      const tokens = await listMcpImageTokens()
      setImageTokens(tokens)
    } catch (err) {
      setImageTokensError(err instanceof Error ? err.message : 'Failed to load download credentials')
    } finally {
      setImageTokensLoading(false)
    }
  }, [])
  const creditStatus = useCreditStatus()
  const creditPackages = CREDIT_PACKS.map((p) => ({ amount: p.credits, price: p.price, popular: p.popular }))

  useEffect(() => {
    // Load local settings
    const storedRefill = localStorage.getItem('settings_autorefill')
    const storedHistory = localStorage.getItem('settings_searchhistory')
    const storedNotes = localStorage.getItem('settings_notes')

    // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
    // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
    // not restructuring this component's data flow to satisfy the newer
    // React Compiler style rule; see other documented instances of this.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (storedRefill !== null) setAutoRefill(storedRefill === 'true')
    if (storedHistory !== null) setUseSearchHistory(storedHistory === 'true')
    if (storedNotes !== null) setUseNotes(storedNotes === 'true')
  }, [])

  const handleToggle = (key: string, value: boolean, setter: React.Dispatch<React.SetStateAction<boolean>>) => {
    setter(value)
    localStorage.setItem(`settings_${key}`, String(value))
  }

  useEffect(() => {
    // Fetch when the tab opens; loadImageTokens only sets state after its await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (activeTab === 'downloads') loadImageTokens()
  }, [activeTab, loadImageTokens])

  const handleCreateToken = async (imageName: string) => {
    setTokenCreateLoading(true)
    setImageTokensError(null)
    try {
      const created = await createMcpImageToken(imageName, newTokenLabel || undefined)
      setCreatedToken(created)
      setNewTokenLabel('')
      await loadImageTokens()
    } catch (err) {
      setImageTokensError(err instanceof Error ? err.message : 'Failed to create download credential')
    } finally {
      setTokenCreateLoading(false)
    }
  }

  const handleRevokeToken = async (id: string) => {
    setRevokingTokenId(id)
    try {
      await revokeMcpImageToken(id)
      setImageTokens((prev) => prev.filter((tk) => tk.id !== id))
    } catch (err) {
      setImageTokensError(err instanceof Error ? err.message : 'Failed to revoke download credential')
    } finally {
      setRevokingTokenId(null)
    }
  }

  const handleLogout = async () => {
    try {
      await logout()
      if (typeof window !== 'undefined') {
        window.location.href = getMarketingUrl()
      }
    } catch (error) {
      console.error('[SettingsModal] Logout failed:', error)
      alert('Failed to logout. Please try again.')
    }
  }

  if (!isOpen) return null

  // Helper variables for UI
  const displayEmail = user?.email || 'loading...'
  const displayUsername = user?.email?.split('@')[0] || 'User'
  const isSuperAdmin = user?.account_type === 'superadmin'
  const displayTier = planLabel(user?.tier, user?.account_type)
  const activated = isActivated(user?.tier, user?.account_type)

  const sidebarSections = [
    {
      title: 'Account',
      items: [
        { id: 'account', label: 'Account', icon: <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></> },
        { id: 'memory', label: 'Memory', icon: <><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></> },
        { id: 'notifications', label: 'Notifications', icon: <><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></> },
        { id: 'team', label: 'Team', icon: <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></> },
        { id: 'usage', label: 'Usage and credits', icon: <><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></> },
        { id: 'purchases', label: 'Activate Features', icon: <><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></> },
      ]
    },
    {
      title: 'Other',
      items: [
        { id: 'upgrade', label: 'Upgrade to Enterprise', icon: <><path d="M21.5 12H16c-.7 2-2 3-4 3s-3.3-1-4-3H2.5"/><path d="M5.5 5.1L2 12v6c0 1.1.9 2 2 2h16a2 2 0 002-2v-6l-3.4-6.9A2 2 0 0016.8 4H7.2a2 2 0 00-1.8 1.1z"/></> },
        { id: 'byok', label: 'API Keys (BYOK)', icon: <><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.78 7.78 5.5 5.5 0 0 1 7.78-7.78zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></> },
        { id: 'downloads', label: 'Downloads', icon: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></> },
        { id: 'about', label: 'API Platform', icon: <><rect x="4" y="4" width="16" height="16" rx="2" ry="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></> },
      ]
    }
  ]

  return (
    <div className="glass-scrim fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div 
        className="glass-panel w-[90vw] max-w-[1100px] h-[85vh] max-h-[800px] bg-[#1e1e1e] rounded-2xl border border-white/10 flex overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 relative"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Close Button */}
        <button 
          onClick={onClose}
          className="absolute top-5 right-5 w-8 h-8 rounded-full bg-white/5 border border-white/10 text-white/60 hover:text-white hover:bg-white/10 flex items-center justify-center z-10 transition-colors"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>

        {/* Sidebar */}
        <div className="w-[250px] bg-[#181818] border-r border-white/5 flex flex-col p-4 overflow-y-auto">
          {sidebarSections.map((section, idx) => (
            <div key={idx} className="mb-6">
              <div className="text-xs font-medium text-white/40 mb-3 px-3">
                {section.title}
              </div>
              <div className="space-y-1">
                {section.items.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id as TabType)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      activeTab === item.id 
                        ? 'bg-white/10 text-white' 
                        : 'text-white/60 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      {item.icon}
                    </svg>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Main Content Area */}
        <div className="flex-1 bg-[#1e1e1e] p-8 md:p-12 overflow-y-auto relative text-white">
          
          {/* TAB: ACCOUNT */}
          {activeTab === 'account' && (
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-300">
              <h2 className="text-2xl font-semibold mb-8 pb-4 border-b border-white/5">Account</h2>
              
              <div className="mb-10">
                <div className="flex items-center justify-between py-4 border-b border-white/5">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-[#333338] flex items-center justify-center text-white/60">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                    </div>
                    <div>
                      <p className="text-[13px] text-white/60">{displayEmail}</p>
                    </div>
                  </div>
                  <button className="px-4 py-2 text-[13px] font-medium border border-white/10 rounded-md hover:bg-white/5 transition-colors">Change avatar</button>
                </div>
                
                <div className="flex items-center justify-between py-4 border-b border-white/5">
                  <div>
                    <h4 className="text-sm font-medium mb-1">Full Name</h4>
                  </div>
                  <button className="px-4 py-2 text-[13px] font-medium border border-white/10 rounded-md hover:bg-white/5 transition-colors">Change full name</button>
                </div>
                
                <div className="flex items-center justify-between py-4 border-b border-white/5">
                  <div>
                    <h4 className="text-sm font-medium mb-1">Username</h4>
                    <p className="text-[13px] text-white/60">{displayUsername}</p>
                  </div>
                  <button className="px-4 py-2 text-[13px] font-medium border border-white/10 rounded-md hover:bg-white/5 transition-colors">Change username</button>
                </div>

                <div className="flex items-center justify-between py-4 border-b border-white/5">
                  <div className="min-w-0 flex-1 mr-4">
                    <h4 className="text-sm font-medium mb-1">Account User ID</h4>
                    <p className="text-[13px] text-white/60 mb-2">
                      Identifies this account to external integrations (e.g. the Cerveau Odoo widget) that need to share this account&apos;s Cerveau memory and history.
                    </p>
                    <code className="block text-[12px] text-[var(--color-accent-text)] break-all bg-white/[0.04] border border-white/10 rounded-lg px-3.5 py-2.5">
                      {user?.user_id || '—'}
                    </code>
                  </div>
                  <button
                    onClick={() => {
                      if (!user?.user_id) return
                      navigator.clipboard.writeText(user.user_id)
                      setUserIdCopied(true)
                      setTimeout(() => setUserIdCopied(false), 2000)
                    }}
                    disabled={!user?.user_id}
                    className="shrink-0 px-4 py-2 text-[13px] font-medium border border-white/10 rounded-md hover:bg-white/5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {userIdCopied ? 'Copied ✓' : 'Copy'}
                  </button>
                </div>
              </div>

              <PasskeysSection />

              <DiagnosticDataSection />

              {/* Subscription Card */}
              <div className="mb-10">
                <h3 className="text-base font-semibold mb-4">Your Subscription</h3>
                
                <div className="bg-white/5 border border-white/10 rounded-xl p-5 flex items-center justify-between mb-6">
                  <div>
                    <h4 className="text-sm font-medium flex items-center mb-1">
                      {isSuperAdmin
                        ? 'Full platform access'
                        : activated
                          ? 'Thanks for subscribing to Aivory'
                          : 'Your account is not activated yet'} <span className="ml-2 px-2 py-0.5 rounded bg-accent/10 text-accent text-[11px] font-bold uppercase">{displayTier}</span>
                    </h4>
                    <p className="text-[13px] text-white/60">
                      {isSuperAdmin
                        ? 'Every feature is enabled on this account.'
                        : activated
                          ? <>Explore your {displayTier} features. <a href="#" className="underline hover:text-white">Learn more</a></>
                          : `${NOT_ACTIVATED_HINT} for a plan.`}
                    </p>
                  </div>
                  {/* A superadmin already has everything, so there is no plan to
                      manage and nothing above this to upgrade to. Offering both
                      read as the account being under-provisioned. */}
                  {!isSuperAdmin && (
                    <div className="flex gap-3">
                      {activated && (
                        <button className="px-4 py-2 text-[13px] font-medium border border-white/10 rounded-md hover:bg-white/5 transition-colors">Manage</button>
                      )}
                      <Link href="/dashboard/subscriptions" onClick={onClose} className="px-4 py-2 text-[13px] font-medium border border-white/[0.14] bg-white/[0.12] text-white rounded-md hover:bg-white/[0.18] transition-colors">
                        {activated ? 'Upgrade plan' : 'Activate'}
                      </Link>
                    </div>
                  )}
                </div>
              </div>

              {/* System Actions */}
              <div>
                <h3 className="text-base font-semibold mb-4">System</h3>
                
                <div className="flex items-center justify-between py-4 border-b border-white/5">
                  <div><h4 className="text-sm font-medium">Support</h4></div>
                  <button className="px-4 py-2 text-[13px] font-medium border border-white/10 rounded-md hover:bg-white/5 transition-colors">Contact</button>
                </div>
                
                <div className="flex items-center justify-between py-4 border-b border-white/5">
                  <div><h4 className="text-sm font-medium">You are signed in as {displayUsername}</h4></div>
                  <button onClick={handleLogout} className="px-4 py-2 text-[13px] font-medium border border-white/10 rounded-md hover:bg-white/5 transition-colors text-red-400 hover:text-red-300">Sign out</button>
                </div>
              </div>
            </div>
          )}

          {/* TAB: USAGE AND CREDITS */}
          {activeTab === 'usage' && (
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-300">
              <h2 className="text-2xl font-semibold mb-8 pb-4 border-b border-white/5">
                Available usage-based credits
                <span className="block mt-1 text-[13px] font-normal text-white/60">Learn more about how credits work.</span>
              </h2>
              
              {creditStatus && (
                <CreditUsageMeter
                  credits={creditStatus}
                  onTopUp={() => setIsAddingCredits(!isAddingCredits)}
                  className="mb-8"
                />
              )}

              {isAddingCredits && (
                <div className="mb-10 animate-in slide-in-from-top-2 fade-in duration-300">
                  <h3 className="text-base font-semibold mb-4">Intelligence Credit Marketplace</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {creditPackages.map((pkg) => (
                      <button 
                        key={pkg.amount}
                        onClick={() => {
                          // Hand off to the marketing site's checkout rather than
                          // rebuilding the gateway here: that page already carries
                          // the Turnstile gate, the live Midtrans Snap flow and the
                          // receipt email. One payment path to maintain, not two.
                          // A new tab keeps the dashboard session untouched behind it.
                          window.open(
                            `${getMarketingUrl()}/checkout/credits_${pkg.amount}`,
                            '_blank',
                            'noopener,noreferrer'
                          )
                          setIsAddingCredits(false)
                        }}
                        className={`relative flex flex-col items-center justify-center p-5 rounded-xl border transition-all text-center group ${
                          pkg.popular 
                            ? 'bg-accent/5 border-accent/30 hover:border-accent/60 hover:bg-accent/10' 
                            : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'
                        }`}
                      >
                        {pkg.popular && (
                          <span className="absolute -top-2.5 bg-accent text-on-accent text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                            Most Popular
                          </span>
                        )}
                        <span className="text-xl font-bold mb-1 group-hover:scale-105 transition-transform">{pkg.amount.toLocaleString()} IC</span>
                        <span className="text-sm text-white/50">${pkg.price}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mb-10">
                <h3 className="text-base font-semibold mb-4">Manage usage-based credits</h3>
                
                <div className="flex items-center justify-between py-5 border-b border-white/5">
                  <div>
                    <h4 className="text-sm font-medium mb-1">Auto-refill</h4>
                    <p className="text-[13px] text-white/60">When credits are below 500, auto-refill purchased credits</p>
                  </div>
                  <Toggle checked={autoRefill} onChange={(val) => handleToggle('autorefill', val, setAutoRefill)} />
                </div>
              </div>

              <div>
                <h3 className="text-base font-semibold mb-2">Credit usage</h3>
                <p className="text-[13px] text-white/60 mb-6">Manage and view your past invoices <a href="#" className="text-white underline">here</a></p>
                
                <div className="grid grid-cols-4 gap-4">
                  {[
                    { label: 'Text usage', val: '0.00' },
                    { label: 'Image usage', val: '0.00' },
                    { label: 'Video usage', val: '0.00' },
                    { label: 'Audio usage', val: '0.00' },
                  ].map(stat => (
                    <div key={stat.label} className="bg-white/5 border border-white/10 rounded-lg p-4">
                      <div className="text-[13px] text-white/60 mb-3">{stat.label}</div>
                      <div className="text-2xl font-medium mb-1">{stat.val}</div>
                      <div className="text-[11px] text-white/40">credits this cycle</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB: MEMORY */}
          {activeTab === 'memory' && (
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-300">
              <h2 className="text-2xl font-semibold mb-8 pb-4 border-b border-white/5">Memory</h2>
              
              <div className="mb-8">
                <div className="flex items-center justify-between py-5 border-b border-white/5">
                  <div>
                    <h4 className="text-sm font-medium mb-1">Use search history</h4>
                    <p className="text-[13px] text-white/60">Use previous searches to answer future questions</p>
                  </div>
                  <Toggle checked={useSearchHistory} onChange={(val) => handleToggle('searchhistory', val, setUseSearchHistory)} />
                </div>
                
                <div className="flex items-center justify-between py-5 border-b border-white/5">
                  <div>
                    <h4 className="text-sm font-medium mb-1">Notes</h4>
                    <p className="text-[13px] text-white/60">Save simple details from your sessions and use them in future answers</p>
                  </div>
                  <Toggle checked={useNotes} onChange={(val) => handleToggle('notes', val, setUseNotes)} />
                </div>
              </div>

              <div className="h-[300px] w-full border border-white/10 rounded-xl flex items-center justify-center bg-[#1a1a1a]">
                <p className="text-white/40 text-sm">No memories recorded yet</p>
              </div>
            </div>
          )}

          {/* TAB: DOWNLOADS (self-hosted MCP server image credentials) */}
          {activeTab === 'downloads' && (
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-300">
              <h2 className="text-2xl font-semibold mb-8 pb-4 border-b border-white/5">
                Downloads
                <span className="block mt-1 text-[13px] font-normal text-white/60">
                  Credentials for self-hosting Aivory&apos;s own MCP server images. These are proprietary builds, not published to a public registry — a credential here is how your own infrastructure fetches them.
                </span>
              </h2>

              {imageTokensError && (
                <div className="mb-4 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300/90 text-[12px]">
                  {imageTokensError}
                </div>
              )}

              {DOWNLOADABLE_IMAGES.map((imageName) => {
                const tokensForImage = imageTokens.filter((tk) => tk.image_name === imageName)
                const isCreatingHere = creatingTokenFor === imageName

                return (
                  <div key={imageName} className="mb-10">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-base font-semibold font-mono">{imageName}</h3>
                      {!isCreatingHere && !(createdToken && createdToken.image_name === imageName) && (
                        <button
                          onClick={() => { setCreatingTokenFor(imageName); setCreatedToken(null); setImageTokensError(null) }}
                          className="px-4 py-2 text-[13px] font-medium bg-accent/20 hover:bg-accent/30 text-[var(--color-accent-text)] rounded-md border border-accent/30 transition-colors"
                        >
                          Generate credential
                        </button>
                      )}
                    </div>

                    {isCreatingHere && !createdToken && (
                      <div className="bg-white/5 border border-white/10 rounded-xl p-5 mb-4">
                        <label className="block text-white/70 text-[12px] font-medium mb-1.5">Label (optional)</label>
                        <input
                          type="text"
                          value={newTokenLabel}
                          onChange={(e) => setNewTokenLabel(e.target.value.slice(0, 200))}
                          placeholder="e.g. production VPS"
                          className="w-full px-3.5 py-2.5 rounded-lg bg-white/[0.04] border border-white/10 text-white/90 text-[13px] placeholder-white/25 focus:outline-none focus:border-accent/40 transition-colors mb-4"
                        />
                        <div className="flex gap-3">
                          <button
                            onClick={() => handleCreateToken(imageName)}
                            disabled={tokenCreateLoading}
                            className="px-4 py-2.5 rounded-lg bg-accent/20 hover:bg-accent/30 text-[var(--color-accent-text)] text-[13px] font-medium transition-all border border-accent/30 disabled:opacity-50"
                          >
                            {tokenCreateLoading ? 'Creating…' : 'Create credential'}
                          </button>
                          <button
                            onClick={() => { setCreatingTokenFor(null); setNewTokenLabel('') }}
                            className="px-4 py-2.5 rounded-lg text-white/50 hover:text-white text-[13px] transition-colors"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {createdToken && createdToken.image_name === imageName && (
                      <div className="bg-white/5 border border-white/10 rounded-xl p-5 mb-4">
                        <p className="text-white/60 text-[13px] leading-relaxed mb-3">
                          Store this somewhere safe — Aivory never stores or shows the plaintext credential again.
                        </p>
                        <CopySecretRow
                          value={createdToken.token}
                          copyLabel="Copy"
                          copiedLabel="Copied ✓"
                          failedLabel="Copy failed — select the key and press Cmd/Ctrl+C"
                        />

                        <label className="block text-white/70 text-[12px] font-medium mt-4 mb-1.5">Download command</label>
                        <pre className="w-full px-3.5 py-3 rounded-lg bg-black/30 border border-white/10 text-white/60 text-[10.5px] overflow-x-auto whitespace-pre-wrap break-all">
{`curl -H "X-Aivory-Download-Key: ${createdToken.token}" \\
  ${process.env.NEXT_PUBLIC_BACKEND_URL || 'https://backend.aivory.id'}/api/v1/mcp-images/${imageName}/download \\
  -o ${imageName}.tar.gz
docker load -i ${imageName}.tar.gz`}
                        </pre>

                        <button
                          onClick={() => { setCreatedToken(null); setCreatingTokenFor(null) }}
                          className="mt-4 text-white/50 hover:text-white text-[12px] transition-colors"
                        >
                          Done
                        </button>
                      </div>
                    )}

                    {imageTokensLoading ? (
                      <div className="py-6 text-center text-white/40 text-[13px]">Loading…</div>
                    ) : tokensForImage.length > 0 ? (
                      <div className="space-y-2">
                        {tokensForImage.map((tk) => (
                          <div key={tk.id} className="px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-white/80 text-[13px] font-medium truncate">
                                  {tk.label || tk.key_prefix}
                                </div>
                                <div className="text-white/35 text-[11px] truncate">
                                  {tk.key_prefix}… · created {new Date(tk.created_at).toLocaleDateString()}
                                  {tk.last_pulled_at && ` · last used ${new Date(tk.last_pulled_at).toLocaleDateString()}`}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={revokingTokenId === tk.id}
                                onClick={() => handleRevokeToken(tk.id)}
                                className="shrink-0 text-red-300/60 hover:text-red-300/90 text-[11.5px] disabled:opacity-40"
                              >
                                {revokingTokenId === tk.id ? 'Revoking…' : 'Revoke'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      !isCreatingHere && !createdToken && (
                        <p className="text-white/40 text-[13px]">No download credentials yet.</p>
                      )
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* TAB: TEAM (invite members, pick which features each can use) */}
          {activeTab === 'team' && (
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-300">
              <h2 className="text-2xl font-semibold mb-2">Team</h2>
              <p className="text-white/50 text-sm mb-8 pb-4 border-b border-white/5">
                Invite people by email and choose which parts of the dashboard each of them can use.
              </p>
              <TeamsManager />
            </div>
          )}

          {/* TAB: PURCHASES (one-time feature unlocks) */}
          {activeTab === 'purchases' && (
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-300">
              <h2 className="text-2xl font-semibold mb-8 pb-4 border-b border-white/5">Activate Features</h2>
              <ActivateFeaturesSection />
            </div>
          )}

          {activeTab === 'byok' && <ByokSection />}

          {/* TAB: NOTIFICATIONS (Mac app push) */}
          {activeTab === 'notifications' && (
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-300">
              <h2 className="text-2xl font-semibold mb-8 pb-4 border-b border-white/5">Notifications</h2>
              <NotificationsSection />
            </div>
          )}

          {/* GENERIC EMPTY STATE FOR OTHER TABS */}
          {!['account', 'usage', 'memory', 'purchases', 'downloads', 'team', 'byok', 'notifications'].includes(activeTab) && (
            <div className="animate-in slide-in-from-bottom-2 fade-in duration-300">
               <h2 className="text-2xl font-semibold mb-8 pb-4 border-b border-white/5 capitalize">{activeTab}</h2>
               <p className="text-white/50 text-sm">Content for {activeTab} is not available yet.</p>
            </div>
          )}

        </div>
      </div>
    </div>
  )
}

function Toggle({ checked, onChange }: { checked: boolean, onChange: (v: boolean) => void }) {
  return <GlassSwitch checked={checked} onChange={onChange} />
}
