import { NextRequest, NextResponse } from 'next/server'
import { requirePaidPlan } from '@/lib/planGate'
import { extractText } from '@/lib/roomFileText'
import { attachmentMimeFor, precheckAttachment, toAttachment } from '@/lib/workflows/copilotAttachments'

// Text of a file attached in the Aether panel. Only the text comes back; the file is never stored.
export const runtime = 'nodejs'
export const maxDuration = 30

export async function POST(request: NextRequest) {
  // Same gate as the conversation the file is for.
  const gate = await requirePaidPlan(request, 'workflows')
  if (!gate.ok) return gate.response

  let file: FormDataEntryValue | null
  try {
    file = (await request.formData()).get('file')
  } catch {
    return NextResponse.json({ code: 'FAILED' }, { status: 400 })
  }
  if (!(file instanceof File)) return NextResponse.json({ code: 'FAILED' }, { status: 400 })

  const problem = precheckAttachment(file)
  if (problem) return NextResponse.json({ code: problem }, { status: problem === 'TOO_LARGE' ? 413 : 415 })

  try {
    const raw = await extractText(new Uint8Array(await file.arrayBuffer()), attachmentMimeFor(file.name)!)
    const attachment = toAttachment(file.name, raw)
    if (!attachment) return NextResponse.json({ code: 'NO_TEXT' }, { status: 422 })
    return NextResponse.json(attachment)
  } catch {
    return NextResponse.json({ code: 'UNREADABLE' }, { status: 422 })
  }
}
