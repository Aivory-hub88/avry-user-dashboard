/**
 * Copilot Conversation State Machine — Aivory
 * Full agentic loop: Clarify → Generate → Test → Fix → Apply
 *
 * Architecture:
 *   Browser → /api/workflows/copilot (gated Next.js route, this file runs
 *   there) → lib/workflows/bridgeCopilot.ts → VPS Bridge → ZeroClaw / n8n
 *
 * Every VPS Bridge call happens server-side, never from the browser.
 */

import { countSteps, reconcileEditedIds, type CanvasEditContext } from './canvasCopilot'
import { callCopilotOperation } from './bridgeCopilot'
import { attachmentsTurn, cleanAttachments, mergeAttachments, type CopilotAttachment } from './copilotAttachments'
import { analyzeRequest, matchTemplate, findMissingApps, sanitizeWorkflow } from './deterministicPlanner'

// ============================================================
// TYPES
// ============================================================

export type CopilotStage =
  | 'IDLE'
  | 'CLARIFYING'
  | 'GENERATING'
  | 'SCHEMA_INSPECTION'
  | 'AWAITING_CONFIRMATION'
  | 'EDITING'
  | 'BUILDING_DRAFT'
  | 'SANDBOX_TESTING'
  | 'FIXING'
  | 'AWAITING_APPLY_APPROVAL'
  | 'APPLYING'
  | 'COMPLETED'
  | 'ERROR'

export interface Message {
  role: 'user' | 'assistant'
  content: string
  timestamp: string
}

export interface GeneratedWorkflowStep {
  id: string
  type: 'trigger' | 'action' | 'condition' | 'channel' | 'switch' | 'loop'
  title: string
  description?: string
  config?: Record<string, unknown>
  testable: boolean
  /** Resolved by n8n MCP inspection, written back after each sandbox test */
  nodeType?: string
  /**
   * Integration/service name (lowercase, e.g. "slack", "gmail") and its
   * operation. The bridge's draft service uses `app` as the definitive
   * signal when resolving steps to concrete n8n nodes — without it, node
   * matching falls back to fuzzy title-text search.
   */
  app?: string
  action?: string
  /**
   * Nested branch containers — only present for 'condition' | 'switch' |
   * 'loop' steps. Chosen over a flat next[]/successor-pointer graph so every
   * consumer that doesn't care about branching (this file's own chat-history
   * rendering, etc.) keeps working unchanged: `branches` is simply undefined
   * on 100% of today's linear workflows. `workflowStepToBridgeStep()` below
   * DOES forward this field (Stage B6) — the VPS bridge's own
   * buildRealN8nWorkflow() needs it to build the same real branch/loop graph
   * the canvas-deploy path does. See plan file Track B §B5 for the rejected
   * schema alternatives.
   */
  branches?: { key: string; label?: string; steps: GeneratedWorkflowStep[] }[]
  /** Only present for 'loop' steps — the single branch in `branches` is the loop body. */
  loopConfig?: { batchSize?: number }
}

export interface NodeConfig {
  stepId: string
  title: string
  configDetails: string
  requiredFields: {
    field: string
    value: string
    description: string
  }[]
}

export interface TestResult {
  stepId: string
  status: 'success' | 'error' | 'pending' | 'skipped'
  message: string
  inputData?: Record<string, unknown>
  outputData?: Record<string, unknown>
  errorDetail?: string | null
  timestamp: string
}

export interface WorkflowSetupReport {
  workflowId: string
  workflowName: string
  readyToDeploy: boolean
  nodeRequirements: {
    nodeId: string
    nodeName: string
    nodeType: string
    credentialType?: string
    requiredFields: {
      key: string
      label: string
      type: 'text' | 'password' | 'select' | 'oauth'
      example?: string
      options?: string[]
    }[]
  }[]
  summary: string
}

export interface WorkflowDummyTest {
  passed: boolean
  sandboxWorkflowId?: string
  validationMode?: string
  cleanupStatus?: string
  cleanupError?: string | null
  nodeResults?: {
    nodeId: string
    nodeName: string
    status: string
  }[]
  logs?: string[]
  errors?: {
    type?: string
    message: string
    node?: string
  }[]
}

export interface WorkflowInspectionReport {
  source: string
  available: boolean
  warnings?: string[]
  steps?: {
    stepId: string
    title: string
    selectedNodeType?: string | null
    selectedNode?: {
      nodeType?: string | null
      workflowNodeType?: string | null
      displayName?: string | null
      category?: string | null
    } | null
    validation?: {
      valid?: boolean
      errors?: unknown[]
      warnings?: unknown[]
    } | null
    error?: string
  }[]
}

export interface GeneratedWorkflow {
  workflowName: string
  steps: GeneratedWorkflowStep[]
  estimate_hours: number
  automation_score: number
  summary: string
  nodeConfigs: NodeConfig[]
  workflowId?: string
  draftArtifactPath?: string
  inspectionReport?: WorkflowInspectionReport
  dummyTest?: WorkflowDummyTest
  setupReport?: WorkflowSetupReport
}

export interface CopilotConversationState {
  sessionId: string
  stage: CopilotStage
  userRequest: string
  conversationHistory: Message[]
  generatedWorkflow: GeneratedWorkflow | null
  testResults: TestResult[] | null
  testAttempts: number
  userApprovals: {
    confirmedWorkflow: boolean
    approvedTest: boolean
    appliedToCanvas: boolean
  }
  lastMessage: string
  createdAt: string
  updatedAt: string
  /**
   * Number of clarify rounds already spent in this conversation. Optional for
   * backward compatibility with states persisted before this field existed.
   * The machine hard-caps clarification so a chatty LLM can never trap the
   * user in an endless question loop.
   */
  clarifyRounds?: number
  /**
   * Deferred automation: a sandbox re-test is due. The API route drives
   * continuePending() within its time budget; if the budget runs out the
   * flag persists and the next user message resumes testing.
   */
  pendingAutoAction?: 'run_tests' | null
  /** Tenant/org attribution propagated to the bridge for audit trails. */
  organizationId?: string
  /**
   * Set while the copilot is editing a workflow that is already on the
   * canvas (instead of generating a new one). The client uses it to replace
   * that canvas on apply rather than forking a new draft.
   */
  canvasTarget?: { workflowId: string; title: string } | null
  /** Text of the files the user attached, so every later turn can use them. */
  attachments?: CopilotAttachment[]
}

// ============================================================
// BRIDGE RESPONSE SHAPES
// ============================================================

interface BridgeClarifyResponse {
  message: string
}

interface BridgeGenerateResponse {
  workflow: {
    workflowName: string
    steps: GeneratedWorkflowStep[]
    estimate_hours: number
    automation_score: number
    summary: string
  }
  message?: string
}

interface BridgeRepairResponse {
  workflow: {
    workflowName: string
    steps: GeneratedWorkflowStep[]
    estimate_hours?: number
    automation_score?: number
    summary?: string
  }
  message?: string
}

interface BridgeEditResponse {
  workflow: {
    workflowName: string
    steps: GeneratedWorkflowStep[]
    estimate_hours?: number
    automation_score?: number
    summary?: string
  }
  message?: string
}

interface BridgeDraftTestResponse {
  workflowId: string
  draftArtifactPath?: string
  inspectionReport?: WorkflowInspectionReport
  dummyTest: WorkflowDummyTest
  setupReport?: WorkflowSetupReport
}

// ============================================================
// HELPERS
// ============================================================

function buildNodeConfigsFromSetupReport(report?: WorkflowSetupReport): NodeConfig[] {
  if (!report?.nodeRequirements?.length) return []
  return report.nodeRequirements.map((node) => ({
    stepId: node.nodeId,
    title: node.nodeName,
    configDetails: `${node.nodeName} requires configuration before the workflow is activated.`,
    requiredFields: node.requiredFields.map((field) => ({
      field: field.label,
      value: field.example || (field.type === 'oauth' ? 'Connect account' : ''),
      description:
        field.type === 'oauth'
          ? `Connect account for ${node.nodeName}.`
          : `Fill in the ${field.label} field for ${node.nodeName}.`,
    })),
  }))
}

function matchNodeError(
  errors: WorkflowDummyTest['errors'] | undefined,
  node: { nodeId: string; nodeName: string; status: string }
): string {
  const norm = (Array.isArray(errors) ? errors : []).map((e) =>
    typeof e === 'string' ? { message: e } : e
  )
  const byName = norm.find(
    (e) => e.node && node.nodeName && String(e.node).toLowerCase().includes(node.nodeName.toLowerCase())
  )
  const byId = norm.find(
    (e) => e.node && node.nodeId && String(e.node).toLowerCase().includes(node.nodeId.toLowerCase())
  )
  return byName?.message || byId?.message || norm[0]?.message || node.status
}

/**
 * Write MCP-resolved nodeTypes from inspectionReport back into workflow steps.
 * Dipanggil setelah setiap sandbox test agar retry berikutnya mengirim
 * node type konkret ke n8n-as-code, bukan teks judul bahasa Indonesia.
 */
