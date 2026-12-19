"use client"

/** Settings. Only the iOS app has this page; the website keeps its Settings modal. */
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import IosSettings from "@/components/app/IosSettings"
import { useIosApp } from "@/components/app/IosDock"

export default function SettingsPage() {
  const ios = useIosApp()
  const router = useRouter()
  useEffect(() => {
    // The server render cannot tell, so the website (not the app) is sent home once the client knows.
    if (!ios && !(window as unknown as { __AIVORY_APP__?: unknown }).__AIVORY_APP__) router.replace("/console")
  }, [ios, router])
  if (!ios) return null
  return <IosSettings />
}
