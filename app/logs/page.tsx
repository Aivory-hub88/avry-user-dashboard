"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { readCached, writeCached } from "@/lib/swrCache"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { formatDuration, formatWhen, type ActivityFeed, type ActivityItem } from "@/lib/activity"
import { loadActivity } from "@/lib/activityClient"
import styles from "./logs.module.css"
import IosLogs from "@/components/app/IosLogs"
import { useIosApp } from "@/components/app/IosDock"

type Filter = "all" | ActivityItem["kind"]

export default function LogsPage() {
  const ios = useIosApp()
  const t = useTranslations("executionLogs")
  const locale = useLocale()
  const [feed, setFeed] = useState<ActivityFeed | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>("all")

  // In the app the last copy is drawn before the first paint and replaced when the fetch lands.
  const hasFeed = useRef(false)
  useLayoutEffect(() => {
    if (!ios) return
    const cached = readCached<ActivityFeed>("ios-logs")
    if (!cached) return
    hasFeed.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seeding from the saved copy before paint
    setFeed(cached)
    setLoading(false)
  }, [ios])

  const load = useCallback(async () => {
    if (!hasFeed.current) setLoading(true)
    setFailed(false)
    try {
      const next = await loadActivity()
      hasFeed.current = true
      writeCached("ios-logs", next)
      setFeed(next)
    } catch {
      // A failed refresh keeps what is on screen; only an empty screen says it failed.
      if (!hasFeed.current) setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const items = (feed?.items ?? []).filter((i) => filter === "all" || i.kind === filter)

  if (ios) {
    return (
      <IosLogs
        title={t("title")}
        locale={locale}
        loading={loading}
        failed={failed}
        items={items}
        filter={filter}
        onFilter={setFilter}
        onRefresh={load}
        notice={feed && feed.unavailable > 0 ? t("incomplete", { count: feed.unavailable }) : null}
        t={{
          refresh: t("refresh"),
          loading: t("loading"),
          loadError: t("loadError"),
          noLogs: t("noLogs"),
          retention: t("retention"),
          unknownWorkflow: t("unknownWorkflow"),
          filters: { all: t("filter.all"), run: t("filter.run"), approval: t("filter.approval") },
          kind: { run: t("kind.run"), approval: t("kind.approval") },
          state: (status) => t(`state.${status}`),
        }}
      />
    )
  }

  return (
    <div className={`${styles.page} font-manrope`}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{t("title")}</h1>
          <p className={styles.description}>{t("description")}</p>
        </div>
        <button type="button" className={styles.button} onClick={load} disabled={loading}>
          {t("refresh")}
        </button>
      </header>

      <div className={styles.filters}>
        {(["all", "run", "approval"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            className={styles.filter}
            onClick={() => setFilter(key)}
          >
            {t(`filter.${key}`)}
          </button>
        ))}
      </div>

      {failed && <p className={styles.notice} role="alert">{t("loadError")}</p>}
      {!failed && feed && feed.unavailable > 0 && (
        <p className={styles.notice}>{t("incomplete", { count: feed.unavailable })}</p>
      )}

      {loading ? (
        <p className={styles.empty}>{t("loading")}</p>
      ) : failed ? null : items.length === 0 ? (
        <div className={styles.empty} data-tour="logs-empty">
          <p>{t("noLogs")}</p>
          <Link href="/workflows" className={styles.button}>{t("openWorkflows")}</Link>
        </div>
      ) : (
        <div className={styles.tableWrap} data-tour="logs-table">
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t("timestamp")}</th>
                <th>{t("activity")}</th>
                <th>{t("status")}</th>
                <th>{t("duration")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{formatWhen(item.at, locale)}</td>
                  <td>
                    <span className={styles.name}>{item.workflowTitle ?? t("unknownWorkflow")}</span>
                    <span className={styles.meta}>{t(`kind.${item.kind}`)} #{item.reference}</span>
                  </td>
                  <td>
                    <span className={styles.status} data-status={item.status}>{t(`state.${item.status}`)}</span>
                  </td>
                  <td>{formatDuration(item.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className={styles.meta}>{t("retention")}</p>
    </div>
  )
}
