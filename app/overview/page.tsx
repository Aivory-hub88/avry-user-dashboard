"use client"

import { useState, useEffect, useLayoutEffect, useRef } from "react"
import { readCached, writeCached } from "@/lib/swrCache"
import { useLocale, useTranslations } from "next-intl"
import { DashboardData } from "@/types/dashboard"
import { loadOverviewData } from "@/lib/overviewData"
import OverviewCard from "@/components/dashboard/OverviewCard"
import LifecycleCard from "@/components/dashboard/LifecycleCard"
import RecentActivity from "@/components/dashboard/RecentActivity"
import LoadingState from "@/components/dashboard/LoadingState"
import ErrorState from "@/components/dashboard/ErrorState"
import styles from "./overview.module.css"
import { useRouterContext } from '@/contexts/RouterContext'
import { ContinuedFromConsole } from '@/components/routing/ContinuedFromConsole'
import { useIsFreeAccount } from '@/hooks/usePlanAccess'
import IosOverview from "@/components/app/IosOverview"
import { useIosApp } from "@/components/app/IosDock"

export default function DashboardPage() {
  const ios = useIosApp()
  const isFree = useIsFreeAccount()
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const t = useTranslations("dashboard")
  const ti = useTranslations("dashboard.ios")
  const locale = useLocale()

  const { pendingContext, clearPendingContext } = useRouterContext()
  const [routingNotice, setRoutingNotice] = useState<string | null>(null)

  // Declared before the effect that calls it
  // In the app the last copy is drawn before the first paint and replaced when the fetch lands, so the
  // screen neither shows "Loading" nor changes shape (docs/IOS-UI-RULES.md rule 8).
  const hasData = useRef(false)
  useLayoutEffect(() => {
    if (!ios) return
    const cached = readCached<DashboardData>(`ios-overview-${locale}`)
    if (!cached) return
    hasData.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seeding from the saved copy before paint
    setData(cached)
    setLoading(false)
  }, [ios, locale])
  const fetchDashboardData = async () => {
    if (!hasData.current) setLoading(true)
    const next = await loadOverviewData(locale)
    if (next) {
      hasData.current = true
      writeCached(`ios-overview-${locale}`, next)
      setData(next)
    } else if (!hasData.current) {
      setData(null)
    }
    setLoading(false)
  }

  useEffect(() => {
    if (!pendingContext) return
    if (Date.now() - pendingContext.timestamp > 300000) { clearPendingContext(); return }
    if (pendingContext.targetRoute !== 'dashboard') return
    // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
    // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
    // not restructuring this component's data flow to satisfy the newer
    // React Compiler style rule; see other documented instances of this.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoutingNotice(pendingContext.aiReplySummary || pendingContext.triggerMessage)
    clearPendingContext()
  }, [pendingContext, clearPendingContext])

  useEffect(() => {
    // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
    // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
    // not restructuring this component's data flow to satisfy the newer
    // React Compiler style rule; see other documented instances of this.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchDashboardData()
  }, [])

  if (ios) {
    const dg = data?.diagnostic
    const diagnosticLine = !dg
      ? ""
      : dg.status === "completed"
      ? [ti("completed"), dg.score != null ? ti("scoreOf", { score: dg.score }) : null].filter(Boolean).join(" · ")
      : dg.status === "in_progress"
      ? ti("inProgress")
      : ti("notStarted")
    return (
      <IosOverview
        title={ti("title")}
        state={loading ? "loading" : data ? "ready" : "error"}
        data={data}
        onRetry={fetchDashboardData}
        s={{
          diagnostic: t("diagnosticsCard.title"),
          blueprint: t("blueprintCard.title"),
          workflows: t("workflowsCard.title"),
          recent: ti("recent"),
          noActivity: ti("noActivity"),
          openConsole: ti("openConsole"),
          loading: ti("loading"),
          loadError: ti("loadError"),
          retry: ti("retry"),
          diagnosticLine,
          blueprintLine: data ? (data.blueprint.status === "none" ? ti("noBlueprint") : [data.blueprint.name, data.blueprint.version].filter(Boolean).join(" ") || data.blueprint.status) : "",
          workflowsLine: data ? ti("workflowsLine", { active: data.workflows.active, total: data.workflows.total }) : "",
        }}
      />
    )
  }

  if (loading) {
    return <LoadingState />
  }

  if (!data) {
    return <ErrorState onRetry={fetchDashboardData} />
  }

  // Diagnostics card state — deep diagnostic only (free diagnostic moved to landing page)
  const deepDiagnosticCompleted = data.diagnostic.status === 'completed'
  const diagnosticsStatus = data.diagnostic.status
  // Free accounts land on /diagnostics, where the free analysis is (the Deep Diagnostic is paid).
  const diagnosticsHref = isFree
    ? '/diagnostics'
    : deepDiagnosticCompleted
    ? '/diagnostics/deep/final-result'
    : '/diagnostics/deep'
  const diagnosticsCta = deepDiagnosticCompleted
    ? 'View AI Report'
    : data.diagnostic.status === 'not_started'
    ? t('diagnosticsCard.startDiagnostic')
    : t('diagnosticsCard.continueDiagnostic')
  const diagnosticsDescription = deepDiagnosticCompleted
    ? 'Deep diagnostic complete — your business operations report is ready.'
    : t('diagnosticsCard.descriptionNotStarted')

  return (
    <div className={styles.dashboardContainer}>
      {routingNotice !== null && (
        <ContinuedFromConsole summary={routingNotice} onDismiss={() => setRoutingNotice(null)} />
      )}

      {/* Full-width page title spanning both columns */}
      <h1 className={styles.pageTitle}>{t('title')}</h1>

      {/* Left column: overview card (tall anchor) */}
      <div className={styles.mainContent} data-tour="ov-usage">
        <OverviewCard
          data={data}
          deepDiagnosticCompleted={deepDiagnosticCompleted}
        />
      </div>

      {/* Right column: 2x2 grid of lifecycle cards + recent activity */}
      <div className={styles.rightColumn}>
        <LifecycleCard
          title={t('diagnosticsCard.title')}
          description={diagnosticsDescription}
          status={diagnosticsStatus}
          cta={diagnosticsCta}
          href={diagnosticsHref}
        />
        <LifecycleCard
          title={t('blueprintCard.title')}
          description={t('blueprintCard.description')}
          status={data.blueprint.status}
          cta={data.blueprint.status === 'none' ? t('blueprintCard.generateBlueprint') : t('blueprintCard.viewBlueprint')}
          href="/blueprint"
        />
        <LifecycleCard
          title={t('workflowsCard.title')}
          description={t('workflowsCard.description')}
          status={data.workflows.active > 0 ? 'active' : 'none'}
          cta={t('workflowsCard.viewWorkflows')}
          href="/workflows"
        />
        <RecentActivity events={data.recentActivity} />
      </div>
    </div>
  )
}
