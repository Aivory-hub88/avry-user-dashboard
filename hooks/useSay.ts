"use client"

import { useLocale } from "next-intl"
import { sayEn, sayId, type Say } from "@/lib/say"

/** The copy for the chosen language, written side by side: `say("Try again", "Coba lagi")`. Stable per language. */
export function useSay(): Say {
  return useLocale() === "id" ? sayId : sayEn
}
