"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createSpeechMeter, rmsOf } from "@/lib/voiceActivity"

export type VoiceState = "idle" | "recording" | "transcribing"

/** Hard stop so a forgotten open mic can't run (or bill) forever. */
const MAX_RECORD_MS = 120_000
/** Level sampling while recording (see lib/voiceActivity). */
const METER_INTERVAL_MS = 50
/** Keep the mic open this long after a clip: reopening it costs over a second
 *  of silence, which swallows the start of the next sentence. */
export const MIC_WARM_MS = 30_000
/** Show "recording" anyway if the meter never reports a signal. */
export const MIC_READY_FALLBACK_MS = 2_000

/**
 * Mono voice capture with the browser's own cleanup on: noise suppression and
 * echo cancellation cut the fan/room hum that makes Whisper mishear words, and
 * automatic gain evens out a quiet or distant speaker.
 */
const MIC_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
}

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(t)) return t
  }
  return undefined
}

function extFor(mime: string): string {
  if (mime.includes("mp4")) return "m4a"
  if (mime.includes("ogg")) return "ogg"
  return "webm"
}

/**
 * Sample the mic level to judge whether a clip has speech in it. verdict() is
 * true/false only when the meter could actually listen; null means "can't
 * tell" and the clip is sent. The context is created after the mic permission
 * prompt, when the browser may leave it suspended — it then reads pure silence
 * for a perfectly good recording, so a suspended or barely-sampled meter must
 * never veto a clip.
 */
const MIN_SAMPLED_FRAMES = 10

function startMeter(
  stream: MediaStream,
  stopRef: { current: (() => void) | null },
  levelRef: { current: number },
  onSignal: () => void,
): { verdict: () => boolean | null } | null {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return null
    const ctx = new Ctx()
    void ctx.resume().catch(() => {})
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(analyser)
    const buf = new Float32Array(analyser.fftSize)
    const meter = createSpeechMeter()
    let frames = 0
    let ranThroughout = true
    const id = setInterval(() => {
      if (ctx.state !== "running") {
        ranThroughout = false
        return
      }
      analyser.getFloatTimeDomainData(buf)
      const rms = rmsOf(buf)
      // A mic that is still starting up delivers exact digital silence.
      if (rms > 0) onSignal()
      levelRef.current = rms
      meter.push(rms)
      frames += 1
    }, METER_INTERVAL_MS)
    stopRef.current = () => {
      clearInterval(id)
      levelRef.current = 0
      void ctx.close().catch(() => {})
    }
    return {
      verdict: () => (ranThroughout && frames >= MIN_SAMPLED_FRAMES ? meter.heardSpeech() : null),
    }
  } catch {
    return null
  }
}

/**
 * Speech-to-prompt: record from the mic, send the clip to /api/console/transcribe,
 * hand the transcript to `onText`. The caller decides where it goes (the composer
 * appends it to the draft so the user can edit before sending).
 */
