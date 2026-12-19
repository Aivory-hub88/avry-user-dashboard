"use client"

/**
 * next/image that tries again when the file fails to load. A phone on a mobile network that asks for
 * a dozen images at once loses a few of them, and the browser never asks twice: the card stays
 * on the broken-image icon until the page is reloaded. Here a failed load is retried up to
 * `MAX_RETRIES` times with a growing pause, each time with a changed query so the request is not
 * answered from a failed cache entry.
 */
import Image, { type ImageProps } from "next/image"
import { useEffect, useRef, useState } from "react"

const MAX_RETRIES = 3

function withAttempt(src: string, attempt: number): string {
  if (attempt === 0) return src
  return `${src}${src.includes("?") ? "&" : "?"}r=${attempt}`
}

export default function RetryImage({ src, alt, onError, ...rest }: ImageProps & { src: string }) {
  const [attempt, setAttempt] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // A different image resets the count; a pending retry for the old one is dropped.
  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [src])
  const [lastSrc, setLastSrc] = useState(src)
  if (lastSrc !== src) {
    setLastSrc(src)
    setAttempt(0)
  }

  return (
    <Image
      {...rest}
      alt={alt}
      src={withAttempt(src, attempt)}
      onError={(e) => {
        onError?.(e)
        if (attempt >= MAX_RETRIES) return
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => setAttempt((a) => a + 1), 800 * (attempt + 1))
      }}
    />
  )
}