function applyInspectedNodeTypes(
  steps: GeneratedWorkflowStep[],
  inspectionReport?: WorkflowInspectionReport,
): GeneratedWorkflowStep[] {
  if (!inspectionReport?.steps?.length) return steps

  const resolvedTypes = new Map<string, string>()
  for (const inspected of inspectionReport.steps) {
    const resolved =
      inspected.selectedNodeType ||
      inspected.selectedNode?.workflowNodeType ||
      inspected.selectedNode?.nodeType ||
      null
    if (resolved) resolvedTypes.set(inspected.stepId, resolved)
  }

  return steps.map((step) => {
    const resolved = resolvedTypes.get(step.id)
    return resolved && !step.nodeType ? { ...step, nodeType: resolved } : step
  })
}

export interface BridgeStep {
  id: string
  type: string
  title: string
  description: string
  config: Record<string, unknown>
  app?: string
  action?: string
  nodeType?: string
  /** Only present for 'condition'|'switch'|'loop' steps — see GeneratedWorkflowStep. */
  branches?: { key: string; label?: string; steps: BridgeStep[] }[]
  loopConfig?: { batchSize?: number }
}

/**
 * Render a step list for the chat summary, recursing into `branches` with
 * indentation so condition/switch/loop steps don't silently disappear from
 * what the user sees — the applied canvas already reflects them (Stage 12),
 * this just keeps the chat text honest about the same structure.
 *
 * Every line starts with a real CommonMark list marker ("N." or "-") on
 * purpose — a bare "↳ label:" line doesn't start a recognised block, so
 * ReactMarkdown's lazy-continuation rule merges it into the previous list
 * item instead of rendering it as its own line (confirmed by rendering this
 * in the actual chat panel before landing on this shape).
 */
function formatStepList(steps: GeneratedWorkflowStep[], depth = 0): string[] {
  const indent = '   '.repeat(depth)
  const lines: string[] = []
  steps.forEach((s, i) => {
    const desc = s.description?.trim()
    lines.push(`${indent}${i + 1}. **${s.title}** (${s.type})${desc ? ` — ${desc}` : ''}`)
    if (s.branches?.length) {
      s.branches.forEach((b) => {
        lines.push(`${indent}   - ↳ *${b.label || b.key}*:`)
        lines.push(...formatStepList(b.steps, depth + 2))
      })
    }
  })
  return lines
}

function workflowStepToBridgeStep(step: GeneratedWorkflowStep): BridgeStep {
  return {
    id: step.id,
    type: step.type,
    title: step.title,
    description: step.description || '',
    config: step.config || {},
    // app/action are the draft service's primary node-resolution signal —
    // dropping them (as this mapper used to) forces fuzzy title matching.
    ...(step.app ? { app: step.app } : {}),
    ...(step.action ? { action: step.action } : {}),
    ...(step.nodeType ? { nodeType: step.nodeType } : {}),
    // Forwarded so n8n-as-code-service's buildRealN8nWorkflow() (Stage B6)
    // can build the same real branch/loop graph the canvas-deploy path
    // (Stage B5) does — without this, "Test in sandbox" silently flattens
    // every condition/switch/loop step back into a linear chain.
    ...(step.branches?.length
      ? { branches: step.branches.map((b) => ({ key: b.key, label: b.label, steps: b.steps.map(workflowStepToBridgeStep) })) }
      : {}),
    ...(step.loopConfig ? { loopConfig: step.loopConfig } : {}),
  }
}

// ============================================================
// VPS BRIDGE CLIENT
// In-process calls into lib/workflows/bridgeCopilot.ts. The state machine
// only ever runs inside a Next.js API route (server-side), so there is no
// reason to loop back through the app's own PUBLIC URL to reach the bridge —
// the old self-fetch went container → Cloudflare → Traefik → same container,
// adding seconds of latency and an external dependency per message.
// ============================================================

class BridgeClient {
  constructor(private readonly callerHeaders: Record<string, string> = {}) {}

  private async call<T>(op: 'clarify' | 'generate' | 'repair' | 'edit' | 'draft-test', body: Record<string, unknown>): Promise<T> {
    const t0 = Date.now()
    try {
      const result = await callCopilotOperation(op, body, this.callerHeaders)
      console.log('[BridgeClient]', op, { elapsedMs: Date.now() - t0 })
      return result as T
    } catch (error: unknown) {
      console.error('[BridgeClient] error', op, {
        elapsedMs: Date.now() - t0,
        cause: error instanceof Error ? error.message : String(error),
      })
      throw error instanceof Error ? error : new Error(String(error))
    }
  }

  async clarify(params: {
    session_id: string
    organization_id: string
    user_request: string
    conversation_history: Message[]
  }): Promise<BridgeClarifyResponse> {
    return this.call('clarify', params as unknown as Record<string, unknown>)
  }

  async generate(params: {
    session_id: string
    organization_id: string
    user_request: string
    conversation_history: Message[]
  }): Promise<BridgeGenerateResponse> {
    return this.call('generate', params as unknown as Record<string, unknown>)
  }

  async repair(params: {
    session_id: string
    organization_id: string
    user_request: string
    current_workflow: GeneratedWorkflow
    failed_steps: { stepId: string; error: string; inputData?: Record<string, unknown> }[]
  }): Promise<BridgeRepairResponse> {
    return this.call('repair', params as unknown as Record<string, unknown>)
  }

  async edit(params: {
    session_id: string
    organization_id: string
    user_request: string
    current_workflow: GeneratedWorkflow
    edit_request: string
    files_turn?: { role: 'user'; content: string } | null
  }): Promise<BridgeEditResponse> {
    return this.call('edit', params as unknown as Record<string, unknown>)
  }

  async draftTest(params: {
    organization_id: string
    workflowId?: string
    description: string
    /** What the user actually asked for (recent chat turns) — lets the bridge configure each node for THIS goal. */
    user_context?: string
    steps: BridgeStep[]
  }): Promise<BridgeDraftTestResponse> {
    const result = await this.call<BridgeDraftTestResponse>(
      'draft-test',
      params as unknown as Record<string, unknown>,
    )
    if (!result.dummyTest) {
      throw new Error('VPS Bridge did not return sandbox test results.')
    }
    return result
  }
}


// ============================================================
// STATE MACHINE
// ============================================================

export class CopilotStateMachine {
  private state: CopilotConversationState
  private bridge: BridgeClient

  constructor(
    sessionId: string,
    initialState?: CopilotConversationState,
    organizationId?: string,
    callerHeaders: Record<string, string> = {},
    /** Dashboard language: picks which version of the fixed replies is sent. */
    private readonly locale: 'en' | 'id' = 'en',
  ) {
    this.bridge = new BridgeClient(callerHeaders)

    if (initialState) {
      this.state = {
        ...initialState,
        organizationId: organizationId ?? initialState.organizationId,
        attachments: cleanAttachments(initialState.attachments),
      }
    } else {
      this.state = {
        sessionId,
        stage: 'IDLE',
        userRequest: '',
        conversationHistory: [],
        generatedWorkflow: null,
        testResults: null,
        testAttempts: 0,
        userApprovals: {
          confirmedWorkflow: false,
          approvedTest: false,
          appliedToCanvas: false,
        },
        lastMessage: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        organizationId,
      }
    }
  }

  /**
   * Enterprise hardening: a client-held state older than 24h must not resume
   * blindly - adapter drafts may have been GC'd and workflowIds expired.
   * Reset to a fresh IDLE conversation under the same sessionId.
   */
  private discardIfStale(): void {
    const STALE_MS = 24 * 60 * 60 * 1000
    const ageMs = Date.now() - new Date(this.state.updatedAt).getTime()
    if (!this.state.updatedAt || ageMs <= STALE_MS) return
    console.warn('[CopilotStateMachine] stale state discarded', {
      session_id: this.state.sessionId,
      ageHours: Math.round(ageMs / 3600000),
      previousStage: this.state.stage,
    })
    this.state.generatedWorkflow = null
    this.state.testResults = null
    this.state.testAttempts = 0
    this.state.clarifyRounds = 0
    this.state.pendingAutoAction = null
    this.state.attachments = []
    this.state.userApprovals = {
      confirmedWorkflow: false,
      approvedTest: false,
      appliedToCanvas: false,
    }
    this.state.stage = 'IDLE'
    this.updateTimestamp()
  }

  // ---- MAIN ENTRY POINT ----

