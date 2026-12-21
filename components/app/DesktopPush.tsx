"use client"

/**
 * The Mac app's side of push: register again at launch if the user switched notifications on (APNs may
 * hand out a new token), and follow a clicked notification to its page. Renders nothing; does nothing
 * on the website or in the iOS app (IosDock does the same there).
 */
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { pushOpenPath, pushPlatform, pushSupported, refreshPushRegistration } from "@/lib/iosPush"

export default function DesktopPush() {
  const router = useRouter()
  useEffect(() => {
    if (!pushSupported() || pushPlatform() !== "macos") return
    void refreshPushRegistration()
    const onOpen = (e: Event) => {
      const path = pushOpenPath((e as CustomEvent).detail)
      if (path) router.push(path)
    }
    window.addEventListener("aivory-push-open", onOpen)
    return () => window.removeEventListener("aivory-push-open", onOpen)
  }, [router])
  return null
}