export function useVoiceInput(onText: (text: string) => void, onError?: (message: string) => void) {
  const [state, setState] = useState<VoiceState>("idle")
  /** True once sound is actually arriving: only then should the user speak. */
  const [ready, setReady] = useState(false)
  const warmRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const readyRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelledRef = useRef(false)
  const startingRef = useRef(false)
  // Stop asked for before the recorder existed (hold-to-talk released early).
  const stopRequestedRef = useRef(false)
  const cancelRequestedRef = useRef(false)
  const levelRef = useRef(0)
  const meterRef = useRef<{ verdict: () => boolean | null } | null>(null)
  const meterStopRef = useRef<(() => void) | null>(null)
  // Latest callbacks without re-creating start/stop on every render.
  const cbRef = useRef({ onText, onError })
  useEffect(() => {
    cbRef.current = { onText, onError }
  })

  const supported =
    typeof window !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== "undefined"

  const closeMic = useCallback(() => {
    if (warmRef.current) clearTimeout(warmRef.current)
    warmRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  /** End the clip's timers and meter; the mic itself stays warm for a while. */
  const release = useCallback(() => {
    if (readyRef.current) clearTimeout(readyRef.current)
    readyRef.current = null
    setReady(false)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    meterStopRef.current?.()
    meterStopRef.current = null
    if (warmRef.current) clearTimeout(warmRef.current)
    warmRef.current = streamRef.current ? setTimeout(closeMic, MIC_WARM_MS) : null
  }, [closeMic])

  const stop = useCallback(() => {
    const rec = recorderRef.current
    if (rec && rec.state !== "inactive") rec.stop()
    else stopRequestedRef.current = true
  }, [])

  /** Stop and drop the clip without transcribing (an accidental tap). */
  const cancel = useCallback(() => {
    cancelRequestedRef.current = true
    cancelledRef.current = true
    stop()
  }, [stop])

  /** Latest mic RMS (0..1) for a live meter; 0 when not recording. */
  const getLevel = useCallback(() => levelRef.current, [])

  const start = useCallback(async () => {
    if (state !== "idle" || startingRef.current) return
    startingRef.current = true
    stopRequestedRef.current = false
    cancelRequestedRef.current = false
    if (!supported) {
      startingRef.current = false
      cbRef.current.onError?.("Voice input isn't supported in this browser.")
      return
    }
    try {
      if (warmRef.current) clearTimeout(warmRef.current)
      warmRef.current = null
      let stream = streamRef.current
      if (!stream?.getTracks().every((t) => t.readyState === "live")) {
        closeMic()
        stream = await navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS })
        streamRef.current = stream
      }
      const mimeType = pickMimeType()
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recorderRef.current = rec
      chunksRef.current = []
      cancelledRef.current = cancelRequestedRef.current
      const markReady = () => setReady(true)
      meterRef.current = startMeter(stream, meterStopRef, levelRef, markReady)
      readyRef.current = setTimeout(markReady, MIC_READY_FALLBACK_MS)

      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      rec.onstop = async () => {
        // Read the verdict before release() closes the audio context.
        const heardSpeech = meterRef.current?.verdict() ?? null
        meterRef.current = null
        release()
        const type = rec.mimeType || mimeType || "audio/webm"
        const blob = new Blob(chunksRef.current, { type })
        chunksRef.current = []
        if (cancelledRef.current || blob.size === 0) {
          setState("idle")
          return
        }
        if (blob.size < 100) {
          cbRef.current.onError?.("Didn't hear anything — check your microphone and try again.")
          setState("idle")
          return
        }
        // Nothing but silence or hum: don't pay to transcribe it (Whisper tends
        // to invent a phrase from silence). If the meter couldn't start, send.
        if (heardSpeech === false) {
          cbRef.current.onError?.("Didn't hear anything — check your microphone and try again.")
          setState("idle")
          return
        }
        setState("transcribing")
        try {
          const form = new FormData()
          form.append("file", blob, `voice.${extFor(type)}`)
          const res = await fetch("/dashboard/api/console/transcribe", { method: "POST", body: form })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(data?.error || "Transcription failed")
          const text = String(data?.text ?? "").trim()
          if (text) cbRef.current.onText(text)
          else cbRef.current.onError?.("Didn't catch anything — try again.")
        } catch (err) {
          cbRef.current.onError?.(err instanceof Error ? err.message : "Transcription failed")
        } finally {
          setState("idle")
        }
      }

      // Flush chunks every 250ms so Safari/WKWebView don't drop short clips.
      rec.start(250)
      startingRef.current = false
      setState("recording")
      timerRef.current = setTimeout(stop, MAX_RECORD_MS)
      if (stopRequestedRef.current) stop()
    } catch (err) {
      startingRef.current = false
      release()
      closeMic()
      setState("idle")
      const denied = err instanceof DOMException && err.name === "NotAllowedError"
      cbRef.current.onError?.(
        denied ? "Microphone access was blocked." : "Couldn't start the microphone.",
      )
    }
  }, [state, supported, release, closeMic, stop])

  // Navigating away mid-recording: drop the clip, free the mic.
  useEffect(
    () => () => {
      cancelledRef.current = true
      const rec = recorderRef.current
      if (rec && rec.state !== "inactive") rec.stop()
      release()
      closeMic()
    },
    [release, closeMic],
  )

  return { state, ready, supported, start, stop, cancel, getLevel }
}