  async processMessage(
    userMessage: string,
    canvas?: CanvasEditContext | null,
    files: CopilotAttachment[] = [],
  ): Promise<CopilotConversationState> {
    this.discardIfStale()
    // Files stay available to the whole conversation; an explicitly new workflow starts without the old ones.
    const kept = isNewWorkflowRequest(userMessage) ? [] : (this.state.attachments ?? [])
    this.state.attachments = mergeAttachments(kept, files)
    const idleMs = Date.now() - new Date(this.state.updatedAt).getTime()
    this.addMessage('user', userMessage)

    if (canvas && this.shouldEditCanvas(userMessage, canvas, idleMs)) {
      return this.enterCanvasEdit(userMessage, canvas)
    }

    switch (this.state.stage) {
      case 'IDLE':
        return this.handleIdle(userMessage)

      case 'CLARIFYING':
        return this.handleClarifying(userMessage)

      case 'AWAITING_CONFIRMATION':
        return this.handleConfirmation(userMessage)

      case 'EDITING':
        return this.handleEditing(userMessage)

      case 'AWAITING_APPLY_APPROVAL':
        return this.handleApplyApproval(userMessage)

      case 'ERROR':
        // Reset penuh dari error — mulai dari IDLE
        this.state.generatedWorkflow = null
        this.state.testResults = null
        this.state.testAttempts = 0
        this.state.userApprovals = {
          confirmedWorkflow: false,
          approvedTest: false,
          appliedToCanvas: false,
        }
        return this.handleIdle(userMessage)

      case 'COMPLETED':
        this.state.generatedWorkflow = null
        this.state.testResults = null
        this.state.testAttempts = 0
        this.state.userApprovals = {
          confirmedWorkflow: false,
          approvedTest: false,
          appliedToCanvas: false,
        }
        return this.handleIdle(userMessage)

      default:
        return this.state
    }
  }

  /**
   * Drive one deferred test attempt (see pendingAutoAction). Called by the
   * API route inside its time budget; safe to call when nothing is pending.
   */
  async continuePending(): Promise<CopilotConversationState> {
    if (this.state.pendingAutoAction !== 'run_tests') return { ...this.state }
    this.state.pendingAutoAction = null
    this.updateTimestamp()
    return this.runTests((this.state.testAttempts ?? 0) + 1)
  }

  // ---- CANVAS EDIT MODE ----

  /**
   * A workflow is open on the canvas. Edit it (rather than generating a new
   * one) when the conversation is at rest — IDLE, COMPLETED, ERROR — or when
   * the user switched to a different workflow mid-conversation. An explicit
   * "new workflow" request and small talk keep the normal path.
   */
  private shouldEditCanvas(userMessage: string, canvas: CanvasEditContext, idleMs = 0): boolean {
    if (!canvas.workflowId || !Array.isArray(canvas.workflow?.steps)) return false
    if (countSteps(canvas.workflow.steps) < 1) return false
    if (isNewWorkflowRequest(userMessage)) return false
    if (matchSmallTalk(userMessage)) return false
    const atRest = this.state.stage === 'IDLE' || this.state.stage === 'COMPLETED' || this.state.stage === 'ERROR'
    const switched = !!this.state.canvasTarget && this.state.canvasTarget.workflowId !== canvas.workflowId
    const busy = this.state.stage === 'SANDBOX_TESTING' || this.state.stage === 'FIXING' || this.state.stage === 'GENERATING'
    // A not-yet-applied proposal that isn't about this canvas (e.g. left over
    // from an earlier chat) only keeps the conversation while it is fresh,
    // and never when the user explicitly points at the open workflow.
    const unrelatedProposal = !this.state.canvasTarget && !!this.state.generatedWorkflow && !busy
    const mentionsCanvas =
      /\b(this|current|open)\s+(workflow|canvas|flow)\b|\b(workflow|canvas|alur)\s+(ini|yang (dibuka|terbuka|sekarang))\b|\bdi canvas\b/i.test(userMessage) ||
      (!!canvas.title && canvas.title.length > 3 && userMessage.toLowerCase().includes(canvas.title.toLowerCase()))
    const STALE_PROPOSAL_MS = 30 * 60 * 1000
    return atRest || (switched && !busy) || (unrelatedProposal && (mentionsCanvas || idleMs > STALE_PROPOSAL_MS))
  }

  private async enterCanvasEdit(
    userMessage: string,
    canvas: CanvasEditContext,
  ): Promise<CopilotConversationState> {
    const title = (canvas.title || canvas.workflow.workflowName || 'Current workflow').trim()
    console.log('[CopilotStateMachine] canvas edit mode', {
      session_id: this.state.sessionId,
      workflowId: canvas.workflowId,
      steps: countSteps(canvas.workflow.steps),
    })
    this.state.generatedWorkflow = {
      ...JSON.parse(JSON.stringify(canvas.workflow)),
      workflowName: title,
    }
    this.state.canvasTarget = { workflowId: canvas.workflowId, title }
    this.state.userRequest = `Edit the existing workflow "${title}"`
    this.state.testResults = null
    this.state.testAttempts = 0
    this.state.clarifyRounds = 0
    this.state.pendingAutoAction = null
    this.state.userApprovals = { confirmedWorkflow: false, approvedTest: false, appliedToCanvas: false }

    if (detectUserIntent(userMessage) === 'question') {
      // Answer about the open workflow, then rest in IDLE so the next
      // message re-reads the (possibly hand-edited) canvas.
      this.state.stage = 'IDLE'
      return this.handleQuestion(userMessage)
    }

    this.state.stage = 'EDITING'
    return this.handleEditing(userMessage)
  }

  // ---- STAGE HANDLERS ----

  private async handleIdle(userMessage: string): Promise<CopilotConversationState> {
    // Small-talk fast-path — greetings/thanks/bye/capability questions get an
    // instant deterministic reply with ZERO bridge/LLM round trips. Measured
    // bridge clarify latency is 10-60s per turn (reasoning model + observed
    // timeout-retry chains); a greeting must never pay that. Stage stays IDLE
    // and userRequest is untouched, so a real request sent next is processed
    // exactly as if this message never happened.
    const smallTalk = matchSmallTalk(userMessage)
    if (smallTalk) {
      console.log('[CopilotStateMachine] small-talk fast-path', {
        session_id: this.state.sessionId,
      })
      return this.setAssistantMessage(smallTalk)
    }

    this.state.userRequest = userMessage
    this.state.clarifyRounds = 0
    this.updateTimestamp()

    // ── Deterministic fast-paths — decide locally before spending any LLM
    // round trip. Both paths still land in AWAITING_CONFIRMATION, so the
    // user always reviews the result before anything is tested or applied.
    const analysis = analyzeRequest(userMessage)

    // 1) Template fast-path: a recognised pattern with both pipeline
    //    endpoints explicitly named builds instantly — zero LLM calls.
    //    Never with a file attached: a ready-made template would ignore it.
    const template = this.state.attachments?.length ? null : matchTemplate(userMessage, analysis)
    if (template) {
      console.log('[CopilotStateMachine] template fast-path', {
        session_id: this.state.sessionId,
        templateId: template.templateId,
      })
      this.state.generatedWorkflow = {
        workflowName: template.workflowName,
        steps: template.steps,
        estimate_hours: template.estimate_hours,
        automation_score: template.automation_score,
        summary: template.summary,
        nodeConfigs: [],
      }
      this.state.stage = 'AWAITING_CONFIRMATION'
      return this.setAssistantMessage(
        this.buildWorkflowSummaryMessage(template.steps, template.workflowName),
      )
    }

    // 2) Specific-request fast-path: trigger + source + target already named
    //    → generation has everything it needs; a clarify round would only
    //    ask for information the user already gave.
    if (analysis.isSpecific) {
      console.log('[CopilotStateMachine] skip-clarify fast-path', {
        session_id: this.state.sessionId,
        source: analysis.sourceApp?.id ?? null,
        target: analysis.targetApp?.id ?? null,
      })
      return this.generateWorkflow()
    }

    // ── Ambiguous request — one clarify round via LLM ──────────────────────
    this.state.stage = 'CLARIFYING'
    console.log('[CopilotStateMachine] entering CLARIFYING', {
      session_id:          this.state.sessionId,
      user_request_length: userMessage.length,
    })

    try {
      const result = await this.bridge.clarify({
        session_id: this.state.sessionId,
        organization_id: this.state.organizationId || 'copilot',
        user_request: userMessage,
        conversation_history: this.historyForModel(),
      })

      this.state.clarifyRounds = 1
      // If the model skipped straight to emitting workflow JSON, don't show
      // it — generate properly instead.
      const clarifyMsg = chatSafeMessage(result.message)
      if (!clarifyMsg) return this.generateWorkflow()
      return this.setAssistantMessage(clarifyMsg)
    } catch (error: unknown) {
      console.error('[CopilotStateMachine] CLARIFYING error', {
        session_id: this.state.sessionId,
        cause:      error instanceof Error ? error.message : String(error),
      })
      return this.handleError(
        this.say(
        `Failed to process your request: ${error instanceof Error ? error.message : 'Unknown error'}`,
        `Permintaan Anda gagal diproses: ${error instanceof Error ? error.message : 'Unknown error'}`,
      )
      )
    }
  }

  private async handleClarifying(userMessage: string): Promise<CopilotConversationState> {
    const intent = detectUserIntent(userMessage)

    if (intent === 'cancel') {
      this.state.stage = 'IDLE'
      return this.setAssistantMessage(this.say(
        'Okay, cancelled. Is there anything else I can help you with?',
        'Oke, dibatalkan. Ada lagi yang bisa saya bantu?',
      ))
    }

    // Small-talk during clarification — never spend an LLM round (and never
    // burn one of the 2 clarify rounds) on it.
    const smallTalk = matchSmallTalk(userMessage)
    if (smallTalk && intent === 'unknown') {
      console.log('[CopilotStateMachine] small-talk during CLARIFYING', {
        session_id: this.state.sessionId,
      })
      const isIndonesian = /selamat|siang|pagi|sore|malam|terima|kasih|makasih|sampai|jumpa|kamu|anda|bisa|apa/i.test(userMessage)
      const nudge = isIndonesian
        ? 'Kembali ke pertanyaan saya sebelumnya ya — jawaban Anda menentukan susunan workflow-nya.'
        : "Back to my earlier question — your answer determines how the workflow gets built."
      return this.setAssistantMessage(`${smallTalk} ${nudge}`)
    }

    const rounds = this.state.clarifyRounds ?? 1

    // ── Deterministic exits before any LLM call ─────────────────────────────
    // 1) Hard cap: after 2 clarify rounds we generate with whatever we have.
    //    A chatty LLM must never be able to trap the user in a question loop.
    // 2) Combined-context specificity: if the original request PLUS this
    //    answer now name the full pipeline, generation has what it needs.
    const combinedContext = `${this.state.userRequest}\n${userMessage}`
    if (rounds >= 2 || analyzeRequest(combinedContext).isSpecific) {
      console.log('[CopilotStateMachine] clarify exit', {
        session_id: this.state.sessionId,
        reason: rounds >= 2 ? 'round-cap' : 'now-specific',
        rounds,
      })
      return this.generateWorkflow()
    }

    // ── One more clarify round via LLM ──────────────────────────────────────
    try {
      const result = await this.bridge.clarify({
        session_id: this.state.sessionId,
        organization_id: this.state.organizationId || 'copilot',
        user_request: this.state.userRequest,
        conversation_history: this.historyForModel(),
      })

      const msg = chatSafeMessage(result.message) ?? ''
      // A response is "still clarifying" only if it actually asks something —
      // a question mark in the last two lines. The old keyword heuristic
      // ("what", "when", "please", "apa"...) matched nearly every sentence
      // and kept conversations stuck in CLARIFYING.
      const lastLines = msg.split('\n').filter(Boolean).slice(-2).join('\n')
      const isStillClarifying = lastLines.includes('?')

      if (isStillClarifying) {
        this.state.clarifyRounds = rounds + 1
        return this.setAssistantMessage(msg)
      }

      return this.generateWorkflow()
    } catch {
      // Fallback: just generate if clarify fails
      return this.generateWorkflow()
    }
  }

  async generateWorkflow(): Promise<CopilotConversationState> {
    this.state.stage = 'GENERATING'
    this.updateTimestamp()

    try {
      const result = await this.bridge.generate({
        session_id: this.state.sessionId,
        organization_id: this.state.organizationId || 'copilot',
        user_request: this.state.userRequest,
        conversation_history: this.historyForModel(),
      })

      // Normalize: Zeroclaw may return { model, response } instead of { workflow }.
      // The API route normalizes this, but we guard here too for safety.
      let workflow = result?.workflow
      if (!workflow && result && (result as unknown as Record<string, unknown>).response) {
        const responseText = (result as unknown as Record<string, unknown>).response as string
        // Try to parse JSON from the response text first
        try {
          const parsed = JSON.parse(responseText)
          if (parsed && typeof parsed === 'object' && parsed.workflowName) {
            workflow = parsed
          }
        } catch {
          // Not JSON — create a minimal workflow from the response text
        }
        if (!workflow) {
          workflow = {
            workflowName: 'Generated Workflow',
            steps: [],
            estimate_hours: 2,
            automation_score: 0.8,
            summary: responseText,
          }
        }
      }

      // Guard: workflow must have a valid workflowName AND at least one step.
      // If we only got a placeholder (no steps), keep the user in a recoverable
      // state instead of transitioning to AWAITING_CONFIRMATION with an empty
      // workflow that would crash subsequent repair/edit calls.
      const hasValidWorkflow =
        workflow &&
        typeof workflow.workflowName === 'string' &&
        workflow.workflowName.trim().length > 0 &&
        Array.isArray(workflow.steps) &&
        workflow.steps.length > 0

      if (!hasValidWorkflow) {
        const fallbackMessage =
          chatSafeMessage(result?.message) ??
          ((workflow && typeof workflow.summary === 'string' && workflow.summary.trim())
            ? workflow.summary
            : this.say(
        'Sorry, I cannot build a workflow from this request yet. Please be more specific, for example about the trigger, the apps to use and the expected outcome.',
        'Maaf, permintaan ini belum cukup untuk dijadikan alur kerja. Tolong jelaskan lebih spesifik, misalnya pemicunya, aplikasi yang dipakai, dan hasil yang diharapkan.',
      ))

        this.state.stage = 'IDLE'
        this.state.generatedWorkflow = null
        return this.setAssistantMessage(fallbackMessage)
      }

      // Deterministic sanitation — normalize structural defects locally
      // (missing ids, wrong first-step type, unknown types) so they never
      // reach the sandbox, where each would cost a full repair round.
      const sanitized = sanitizeWorkflow(workflow.steps, this.state.userRequest)
      if (sanitized.fixes.length > 0) {
        console.log('[CopilotStateMachine] sanitized LLM output', {
          session_id: this.state.sessionId,
          fixes: sanitized.fixes,
        })
      }

      // Coverage: if the user named apps that no step mentions, the generator
      // dropped part of the request. Ask once for the missing parts and keep the
      // correction only when it really covers more.
      const completed = await this.completeMissingApps(workflow.workflowName, sanitized.steps)

      this.state.generatedWorkflow = {
        workflowName: workflow.workflowName,
        steps: completed,
        estimate_hours: workflow.estimate_hours ?? 2,
        automation_score: workflow.automation_score ?? 0.8,
        summary: workflow.summary ?? '',
        nodeConfigs: [],
      }

      this.state.stage = 'AWAITING_CONFIRMATION'

      // Always show the structured step-list summary. result.message is the
      // model's raw output on this path (often the workflow JSON itself) and
      // must never be surfaced verbatim in chat.
      const displayMessage = this.buildWorkflowSummaryMessage(
        this.state.generatedWorkflow.steps,
        this.state.generatedWorkflow.workflowName,
      )

      return this.setAssistantMessage(displayMessage)
    } catch (error: unknown) {
      console.error('[Copilot] generateWorkflow error:', error)
      return this.handleError(
        this.say(
        `Failed to create workflow: ${error instanceof Error ? error.message : 'Unknown error'}`,
        `Alur kerja gagal dibuat: ${error instanceof Error ? error.message : 'Unknown error'}`,
      )
      )
    }
  }

  /**
   * One corrective edit when the generated steps omit apps the user named.
   * Never throws and never makes the result worse: on any failure, or if the
   * edit does not reduce the missing apps, the original steps are returned.
   */
  private async completeMissingApps(
    workflowName: string,
    steps: GeneratedWorkflowStep[],
  ): Promise<GeneratedWorkflowStep[]> {
    const missing = findMissingApps(this.state.userRequest, steps)
    if (missing.length === 0) return steps
    const names = missing.map((a) => a.label).join(', ')
    try {
      console.log('[CopilotStateMachine] coverage gap, requesting correction', {
        session_id: this.state.sessionId,
        missing: missing.map((a) => a.id),
      })
      const result = await this.bridge.edit({
        session_id: this.state.sessionId,
        organization_id: this.state.organizationId || 'copilot',
        user_request: this.state.userRequest,
        current_workflow: { workflowName, steps } as unknown as GeneratedWorkflow,
        edit_request:
          `The workflow is missing what the user asked for involving: ${names}. ` +
          `Add the missing step(s) in the right place (use a condition with branches if the request is conditional), ` +
          `keep every existing step and the original request: "${this.state.userRequest}"`,
      })
      const edited = result?.workflow
      if (!edited || !Array.isArray(edited.steps) || edited.steps.length === 0) return steps
      const fixed = sanitizeWorkflow(edited.steps).steps
      return findMissingApps(this.state.userRequest, fixed).length < missing.length ? fixed : steps
    } catch (error) {
      console.warn('[CopilotStateMachine] coverage correction failed, keeping original', error)
      return steps
    }
  }

  private async handleConfirmation(userMessage: string): Promise<CopilotConversationState> {
    const intent = detectUserIntent(userMessage)

    switch (intent) {
      case 'confirm': {
        this.state.userApprovals.confirmedWorkflow = true
        // Tampilkan pesan status sebelum testing dimulai
        const statusMsg =
          this.say(
        '🧪 Ready! I will test the workflow in the sandbox now...\n\n_(This might take a few seconds)_',
        '🧪 Siap! Saya uji alur kerjanya di sandbox sekarang...\n\n_(Ini bisa memakan waktu beberapa detik)_',
      )
        this.state.lastMessage = statusMsg
        this.addMessage('assistant', statusMsg)
        this.updateTimestamp()
        return this.runTests(1)
      }

      case 'edit':
        this.state.stage = 'EDITING'
        return this.handleEditing(userMessage)

      case 'reject':
        this.state.stage = 'CLARIFYING'
        return this.setAssistantMessage(
          this.say(
        'Okay, what is incorrect or needs to change in this workflow?',
        'Oke, bagian mana dari alur kerja ini yang salah atau perlu diubah?',
      ),
        )

      case 'cancel':
        this.state.stage = 'IDLE'
        return this.setAssistantMessage(this.say(
        'Workflow cancelled. Is there anything else I can help you with?',
        'Alur kerja dibatalkan. Ada lagi yang bisa saya bantu?',
      ))

      case 'question':
        // A plain question ("do you know where the data source is?") is not
        // an instruction to change the workflow — answer it in prose and
        // stay in AWAITING_CONFIRMATION so the pending workflow/summary is
        // untouched. Previously this fell through to the `default` case
        // below, which forced the model into JSON-workflow-output mode
        // (via handleEditing → WORKFLOW_JSON_HINT) — slow, and it just
        // re-emitted the same workflow instead of answering.
        return this.handleQuestion(userMessage)

      default:
        this.state.stage = 'EDITING'
        return this.handleEditing(userMessage)
    }
  }

  private async handleQuestion(userMessage: string): Promise<CopilotConversationState> {
    const wf = this.state.generatedWorkflow
    const withContext = wf?.steps?.length
      ? `${userMessage}\n\n[Context — the workflow "${wf.workflowName}" currently has these steps:\n${formatStepList(wf.steps).join('\n')}]`
      : userMessage
    try {
      const result = await this.bridge.clarify({
        session_id: this.state.sessionId,
        organization_id: this.state.organizationId || 'copilot',
        user_request: withContext,
        conversation_history: this.historyForModel(),
      })
      const answer =
        chatSafeMessage(result.message) ??
        this.say(
        "I don't have a definite answer for that. Can you tell me, or should I continue as it is?",
        'Saya belum punya jawaban pasti untuk itu. Bisa Anda beri tahu, atau saya lanjutkan apa adanya?',
      )
      return this.setAssistantMessage(answer)
    } catch (error: unknown) {
      console.error('[Copilot] handleQuestion error:', error)
      // Stay in AWAITING_CONFIRMATION rather than moving to ERROR — a failed
      // answer to a side question shouldn't lose the pending workflow.
      return this.setAssistantMessage(
        this.say(
        "Sorry, I couldn't get an answer to that just now. You can still reply **yes** to continue, **edit** to change something, or ask again.",
        'Maaf, saya belum bisa menjawab itu sekarang. Anda tetap bisa membalas **ya** untuk lanjut, **ubah** untuk mengganti sesuatu, atau bertanya lagi.',
      ),
      )
    }
  }

  async runTests(attempt: number): Promise<CopilotConversationState> {
    this.state.stage = 'SANDBOX_TESTING'
    this.state.testAttempts = attempt
    this.updateTimestamp()

    if (!this.state.generatedWorkflow) {
      return this.handleError(this.say(
        'No workflow to test.',
        'Tidak ada alur kerja untuk diuji.',
      ))
    }

    try {
      const bridgeResult = await this.bridge.draftTest({
        organization_id: this.state.organizationId || 'copilot',
        workflowId: this.state.generatedWorkflow.workflowId,
        description:
          this.state.generatedWorkflow.workflowName || this.state.userRequest,
        user_context: buildUserContext(this.state.conversationHistory),
        steps: this.state.generatedWorkflow.steps.map(workflowStepToBridgeStep),
      })

      // Simpan semua output bridge ke workflow
      this.state.generatedWorkflow.workflowId = bridgeResult.workflowId
      this.state.generatedWorkflow.draftArtifactPath = bridgeResult.draftArtifactPath
      this.state.generatedWorkflow.inspectionReport = bridgeResult.inspectionReport
      this.state.generatedWorkflow.dummyTest = bridgeResult.dummyTest
      this.state.generatedWorkflow.setupReport = bridgeResult.setupReport
      this.state.generatedWorkflow.nodeConfigs = buildNodeConfigsFromSetupReport(
        bridgeResult.setupReport,
      )

      // Tulis kembali nodeType yang sudah diresolvs MCP ke dalam steps
      this.state.generatedWorkflow.steps = applyInspectedNodeTypes(
        this.state.generatedWorkflow.steps,
        bridgeResult.inspectionReport,
      )

      // Bangun TestResult[] dari hasil sandbox
      const nodeResults = bridgeResult.dummyTest?.nodeResults || []
      const results: TestResult[] =
        nodeResults.length > 0
          ? nodeResults.map((node) => ({
              stepId: node.nodeId,
              status: (node.status === 'success' || node.status === 'structure_validated') ? 'success' : 'error',
              message:
                (node.status === 'success' || node.status === 'structure_validated')
                  ? `${node.nodeName} successfully tested in the sandbox.`
                  : `${node.nodeName} failed during sandbox testing.`,
              outputData: { validationMode: bridgeResult.dummyTest?.validationMode },
              errorDetail:
                (node.status === 'success' || node.status === 'structure_validated')
                  ? null
                  : matchNodeError(bridgeResult.dummyTest?.errors, node),
              timestamp: new Date().toISOString(),
            }))
          : this.state.generatedWorkflow.steps.map((step) => ({
              stepId: step.id,
              status: bridgeResult.dummyTest?.passed ? 'success' : 'error',
              message: bridgeResult.dummyTest?.passed
                ? `${step.title} successfully validated in the sandbox.`
                : `${step.title} failed sandbox validation.`,
              outputData: { validationMode: bridgeResult.dummyTest?.validationMode },
              errorDetail:
                (bridgeResult.dummyTest?.errors || [])
                  .map((e: unknown) => (typeof e === "string" ? e : (e as { message?: string }).message))
                  .filter(Boolean)
                  .join('; ') || null,
              timestamp: new Date().toISOString(),
            }))

      this.state.testResults = results
      const failedSteps = results.filter((r) => r.status === 'error')

      if (failedSteps.length === 0) {
        this.state.stage = 'AWAITING_APPLY_APPROVAL'
        return this.setAssistantMessage(this.buildApprovalMessage(attempt))
      }

      if (attempt < 3) {
        this.state.stage = 'FIXING'
        const failureList = failedSteps
          .map((f) => `• **${f.stepId}**: ${f.errorDetail || f.message}`)
          .join('\n')

        // First failure: try a deterministic local repair before spending an
        // LLM round. Sanitation + the MCP-resolved nodeTypes (already written
        // back above) fix the common structural failures. Only when the local
        // pass has nothing to change do we escalate to the LLM immediately.
        if (attempt === 1 && this.state.generatedWorkflow) {
          const local = sanitizeWorkflow(this.state.generatedWorkflow.steps)
          const gainedNodeTypes = this.state.generatedWorkflow.steps.some(
            (s, i) => s.nodeType && !local.steps[i]?.nodeType,
          )
          if (local.fixes.length > 0 || gainedNodeTypes) {
            console.log('[CopilotStateMachine] local repair', {
              session_id: this.state.sessionId,
              fixes: local.fixes,
            })
            this.state.generatedWorkflow.steps = local.steps.map((s, i) => {
              const prev = this.state.generatedWorkflow!.steps[i]
              return prev?.nodeType && !s.nodeType ? { ...s, nodeType: prev.nodeType } : s
            })
            this.setAssistantMessage(
              this.say(
        `⚠️ ${failedSteps.length} steps failed during testing (attempt ${attempt}/3):\n${failureList}\n\n🔧 Applying automatic structural fixes and retesting...`,
        `⚠️ ${failedSteps.length} langkah gagal saat diuji (percobaan ${attempt}/3):\n${failureList}\n\n🔧 Memperbaiki strukturnya otomatis lalu menguji ulang...`,
      ),
            )
            return this.deferTesting()
          }
        }

        this.setAssistantMessage(
          this.say(
        `⚠️ ${failedSteps.length} steps failed during testing (attempt ${attempt}/3):\n${failureList}\n\n🔧 Automatically repairing...`,
        `⚠️ ${failedSteps.length} langkah gagal saat diuji (percobaan ${attempt}/3):\n${failureList}\n\n🔧 Memperbaiki otomatis...`,
      ),
        )
        await this.repairWorkflow(failedSteps)
        return this.deferTesting()
      }

      const errorSummary = failedSteps
        .map((f) => `• **${f.stepId}**: ${f.errorDetail || f.message}`)
        .join('\n')
      return this.handleError(
        this.say(
        `Workflow failed after ${attempt} automatic repair attempts.\n\nRemaining errors:\n${errorSummary}\n\nPlease provide additional technical details so I can help fix this manually.`,
        `Alur kerja masih gagal setelah ${attempt} kali perbaikan otomatis.\n\nKesalahan yang tersisa:\n${errorSummary}\n\nTolong beri detail tambahan supaya saya bisa membantu memperbaikinya.`,
      ),
      )
    } catch (error: unknown) {
      console.error('[Copilot] runTests error:', error)
      const message =
        error instanceof Error ? error.message : this.say('unknown error', 'kesalahan tidak dikenal')
      return this.handleError(this.say(
        `An error occurred during sandbox testing: ${message}`,
        `Terjadi kesalahan saat pengujian di sandbox: ${message}`,
      ))
    }
  }

  /**
   * End this request with a deferred re-test instead of recursing. Keeps a
   * single HTTP request bounded regardless of LLM/sandbox latency.
   */
  private deferTesting(): CopilotConversationState {
    this.state.stage = 'FIXING'
    this.state.pendingAutoAction = 'run_tests'
    this.updateTimestamp()
    return { ...this.state }
  }

  /**
   * Delegasikan repair ke ZeroClaw via Bridge.
   * Re-inject nodeTypes yang sudah diresolvs setelah ZeroClaw menulis ulang steps.
   */
  private async repairWorkflow(failedSteps: TestResult[]): Promise<void> {
    if (!this.state.generatedWorkflow) return

    // Snapshot nodeTypes sebelum ZeroClaw menulis ulang steps
    const existingNodeTypes = new Map<string, string>()
    for (const step of this.state.generatedWorkflow.steps) {
      if (step.nodeType) existingNodeTypes.set(step.id, step.nodeType)
    }

    try {
      const result = await this.bridge.repair({
        session_id: this.state.sessionId,
        organization_id: this.state.organizationId || 'copilot',
        user_request: this.state.userRequest,
        current_workflow: this.state.generatedWorkflow,
        failed_steps: failedSteps.map((f) => ({
          stepId: f.stepId,
          error: f.errorDetail || f.message,
          inputData: f.inputData,
        })),
      })

      // Re-inject MCP-resolved nodeTypes yang tidak dibawa ZeroClaw.
      // Guard: kalau ZeroClaw tidak return workflow valid (steps kosong atau
      // workflowName missing), pertahankan workflow saat ini supaya repair
      // loop tidak menghapus steps yang sudah ada.
      const repairedWorkflow = result?.workflow
      const repairedStepsValid =
        repairedWorkflow && Array.isArray(repairedWorkflow.steps) && repairedWorkflow.steps.length > 0

      if (!repairedStepsValid) {
        console.warn('[Copilot] repairWorkflow: ZeroClaw returned invalid workflow, keeping current steps')
        return
      }

      this.state.generatedWorkflow.steps = reconcileEditedIds(
        this.state.generatedWorkflow.steps,
        sanitizeWorkflow(repairedWorkflow.steps).steps,
      ).steps.map((step) => {
        const known = existingNodeTypes.get(step.id)
        return known && !step.nodeType ? { ...step, nodeType: known } : step
      })

      if (typeof repairedWorkflow.workflowName === 'string' && repairedWorkflow.workflowName.trim()) {
        this.state.generatedWorkflow.workflowName = repairedWorkflow.workflowName
      }
      if (typeof repairedWorkflow.summary === 'string') {
        this.state.generatedWorkflow.summary = repairedWorkflow.summary
      }
    } catch (error: unknown) {
      // Jangan crash retry loop — runTests berikutnya pakai steps saat ini
      console.error('[Copilot] repairWorkflow error:', error)
    }
  }

  private async handleEditing(userMessage: string): Promise<CopilotConversationState> {
    if (!this.state.generatedWorkflow) {
      return this.generateWorkflow()
    }

    // "Can you change step 4?" asks whether, not what. Ask what instead of
    // sending a content-free edit through the LLM, which echoes the whole
    // workflow back. Stage stays EDITING so the next message is the change.
    const ask = matchEditCapabilityQuestion(userMessage, this.state.generatedWorkflow.steps)
    if (ask) return this.setAssistantMessage(ask)

    try {
      const result = await this.bridge.edit({
        session_id: this.state.sessionId,
        organization_id: this.state.organizationId || 'copilot',
        user_request: this.state.userRequest,
        current_workflow: this.state.generatedWorkflow,
        edit_request: userMessage,
        files_turn: attachmentsTurn(this.state.attachments ?? []),
      })

      // Guard: only accept edit result if it has valid steps
      const editedWorkflow = result?.workflow
      const editedStepsValid =
        editedWorkflow && Array.isArray(editedWorkflow.steps) && editedWorkflow.steps.length > 0

      if (!editedStepsValid) {
        console.warn('[Copilot] handleEditing: ZeroClaw returned invalid workflow, keeping current state')
        const message =
          chatSafeMessage(result?.message) ??
          this.say(
        'I cannot process that change yet. Please explain the step you want to change in more detail.',
        'Perubahan itu belum bisa saya proses. Tolong jelaskan lebih rinci langkah mana yang ingin diubah.',
      )
        return this.setAssistantMessage(message)
      }

      // The server, not the model, owns step identity (see reconcileEditedIds).
      this.state.generatedWorkflow.steps = reconcileEditedIds(
        this.state.generatedWorkflow.steps,
        sanitizeWorkflow(editedWorkflow.steps).steps,
      ).steps
      if (typeof editedWorkflow.workflowName === 'string' && editedWorkflow.workflowName.trim()) {
        this.state.generatedWorkflow.workflowName = editedWorkflow.workflowName
      }
      if (typeof editedWorkflow.summary === 'string') {
        this.state.generatedWorkflow.summary = editedWorkflow.summary
      }

      // Reset test state — workflow berubah
      this.state.testResults = null
      this.state.testAttempts = 0
      this.state.stage = 'AWAITING_CONFIRMATION'

      // Same as generate: never surface result.message (raw model JSON) —
      // show the structured "workflow updated" step list instead.
      const displayMessage = this.buildWorkflowSummaryMessage(
        this.state.generatedWorkflow.steps,
        this.state.generatedWorkflow.workflowName,
        true,
      )

      return this.setAssistantMessage(displayMessage)
    } catch (error: unknown) {
      console.error('[Copilot] handleEditing error:', error)
      return this.handleError(
        this.say(
        'Failed to edit the workflow. Please explain the desired changes.',
        'Alur kerja gagal diubah. Tolong jelaskan perubahan yang diinginkan.',
      ),
      )
    }
  }

  private async handleApplyApproval(userMessage: string): Promise<CopilotConversationState> {
    const intent = detectUserIntent(userMessage)

    if (intent === 'confirm' || intent === 'apply') {
      this.state.userApprovals.approvedTest = true
      this.state.stage = 'AWAITING_APPLY_APPROVAL'
      return this.setAssistantMessage(
        this.state.canvasTarget
          ? this.say(
        `The workflow has passed the sandbox test. Click **Update canvas** to apply the changes to "${this.state.canvasTarget.title}".`,
        `Alur kerja lolos uji sandbox. Klik **Perbarui kanvas** untuk menerapkan perubahan ke "${this.state.canvasTarget.title}".`,
      )
          : this.say(
        `The workflow has passed the sandbox test. Click the **Apply to canvas** button to place the workflow "${this.state.generatedWorkflow?.workflowName}" onto the canvas.`,
        `Alur kerja lolos uji sandbox. Klik **Terapkan ke kanvas** untuk menaruh "${this.state.generatedWorkflow?.workflowName}" di kanvas.`,
      ),
      )
    }

    if (intent === 'edit') {
      this.state.stage = 'EDITING'
      return this.handleEditing(userMessage)
    }

    if (intent === 'reject' || intent === 'cancel') {
      this.state.stage = 'IDLE'
      return this.setAssistantMessage(
        this.say(
        'Okay, the workflow was not applied. It is saved as a draft. Is there anything else I can help you with?',
        'Oke, alur kerja tidak diterapkan dan tersimpan sebagai draf. Ada lagi yang bisa saya bantu?',
      ),
      )
    }

    return this.setAssistantMessage(
      this.say(
        'Do you want to apply this workflow to the canvas? Reply **yes** to apply or **no** to cancel.',
        'Terapkan alur kerja ini ke kanvas? Balas **ya** untuk menerapkan atau **tidak** untuk membatalkan.',
      ),
    )
  }

  // ---- MESSAGE BUILDERS ----

  private buildWorkflowSummaryMessage(
    steps: GeneratedWorkflowStep[],
    workflowName: string,
    isEdit = false,
  ): string {
    const stepList = formatStepList(steps).join('\n')
    const summary = this.state.generatedWorkflow?.summary
      ? `\n\n📝 *${this.state.generatedWorkflow.summary}*`
      : ''

    if (isEdit && this.state.canvasTarget) {
      const { title } = this.state.canvasTarget
      return this.say(
        `✏️ Here are the changes to **"${title}"**:\n\n${stepList}${summary}\n\n` +
          `Steps you didn't ask to change keep their settings and credentials. ` +
          `Reply **yes** to test it, or tell me what else to change.`,
        `✏️ Ini perubahan untuk **"${title}"**:\n\n${stepList}${summary}\n\n` +
          `Langkah yang tidak Anda minta diubah tetap memakai pengaturan dan kredensialnya. ` +
          `Balas **ya** untuk mengujinya, atau beri tahu apa lagi yang perlu diubah.`,
      )
    }

    if (isEdit) {
      return this.say(
        `✏️ Workflow has been updated!\n\n${stepList}${summary}\n\n` +
          `Does it look good now? Reply **yes** to continue testing.`,
        `✏️ Alur kerja sudah diperbarui!\n\n${stepList}${summary}\n\n` +
          `Sudah sesuai? Balas **ya** untuk lanjut ke pengujian.`,
      )
    }

    return this.say(
      `✅ I have created the workflow **"${workflowName}"** with ${steps.length} steps:\n\n` +
        `${stepList}${summary}\n\n` +
        `Does this meet your needs? Reply **yes** to continue testing, ` +
        `**edit** to change it, or explain what needs to be fixed.`,
      `✅ Saya sudah membuat alur kerja **"${workflowName}"** dengan ${steps.length} langkah:\n\n` +
        `${stepList}${summary}\n\n` +
        `Sudah sesuai kebutuhan Anda? Balas **ya** untuk lanjut ke pengujian, ` +
        `**ubah** untuk menggantinya, atau jelaskan apa yang perlu diperbaiki.`,
    )
  }

  private buildApprovalMessage(attempts: number): string {
    const wf = this.state.generatedWorkflow
    const results = this.state.testResults
    if (!wf || !results) return ''

    const passed = results.filter((r) => r.status === 'success').length
    const skipped = results.filter((r) => r.status === 'skipped').length
    const total = results.length
    const attemptNote =
      attempts > 1
        ? this.say(`_(Succeeded on attempt ${attempts})_\n\n`, `_(Berhasil pada percobaan ke-${attempts})_\n\n`)
        : ''

    const testSummary = results
      .map((r) => {
        const icon =
          r.status === 'success' ? '✅' : r.status === 'skipped' ? '⏭️' : '❌'
        return `${icon} **${r.stepId}**: ${r.message}`
      })
      .join('\n')

    let nodeDetails = ''
    if (wf.nodeConfigs.length > 0) {
      nodeDetails =
        `\n\n---\n📋 **${this.say('Detailed Node Configuration', 'Detail Pengaturan Node')}:**\n\n` +
        wf.nodeConfigs
          .map((nc, i) => {
            const fields = nc.requiredFields
              .map(
                (f) =>
                  `   • **${f.field}**: \`${f.value}\`\n     _${f.description}_`,
              )
              .join('\n')
            return `**${i + 1}. ${nc.title}**\n${nc.configDetails}\n${fields}`
          })
          .join('\n\n')
    }

    const mode = wf.dummyTest?.validationMode || 'sandbox'
    const target = this.state.canvasTarget
    return (
      this.say(
        `✅ **Sandbox testing complete! ${passed} succeeded, ${skipped} skipped, out of ${total} total steps.**\n_Validation: ${mode}_\n\n`,
        `✅ **Uji sandbox selesai! ${passed} berhasil dan ${skipped} dilewati, dari total ${total} langkah.**\n_Validasi: ${mode}_\n\n`,
      ) +
      attemptNote +
      `${testSummary}\n\n` +
      `---\n📌 **${this.say('Workflow Summary', 'Ringkasan Alur Kerja')}:**\n${wf.summary}` +
      nodeDetails +
      '\n\n---\n🚀 ' +
      (target
        ? this.say(
            `**The changes to "${target.title}" are ready. Review them below, then click Update canvas.**`,
            `**Perubahan untuk "${target.title}" siap. Periksa di bawah, lalu klik Perbarui kanvas.**`,
          )
        : this.say(
            `**The workflow "${wf.workflowName}" is ready to be applied. Click the Apply to canvas button to place it onto the canvas.**`,
            `**Alur kerja "${wf.workflowName}" siap diterapkan. Klik Terapkan ke kanvas untuk menaruhnya di kanvas.**`,
          )) +
      '\n\n' +
      this.say(
        `_Note: once deployed to n8n, you can open any node there and adjust its credentials, field mappings and data source yourself. I set up the workflow's structure; node-level details are easiest to finish directly in n8n._`,
        `_Catatan: setelah dipasang ke n8n, Anda bisa membuka tiap node di sana dan mengatur sendiri kredensial, pemetaan kolom, dan sumber datanya. Saya menyiapkan struktur alur kerjanya; detail tiap node paling mudah diselesaikan langsung di n8n._`,
      )
    )
  }

  // ---- STATE UTILS ----

  /** The conversation as the model sees it: attached files first, then the turns. */
  private historyForModel(): Message[] {
    const files = attachmentsTurn(this.state.attachments ?? [])
    const turns = this.state.conversationHistory
    return files ? [{ ...files, timestamp: this.state.updatedAt } as Message, ...turns] : turns
  }

  /** The reply in the reader's language. */
  private say(en: string, id: string): string {
    return this.locale === 'id' ? id : en
  }

  private addMessage(role: 'user' | 'assistant', content: string) {
    this.state.conversationHistory.push({
      role,
      content,
      timestamp: new Date().toISOString(),
    })
  }

  private setAssistantMessage(message: string): CopilotConversationState {
    this.state.lastMessage = message
    this.addMessage('assistant', message)
    this.updateTimestamp()
    return this.state
  }

  private handleError(message: string): CopilotConversationState {
    this.state.stage = 'ERROR'
    return this.setAssistantMessage(`❌ ${message}`)
  }

  private updateTimestamp() {
    this.state.updatedAt = new Date().toISOString()
  }

  getState(): CopilotConversationState {
    return { ...this.state }
  }
}

// ============================================================
// MESSAGE SAFETY
// ============================================================

/**
 * Bridge/Zeroclaw responses on workflow_* entrypoints are often the raw
 * workflow JSON (the bridge instructs "output ONLY a single JSON object").
 * A chat bubble must never show that payload — accept a bridge message only
 * when it reads like prose.
 */
export function chatSafeMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('```')) return null
  return trimmed
}

// ============================================================
// INTENT DETECTION
// ============================================================

// ============================================================
// SMALL-TALK FAST-PATH
// ============================================================

/**
 * Deterministic small-talk detector — greetings, thanks, goodbyes and
 * "what can you do" questions answered locally with ZERO LLM calls.
 *
 * Why this exists: every other message pays a full bridge→OpenRouter round
 * trip (a reasoning model measured at 10-60s per turn, with observed
 * timeouts + retries totalling ~40s) — unacceptable for "halo selamat
 * siang". The matcher is deliberately CONSERVATIVE: the whole message must
 * be made of greeting/politeness tokens only, so "halo, buatkan workflow
 * invoice" (greeting + real request) still goes down the normal path.
 *
 * Returns the reply text (locale-matched to the message) or null when the
 * message is not small talk.
 */
export function matchSmallTalk(message: string): string | null {
  const cleaned = message.toLowerCase().trim().replace(/[!.,?✨😊\s]+/g, ' ').trim()
  if (!cleaned || cleaned.length > 40) return null

  const tokens = cleaned.split(' ')
  const isIndonesian = tokens.some((t) => ['selamat', 'siang', 'pagi', 'sore', 'malam', 'terima', 'kasih', 'makasih', 'mkasih', 'sampai', 'jumpa', 'kamu', 'anda', 'bisa', 'apa', 'kak', 'min', 'assalamualaikum'].includes(t))

  // Core tokens TRIGGER a category; every token in the message (core + filler)
  // must belong to that category's vocabulary — one unknown token (a noun, a
  // verb, an app name) means it's a real request, not small talk.
  const GREETING_CORE = new Set(['halo', 'hallo', 'helo', 'hai', 'hi', 'hello', 'hey', 'hei', 'yo', 'oi', 'haiya', 'assalamualaikum', 'salam', 'greetings', 'morning', 'afternoon', 'evening', 'pagi', 'siang', 'sore', 'malam', 'selamat', 'good'])
  const FILLER = new Set(['kak', 'min', 'bro', 'sis', 'pak', 'bu', 'aivory', 'ya', 'gih', 'yuk', 'dulu', 'dah', 'banget', 'banyak', 'there'])
  const THANKS_CORE = new Set(['terima', 'kasih', 'makasih', 'mkasih', 'thanks', 'thank', 'thx', 'tengkyu', 'manyu'])
  const THANKS_FILLER = new Set(['you'])
  const BYE_CORE = new Set(['bye', 'byebye', 'dadah', 'dada', 'goodbye', 'sampai', 'jumpa'])
  const BYE_FILLER = new Set(['see', 'you', 'later'])
  const CAP_CORE = new Set(['bisa', 'apa', 'apakah', 'what', 'who', 'fitur'])
  const CAP_FILLER = new Set(['aja', 'saja', 'can', 'you', 'u', 'do', 'does', 'kamu', 'anda', 'siapa', 'help', 'bantu', 'bantuan', 'yang', 'lakukan', 'dapat', 'are'])

  const has = (set: Set<string>) => tokens.some((t) => set.has(t))
  const allIn = (...sets: Set<string>[]) => {
    const vocab = new Set<string>()
    for (const s of sets) for (const t of s) vocab.add(t)
    return tokens.every((t) => vocab.has(t))
  }

  if (has(GREETING_CORE) && allIn(GREETING_CORE, FILLER)) {
    return isIndonesian
      ? 'Halo! Saya copilot otomasi Aivory. Ceritakan proses yang ingin Anda otomatisasi — pemicunya (trigger), aplikasi yang terlibat, dan data yang mengalir di antaranya — nanti saya susun workflow-nya.'
      : "Hello! I'm the Aivory workflow copilot. Tell me the process you'd like to automate — the trigger, the apps involved, and the data that should flow between them — and I'll build the workflow."
  }
  if (has(THANKS_CORE) && allIn(THANKS_CORE, THANKS_FILLER, GREETING_CORE, FILLER)) {
    return isIndonesian
      ? 'Sama-sama! Ada proses lain yang ingin diotomatisasi?'
      : "You're welcome! Anything else you'd like to automate?"
  }
  if (has(BYE_CORE) && allIn(BYE_CORE, BYE_FILLER, THANKS_CORE, GREETING_CORE, FILLER)) {
    return isIndonesian
      ? 'Sampai jumpa! Kapan pun butuh otomasi, saya siap.'
      : "See you around! Whenever you need an automation, I'm here."
  }
  if (has(CAP_CORE) && allIn(CAP_CORE, CAP_FILLER)) {
    return isIndonesian
      ? 'Saya membantu menyusun workflow otomasi: jelaskan proses bisnis Anda (trigger → aplikasi → data), saya buatkan workflow-nya, uji di sandbox, lalu terapkan ke canvas setelah Anda setujui.'
      : 'I help you build automation workflows: describe your business process (trigger → apps → data), I draft the workflow, test it in the sandbox, and apply it to the canvas once you approve.'
  }
  return null
}

/**
 * The user's own words from the conversation, newest last, for the bridge's
 * node configurator. Short confirmations ("yes", "ok") carry no information
 * and are dropped; the result is capped so it stays a small prompt.
 */
export function buildUserContext(history: Message[], maxChars = 1500): string {
  const turns = (history || [])
    .filter((m) => m.role === 'user' && typeof m.content === 'string')
    .map((m) => m.content.trim())
    .filter((t) => t.length > 12 && detectUserIntent(t) !== 'confirm')
  const picked: string[] = []
  let used = 0
  for (let i = turns.length - 1; i >= 0 && picked.length < 6; i--) {
    const t = turns[i].slice(0, 600)
    if (used + t.length > maxChars) break
    picked.unshift(t)
    used += t.length
  }
  return picked.map((t) => `- ${t}`).join('\n')
}

export function detectUserIntent(
  message: string,
): 'confirm' | 'reject' | 'edit' | 'test' | 'apply' | 'cancel' | 'question' | 'unknown' {
  const lower = message.toLowerCase().trim()

  if (
    /^(ya|yes|ok|oke|lanjut|proceed|benar|betul|iya|setuju|confirm|yep|yap|gas|siap|boleh)$/i.test(
      lower,
    )
  )
    return 'confirm'

  // "Publish it", "publikasikan", "go live" — treat as confirmation so the
  // flow proceeds to sandbox testing instead of falling through to EDIT
  // (which echoes the whole workflow back through the LLM).
  if (/\b(publish|publikasikan|terbitkan|go.?live)\b/i.test(lower)) return 'confirm'

  if (
    /^(tidak|no|nope|gak|engga|batal|cancel|ndak|nggak|jangan|stop)$/i.test(lower)
  )
    return 'reject'

  if (
    /edit|ubah|ganti|tambah|hapus|update|modify|change|add|remove|kurang|lebih|revisi|perbaiki/i.test(
      lower,
    )
  )
    return 'edit'

  if (/test|coba|try|check|verify|uji|jalankan/i.test(lower)) return 'test'

  if (/apply|terapkan|gunakan|aktifkan|deploy|pasang|pakai/i.test(lower))
    return 'apply'

  if (/cancel|batal|batalkan|keluar|reset/i.test(lower)) return 'cancel'

  // Pure question / clarification about the already-generated workflow (e.g.
  // "lo tahu gak sumber data nya dimana?") — checked last so a message that
  // is ALSO actionable (e.g. "bisa tambah step approval?") still resolves to
  // the more specific intent above instead of being treated as a question.
  if (
    /\?\s*$/.test(message.trim()) ||
    /^(apa|apakah|gimana|bagaimana|kenapa|mengapa|kapan|kok|memang(nya)?|kamu tahu|lo tahu|elu tahu|what|how|why|when|where|who|which|do you|does it|is it|is this|can you|could you)\b/i.test(
      lower,
    )
  )
    return 'question'

  return 'unknown'
}
const CAPABILITY_FILLER = new Set([
  'bisa', 'boleh', 'dapat', 'mungkin', 'bisakah', 'apakah', 'apa', 'lo', 'lu', 'loe', 'kamu', 'anda', 'kau', 'elu',
  'gak', 'nggak', 'ga', 'ngga', 'engga', 'tidak', 'kah', 'dong', 'ya', 'yah', 'sih', 'deh', 'tolong', 'please',
  'rubah', 'ubah', 'ganti', 'edit', 'revisi', 'change', 'modify', 'update', 'tambah', 'hapus', 'add', 'remove',
  'step', 'steps', 'langkah', 'node', 'nomor', 'no', 'number', 'ke', 'the', 'this', 'that', 'it', 'is', 'possible',
  'to', 'can', 'could', 'you', 'i', 'we', 'a', 'an', 'yang', 'ini', 'itu',
])

/**
 * A yes/no question about whether a step can be changed, with no description
 * of the change itself ("bisa lo rubah gak step 4?", "can you change step 2?").
 * Returns a short deterministic reply asking what to change, or null when the
 * message already says what it wants ("bisa tambah step approval?").
 */
/** "dirubah" → ["dirubah","rubah"], "diubahlah" → [..., "ubah"]: forms to try against a word list. */
function idVariants(token: string): string[] {
  const noPrefix = token.replace(/^(di|ter|me|mem|men|meng|meny)(?=\w{3,})/, '')
  const noSuffix = noPrefix.replace(/(kan|lah|kah|nya|an)$/, '')
  return [token, noPrefix, noSuffix]
}

export function matchEditCapabilityQuestion(
  message: string,
  steps: GeneratedWorkflowStep[],
): string | null {
  const lower = message.toLowerCase().trim()
  const asksIfPossible =
    /^(bisa|boleh|dapat|mungkin|can|could|is it possible)\b/.test(lower) ||
    /\b(bisa|boleh)\b.*\b(gak|nggak|ga|ngga|engga|tidak|kah)\b/.test(lower) ||
    /\?\s*$/.test(lower)
  if (!asksIfPossible) return null
  const tokens = lower.replace(/[?!.,"“”']/g, ' ').split(/\s+/).filter(Boolean)
  const EDIT_VERBS = new Set(['rubah', 'ubah', 'ganti', 'edit', 'revisi', 'change', 'modify', 'update'])
  if (!tokens.some((t) => idVariants(t).some((v) => EDIT_VERBS.has(v)))) return null

  const titles = steps.map((s) => (s.title || '').toLowerCase())
  const rest = tokens
    .filter((t) => !idVariants(t).some((v) => CAPABILITY_FILLER.has(v)) && !/^\d+$/.test(t))
    .filter((t) => !titles.some((title) => title.includes(t)))
  if (rest.length > 0) return null

  const n = Number(/(?:step|langkah|node|nomor|no)\s*\.?\s*(\d+)/.exec(lower)?.[1] ?? /\b(\d+)\b/.exec(lower)?.[1])
  const target = Number.isInteger(n) && n >= 1 ? steps[n - 1] : undefined
  const id = tokens.some((t) => /^(bisa|boleh|lo|lu|kamu|gak|nggak|ga|ngga|dong|apakah|tidak|di\w+)$/.test(t) || idVariants(t).some((v) => /^(rubah|ubah|ganti)$/.test(v)))
  if (target) {
    return id
      ? `Bisa. Step ${n} sekarang “${target.title}”. Mau diubah jadi apa?`
      : `Yes. Step ${n} is currently “${target.title}”. What would you like to change?`
  }
  return id ? 'Bisa. Bagian mana yang mau diubah, dan jadi apa?' : 'Yes. Which step would you like to change, and to what?'
}

/**
 * The user explicitly wants a brand-new workflow even though one is open on
 * the canvas ("buatin workflow baru", "create a new workflow for…").
 */
export function isNewWorkflowRequest(message: string): boolean {
  const lower = message.toLowerCase().trim()
  if (/\b(new|another|separate)\s+(workflow|automation|flow)\b|\b(workflow|alur kerja|alur|otomasi)\s+(baru|lain)\b|\bfrom scratch\b|\bdari (awal|nol)\b/i.test(lower)) return true
  // "buatin workflow yang…", "create a workflow that…" — a build verb aimed
  // at a workflow (not at a step) opens a new one.
  return /^(tolong\s+|please\s+|can you\s+|bisa\s+)?(buat|bikin|create|build|make|generate)\w*\s+(me\s+|a\s+|an\s+|sebuah\s+|satu\s+)?(workflow|automation|otomasi|alur kerja)\b/i.test(lower)
}
