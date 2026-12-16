// =============================================================================
// CANONICAL WORKFLOW CANVAS — all workflow graphs must use this component.
// Node types: standardNode (default), appNode (app drops), workflowStep (legacy n8n).
// Stylesheet: @/styles/workflow-nodes.css — single source of truth for node visuals.
// =============================================================================
'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  useNodesState,
  useEdgesState,
  addEdge,
  type Node,
  type Edge,
  type Connection as RFConnection,
  type ReactFlowInstance,
  Background,
  Controls,
  MiniMap,
  ConnectionLineType,
  MarkerType,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
// workflow-nodes.css is imported globally in app/layout.tsx
import { StepCopilotEditModal } from './StepCopilotEditModal';
import { WorkflowCopilotRefineModal } from './WorkflowCopilotRefineModal';
import { AddWithCopilotPanel } from './AddWithCopilotPanel';
import { ExplainPathModal } from './ExplainPathModal';
import { AgentConfigPanel } from './AgentConfigPanel';
import { WorkflowNode } from './WorkflowNode';
import AppNode from './AppNode';
import TriggerNode from './TriggerNode';
import StandardNode from './StandardNode';
import AgentNode from './AgentNode';
import { N8NAdaptiveEdge, AiSubConnectionEdge } from './WorkflowEdges';
import NodeInspectorPanel from './inspector/NodeInspectorPanel';
import { n8nToReactFlow, reactFlowToN8n } from '@/lib/n8nMapper';
import { convertToN8nWorkflow, type WorkflowStep as ConverterWorkflowStep } from '@/lib/workflowConverter';
import { loadCanvasState, fetchCanvasState, useCanvasAutosave } from '@/hooks/useCanvasPersistence';
import type { WorkflowNodeData } from '@/types/workflow-node';
import type { SavedWorkflow, SavedWorkflowStep } from '@/hooks/useWorkflows';
import type { WorkflowStep, AivoryWorkflowSpec } from '@/types/workflows';
import { asset } from '@/lib/asset'
import { layoutLeftToRight, COLUMN_WIDTH } from '@/lib/workflows/flowLayout'
import { authedFetch } from '@/lib/deployAuth'

type Props = {
  workflowId: string;
  isActive?: boolean;
  n8nWorkflowId?: string;
  fallbackSteps?: SavedWorkflowStep[];
  fallbackTrigger?: string;
  fallbackTitle?: string;
  // True when fallbackSteps came from a blueprint-sourced workflow, whose
  // decomposition is deliberate and bounded — never insert an uninstructed
  // Limit node there. Leave unset for n8n-native/copilot-chat workflows,
  // where that heuristic still legitimately applies.
  fallbackSkipAutoLimit?: boolean;
  // Which n8n instance this workflow was deployed to — see
  // types/workflow.ts's AivoryWorkflowSpec.n8n_instance. Sent along on every
  // n8n-backed fetch so the server knows to resolve credentials from its own
  // env (superadmin test instance) instead of the caller's stored BYO creds.
  n8nInstanceHint?: 'aivory' | 'byo';
  onInjectNodes?: (inject: (nodes: Node[], edges: Edge[]) => void) => void;
  /** Gives Aivory Aether read access to the live canvas and a way to replace
   *  it with an edited version (one undo step). */
  onRegisterCopilotBridge?: (bridge: CanvasCopilotBridge | null) => void;
  onHistoryChange?: (canUndo: boolean) => void;
  registerUndo?: (undoFn: () => void) => void;
};

type SyncState = 'idle' | 'loading' | 'saving' | 'saved' | 'error';

export interface CanvasCopilotBridge {
  /** Live canvas: React Flow nodes/edges plus the same graph as n8n JSON. */
  snapshot: () => { nodes: Node<WorkflowNodeData>[]; edges: Edge[]; n8n: any };
  /** Replace the whole canvas (pushes one undo step first). With
   *  `save: true` on a deployed workflow it also pushes the result to n8n and
   *  resolves with whether that succeeded (null = nothing to save). */
  replace: (nodes: Node[], edges: Edge[], opts?: { save?: boolean }) => Promise<boolean | null>;
}

// ── Shared header bar style — matches canvasHeader in workflows.module.css ──
const innerHeaderStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  height: 48,
  padding: '0 20px',
  borderBottom: 'none',
  background: 'transparent',
  flexShrink: 0,
  gap: 12,
};

// FIXED: STRICT MODE SAFE — removed duplicate 'border' property that caused object literal error
const pillStyle = (active: boolean): React.CSSProperties => ({
  borderRadius: 999,
  padding: '5px 14px',
  fontSize: 12,
  fontWeight: 600,
  cursor: active ? 'default' : 'pointer',
  background: active
    ? 'linear-gradient(180deg, color-mix(in srgb, var(--color-accent) 42%, transparent), color-mix(in srgb, var(--color-accent) 16%, transparent))'
    : 'linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.025))',
  color: active ? '#fff' : 'rgba(255,255,255,0.7)',
  border: `1px solid ${active ? 'color-mix(in srgb, var(--color-accent) 50%, transparent)' : 'rgba(255,255,255,0.12)'}`,
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18)',
  transition: 'all 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
  fontFamily: 'inherit',
  whiteSpace: 'nowrap' as const,
});

/**
 * Turn plain {action, tool, output} steps into correctly n8n-typed canvas
 * nodes/edges — the SAME pipeline handleCopilotApply() (app/workflows/page.tsx)
 * uses for the Aivory Copilot tab: convertToN8nWorkflow() classifies each step
 * via the nodeMapper engine (real n8n types, AI steps expand into an Agent +
 * Chat Model sub-node pair, a proper Webhook/Schedule trigger node is
 * prepended) and n8nToReactFlow() turns that into typed React Flow
 * nodes/edges (rawN8n populated, category/icon derived from the real type).
 * Any caller building a fresh canvas from step text (blueprint import, the
 * Copilot refine modal) should go through this rather than hand-rolling
 * nodes with no rawN8n — that silently deploys as "Edit Fields" in n8n.
 *
 * `type`/`branches` are preserved recursively (mirrors handleCopilotApply's
 * toConverterStep in app/workflows/page.tsx) — convertToN8nWorkflow() needs
 * the FULL nested step tree for condition/switch/loop steps. A blueprint
 * whose planner generated an exception/decision branch would otherwise have
 * that branch silently flattened away right when the canvas opens.
 */
type FallbackStep = SavedWorkflowStep

function toConverterFallbackStep(step: FallbackStep): ConverterWorkflowStep {
  return {
    step: step.step,
    action: step.action,
    tool: step.tool || '',
    output: step.output || '',
    type: step.type,
    branches: step.branches?.map((b) => ({
      key: b.key,
      label: b.label,
      steps: b.steps.map(toConverterFallbackStep),
      terminal: b.terminal,
    })),
    // Preserve the planner's node-selection authority (see the matching
    // toExportStep in app/workflows/page.tsx — dropping these re-introduces
    // AI Agents for deterministic actions and loses the is_complete /
    // onboarding_route condition fields on re-render).
    forceIntent: step.forceIntent as ConverterWorkflowStep['forceIntent'],
    conditionField: step.conditionField,
    aiOutputSchema: step.aiOutputSchema,
    aiReasoning: step.aiReasoning,
    unresolvedIntegration: step.unresolvedIntegration,
  }
}

function stepsToTypedReactFlow(
  steps: FallbackStep[],
  trigger: string,
  title: string,
  /** True for blueprint-sourced steps, whose decomposition is deliberate
   *  and bounded — never insert an uninstructed Limit node there. Left
   *  false (default) for the Copilot refine modal, which shares this
   *  function but generates steps of unknown shape, where the heuristic
   *  still applies. */
  skipAutoLimit = false
): { nodes: Node<WorkflowNodeData>[]; edges: Edge[] } {
  const n8nWorkflow = convertToN8nWorkflow({
    workflow_id: `wf-${Date.now()}`,
    title,
    trigger,
    steps: steps.map(toConverterFallbackStep),
    skipAutoLimit,
  })
  const { nodes, edges } = n8nToReactFlow(n8nWorkflow as unknown as import('@/lib/n8n').N8nWorkflow)
  return { nodes: nodes as Node<WorkflowNodeData>[], edges }
}

/** Normalize edges loaded from any external source to use canonical n8nAdaptive type + marker.
 * `aiSubConnection` edges (LangChain Chat Model/Memory/Tool -> Agent) are left
 * alone — they're not part of the main flow and use their own styling. */
function normalizeEdges(edges: Edge[], nodes?: Node[]): Edge[] {
  return edges.map((e) => {
    if (e.type === 'aiSubConnection') return e;
    return {
      ...e,
      type: 'n8nAdaptive',
      animated: false,
      markerEnd: (e.markerEnd as any) || { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'rgba(255,255,255,0.4)' },
    };
  });
}

/**
 * Re-attach callback functions to nodes loaded from persistence (localStorage / backend).
 * Functions like onAddStep are stripped during JSON serialization — this restores them.
 */
function rehydrateNodeCallbacks(
  nodes: Node[],
  setCopilotSourceStepId: (id: string) => void,
  setShowAddWithCopilotPanel: (show: boolean) => void,
  setAgentConfigNodeId: (id: string) => void,
  setShowAgentConfigPanel: (show: boolean) => void,
  setExplainTargetStep: (step: WorkflowStep) => void,
  setShowExplainModal: (show: boolean) => void,
): Node[] {
  return nodes.map((n) => ({
    ...n,
    data: {
      ...n.data,
      onAddStep: () => {
        setCopilotSourceStepId(n.id);
        setShowAddWithCopilotPanel(true);
      },
      ...((n.data as any)?.category === 'agent' ? {
        onConfigureAgent: () => {
          setAgentConfigNodeId(n.id);
          setShowAgentConfigPanel(true);
        },
      } : {}),
      ...((n.type === 'appNode') ? {
        onExplainPath: () => {
          const step: WorkflowStep = {
            id: n.id,
            appId: (n.data as any)?.appId || '',
            actionId: '',
            connectionId: '',
            inputs: {},
            position: { x: 0, y: 0 },
            type: 'action',
          };
          setExplainTargetStep(step);
          setShowExplainModal(true);
        },
      } : {}),
    },
  }));
}

// Map StandardNodePalette iconKeys to real n8n node types so dropped nodes
// get a typed config (inspector forms + setup copilot checklist). Static
// data — module-scoped so it's created once instead of every render.
const STANDARD_ICON_TO_N8N: Record<string, string> = {
  webhook: 'n8n-nodes-base.webhook',
  schedule: 'n8n-nodes-base.scheduleTrigger',
  manual: 'n8n-nodes-base.manualTrigger',
  branch: 'n8n-nodes-base.if',
  switch: 'n8n-nodes-base.switch',
  edit: 'n8n-nodes-base.set',
  code: 'n8n-nodes-base.code',
  http: 'n8n-nodes-base.httpRequest',
  respond: 'n8n-nodes-base.respondToWebhook',
};

export function WorkflowCanvas({ workflowId, isActive = false, n8nWorkflowId, fallbackSteps, fallbackTrigger, fallbackTitle, fallbackSkipAutoLimit, n8nInstanceHint, onInjectNodes, onRegisterCopilotBridge, onHistoryChange, registerUndo }: Props) {
  const instanceQuery = n8nInstanceHint === 'aivory' ? '?instance=aivory' : '';
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<WorkflowNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [rawWorkflow, setRawWorkflow] = useState<any>(null);
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isEmpty, setIsEmpty] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'canvas' | 'executions'>('canvas');
  const [executions, setExecutions] = useState<any[]>([]);
  const [execLoading, setExecLoading] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [capturingExecId, setCapturingExecId] = useState<string | null>(null);
  const [comparingExecId, setComparingExecId] = useState<string | null>(null);
  const [replayingExecId, setReplayingExecId] = useState<string | null>(null);
  // Tracks whether THIS workflow currently has a fixture pinned on the real
  // n8n instance — swaps the button to "Clear pin" until reverted, so a pin
  // doesn't silently sit on production data unnoticed.
  const [pinnedFixtureName, setPinnedFixtureName] = useState<string | null>(null);
  // Aivory modals state
  const [showStepCopilotModal, setShowStepCopilotModal] = useState(false);
  const [stepCopilotIndex, setStepCopilotIndex] = useState<number | null>(null);
  const [showWorkflowCopilotModal, setShowWorkflowCopilotModal] = useState(false);
  const [currentWorkflow, setCurrentWorkflow] = useState<SavedWorkflow | null>(null);
  const [copilotLoading, setCopilotLoading] = useState(false);
  // Add with Aivory panel state
  const [showAddWithCopilotPanel, setShowAddWithCopilotPanel] = useState(false);
  const [copilotSourceStepId, setCopilotSourceStepId] = useState<string | null>(null);
  // Explain path modal state
  const [showExplainModal, setShowExplainModal] = useState(false);
  const [explainTargetStep, setExplainTargetStep] = useState<WorkflowStep | null>(null);
  // Agent config panel state
  const [showAgentConfigPanel, setShowAgentConfigPanel] = useState(false);
  const [agentConfigNodeId, setAgentConfigNodeId] = useState<string | null>(null);

  /** Re-attach callbacks lost during JSON serialization (localStorage / backend). */
  const rehydrate = useCallback((loadedNodes: Node[]): Node<WorkflowNodeData>[] => {
    return rehydrateNodeCallbacks(
      loadedNodes,
      setCopilotSourceStepId,
      setShowAddWithCopilotPanel,
      setAgentConfigNodeId,
      setShowAgentConfigPanel,
      setExplainTargetStep,
      setShowExplainModal,
    ) as Node<WorkflowNodeData>[];
  }, []);

  // ── History tracking ─────────────────────────────────────
  const [past, setPast] = useState<{nodes: Node<WorkflowNodeData>[], edges: Edge[]}[]>([]);

  // NOTE: notify the parent (onHistoryChange) outside the setPast updater —
  // React runs updaters during render, so setState calls inside them trigger
  // "Cannot update a component while rendering a different component".
  const pushHistory = useCallback((currentNodes: Node<WorkflowNodeData>[], currentEdges: Edge[]) => {
    setPast(p => [...p.slice(-19), { nodes: currentNodes, edges: currentEdges }]);
    if (onHistoryChange) onHistoryChange(true);
  }, [onHistoryChange]);

  const popHistory = useCallback(() => {
    if (past.length === 0) return;
    const last = past[past.length - 1];
    const newPast = past.slice(0, -1);

    setPast(newPast);
    setNodes(rehydrate(last.nodes));
    setEdges(normalizeEdges(last.edges, last.nodes));

    if (onHistoryChange) onHistoryChange(newPast.length > 0);
  }, [past, setNodes, setEdges, rehydrate, onHistoryChange]);

  useEffect(() => {
    if (registerUndo) registerUndo(popHistory);
  }, [registerUndo, popHistory]);

  // ── Listen for edit-node events from BaseWorkflowNode edit button ──
  useEffect(() => {
    const handler = (e: Event) => {
      const nodeId = (e as CustomEvent).detail?.nodeId;
      if (nodeId) { setSelectedNodeId(nodeId); setInspectorOpen(true); }
    };
    window.addEventListener('aivory:edit-node', handler);
    return () => window.removeEventListener('aivory:edit-node', handler);
  }, []);

  // ── Connect handler ──────────────────────────────────────
  const onConnect = useCallback(
    (params: RFConnection) => {
      pushHistory(nodes, edges);
      setEdges((eds) => addEdge({
        ...params,
        animated: false,
        type: 'n8nAdaptive',
        markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'rgba(255,255,255,0.4)' },
      }, eds));
    },
    [setEdges, pushHistory, nodes, edges]
  );

  // ── Inject nodes from outside (Aivory generation) ──────────
  useEffect(() => {
    if (!onInjectNodes) return;
    onInjectNodes((newNodes: Node[], newEdges: Edge[]) => {
      pushHistory(nodes, edges);
      setNodes((nds) => {
        // Left-to-right like n8n: a column per step, branches fanned out
        // vertically. An existing flow keeps its place; the new one goes
        // below it, starting at the same left edge.
        const bottom = nds.reduce((m, n) => Math.max(m, n.position.y), -Infinity);
        const left = nds.reduce((m, n) => Math.min(m, n.position.x), Infinity);
        const origin = nds.length > 0 ? { x: left, y: bottom + 320 } : { x: 0, y: 0 };
        const subNodes = newEdges
          .filter((e) => e.type === 'aiSubConnection')
          .map((e) => ({ id: e.source, parent: e.target }));
        const placed = layoutLeftToRight(newNodes.map((n) => n.id), newEdges.map((e) => ({ source: e.source, target: e.target })), origin, subNodes);
        const positioned = newNodes.map((n) => ({
          ...n,
          position: placed.get(n.id) ?? n.position,
        })) as Node<WorkflowNodeData>[];
        return [...nds, ...rehydrate(positioned)];
      });
      setEdges((eds) => [...eds, ...normalizeEdges(newEdges)]);
      setIsEmpty(false);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onInjectNodes]);

  // ── Copilot bridge (Aivory Aether edits the open canvas) ──
  const liveRef = useRef<{ nodes: Node<WorkflowNodeData>[]; edges: Edge[]; raw: any }>({ nodes: [], edges: [], raw: null });
  useEffect(() => { liveRef.current = { nodes, edges, raw: rawWorkflow }; }, [nodes, edges, rawWorkflow]);
  const isActiveRef = useRef(isActive);
  const saveGraphRef = useRef<(n: Node<WorkflowNodeData>[], e: Edge[]) => Promise<boolean>>(async () => false);
  useEffect(() => {
    if (!onRegisterCopilotBridge) return;
    onRegisterCopilotBridge({
      snapshot: () => {
        const { nodes: n, edges: e, raw } = liveRef.current;
        const base = raw && Array.isArray(raw.nodes) ? raw : { name: fallbackTitle || 'Workflow', nodes: [], connections: {} };
        return { nodes: n, edges: e, n8n: reactFlowToN8n(n, e, base) };
      },
      replace: async (newNodes: Node[], newEdges: Edge[], opts?: { save?: boolean }) => {
        const { nodes: n, edges: e } = liveRef.current;
        pushHistory(n, e);
        const rehydrated = rehydrate(newNodes);
        const normalized = normalizeEdges(newEdges, rehydrated);
        setNodes(rehydrated);
        setEdges(normalized);
        setIsEmpty(newNodes.length === 0);
        if (!opts?.save || !isActiveRef.current) return null;
        return saveGraphRef.current(rehydrated as Node<WorkflowNodeData>[], normalized);
      },
    });
    return () => onRegisterCopilotBridge(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onRegisterCopilotBridge]);

  // ── Drag and drop support ────────────────────────────────
  const rfInstanceRef = useRef<ReactFlowInstance<Node<WorkflowNodeData>, Edge> | null>(null);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // Convert a drop event's screen coordinates to flow coordinates.
  // Falls back to coordinates relative to the drop container when the
  // ReactFlow instance isn't mounted yet (empty-canvas state).
  const dropPosition = useCallback((event: React.DragEvent) => {
    const instance = rfInstanceRef.current;
    if (instance) {
      return instance.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    }
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      // ── Standard node drop ──────────────────────────────
      const stdData = event.dataTransfer.getData('application/aivory-standard-node');
      if (stdData) {
        pushHistory(nodes, edges);
        try {
          const nodeDef = JSON.parse(stdData);
          const position = dropPosition(event);
          const newId = `std-${Date.now()}`;

          // Handle agent node type specially
          if (nodeDef.type === 'agent') {
            const newNode: Node<WorkflowNodeData> = {
              id: newId,
              type: 'standardNode',
              position,
              data: {
                label: nodeDef.label,
                category: 'agent',
                title: nodeDef.label,
                agentId: undefined,
                agentName: undefined,
                onConfigureAgent: () => {
                  setAgentConfigNodeId(newId);
                  setShowAgentConfigPanel(true);
                },
                onAddStep: () => {
                  setCopilotSourceStepId(newId);
                  setShowAddWithCopilotPanel(true);
                },
              } as any,
            };
            setNodes((nds) => [...nds, newNode]);
          } else {
            const n8nType = STANDARD_ICON_TO_N8N[nodeDef.icon];
            const newNode: Node<WorkflowNodeData> = {
              id: newId,
              type: 'standardNode',
              position,
              data: {
                label: nodeDef.label,
                icon: nodeDef.icon,
                category: nodeDef.category,
                title: nodeDef.label,
                ...(n8nType ? { rawN8n: { type: n8nType, parameters: {} } } : {}),
                onAddStep: () => {
                  setCopilotSourceStepId(newId);
                  setShowAddWithCopilotPanel(true);
                },
              } as any,
            };
            setNodes((nds) => [...nds, newNode]);
          }
          setIsEmpty(false);
        } catch (err) {
          console.error('[onDrop standard]', err);
        }
        return;
      }

      // ── Dynamic node drop ──────────────────────────────
      const nodeData = event.dataTransfer.getData('application/aivory-node');
      if (nodeData) {
        pushHistory(nodes, edges);
        try {
          const nodeDef = JSON.parse(nodeData);
          const position = dropPosition(event);
          const newId = `node-${Date.now()}`;
          const newNode: Node<WorkflowNodeData> = {
            id: newId,
            type: 'standardNode',
            position,
            data: {
              label: nodeDef.label,
              icon: nodeDef.type, // Use type as icon key for now
              category: nodeDef.category,
              title: nodeDef.label,
              description: nodeDef.description,
              color: nodeDef.color,
              // Palette defs carry the real n8n type — keep it so the node
              // gets a typed config (inspector forms + setup copilot).
              ...(typeof nodeDef.type === 'string' && nodeDef.type.includes('.')
                ? { rawN8n: { type: nodeDef.type, parameters: {} } }
                : {}),
              onAddStep: () => {
                setCopilotSourceStepId(newId);
                setShowAddWithCopilotPanel(true);
              },
            } as any,
          };
          setNodes((nds) => [...nds, newNode]);
          setIsEmpty(false);
        } catch (err) {
          console.error('[onDrop dynamic]', err);
        }
        return;
      }

      // ── App node drop ───────────────────────────────────
      const appData = event.dataTransfer.getData('application/aivory-app');
      if (!appData) return;

      pushHistory(nodes, edges);
      try {
        const app = JSON.parse(appData);
        const position = dropPosition(event);

        // Extract app name - handle both direct name and nested structure
        const appName = app.name || app.title || 'App';
        const appIcon = app.icon || '';
        const iconPath = app.iconPath || '';
        const appId = app.id || `app-${Date.now()}`;

        // FIXED: Capture node ID at creation time to use in callbacks
        const nodeId = `app-${Date.now()}`;

        // Create new app node with workflow builder
        const newNode: Node<WorkflowNodeData> = {
          id: nodeId,
          type: 'appNode',
          position,
          data: {
            title: appName,
            label: appName,
            category: 'app',
            appName: appName,
            appIcon: appIcon,
            iconPath: iconPath,
            appId: appId,
            action: undefined,
            connectionId: undefined,
            connectionName: undefined,
            onAddStep: () => {
              setCopilotSourceStepId(nodeId);
              setShowAddWithCopilotPanel(true);
            },
            onExplainPath: () => {
              const step: WorkflowStep = {
                id: nodeId,
                appId: appId,
                actionId: '',
                connectionId: '',
                inputs: {},
                position: { x: 0, y: 0 },
                type: 'action',
              };
              setExplainTargetStep(step);
              setShowExplainModal(true);
            },
          } as any,
        };

        setNodes((nds) => [...nds, newNode]);
        setIsEmpty(false);
      } catch (err) {
        console.error('[onDrop]', err);
      }
    },
    [setNodes, nodes, edges, pushHistory, dropPosition]
  );

  // ── Fetch workflow ───────────────────────────────────────
  const applyFallbackSteps = useCallback((steps: NonNullable<Props['fallbackSteps']>) => {
    if (steps.length > 0) {
      // Steps arriving here (e.g. from the blueprint page's "Buat" button)
      // carry only free-text action/tool/output — go through the SAME
      // convertToN8nWorkflow()/n8nToReactFlow() pipeline the Aivory Copilot
      // tab uses (see stepsToTypedReactFlow above) so a workflow deployed
      // from the blueprint page ends up with the identical real n8n node
      // types (including AI Agent + Chat Model expansion and a proper
      // trigger node) instead of a bespoke, weaker mapping that silently
      // fell back to "Edit Fields" (n8n-nodes-base.set) for every node.
      const { nodes: rfNodes, edges: rfEdges } = stepsToTypedReactFlow(
        steps,
        fallbackTrigger || 'Manual or scheduled start',
        fallbackTitle || 'Workflow',
        fallbackSkipAutoLimit
      );
      setNodes(rehydrate(rfNodes));
      setEdges(normalizeEdges(rfEdges, rfNodes));
      setIsEmpty(false);
    } else {
      setIsEmpty(true);
    }
    setSyncState('idle');
  }, [setNodes, setEdges, rehydrate, fallbackTrigger, fallbackTitle, fallbackSkipAutoLimit]);

  useEffect(() => {
    if (!isActive) {
      // ── Load order: backend → localStorage → fallbackSteps ──
      let cancelled = false;
      const loadLocal = () => {
        const persisted = loadCanvasState(workflowId);
        if (persisted && persisted.nodes.length > 0) {
          setNodes(rehydrate(persisted.nodes) as Node<WorkflowNodeData>[]);
          setEdges(normalizeEdges(persisted.edges, persisted.nodes));
          setIsEmpty(false);
          setSyncState('idle');
          return true;
        }
        return false;
      };

      // Optimistic: show localStorage immediately while backend loads
      loadLocal();

      fetchCanvasState(workflowId).then((remote) => {
        if (cancelled) return;
        if (remote && remote.nodes.length > 0) {
          // 2026-08-25 anti-flicker: the optimistic localStorage render and
          // the backend response are usually IDENTICAL — replacing the node
          // arrays anyway remounted every node (visual "glitching" reported
          // on the Workflows tab). Skip the swap when content is unchanged.
          const sameAsLocal = (() => {
            const persisted = loadCanvasState(workflowId);
            if (!persisted) return false;
            try {
              return JSON.stringify(persisted.nodes) === JSON.stringify(remote.nodes)
                && JSON.stringify(persisted.edges) === JSON.stringify(remote.edges);
            } catch { return false }
          })();
          if (sameAsLocal) { setSyncState('idle'); return; }
          setNodes(rehydrate(remote.nodes) as Node<WorkflowNodeData>[]);
          setEdges(normalizeEdges(remote.edges, remote.nodes));
          setIsEmpty(false);
          setSyncState('idle');
          return;
        }
        // Backend had nothing — fall through to fallbackSteps if localStorage also empty
        if (!loadLocal()) {
          const steps = Array.isArray(fallbackSteps) ? fallbackSteps : [];
          applyFallbackSteps(steps);
        }
      }).catch(() => {
        if (cancelled) return;
        if (!loadLocal()) {
          const steps = Array.isArray(fallbackSteps) ? fallbackSteps : [];
          applyFallbackSteps(steps);
        }
      });

      return () => { cancelled = true; };
    }

    const fetchId = n8nWorkflowId || workflowId;
    if (!fetchId) return;
    let cancelled = false;

    const load = async () => {
      setSyncState('loading');
      setErrorMsg(null);
      try {
        const res = await authedFetch(asset(`/api/n8n/workflow/${fetchId}${instanceQuery}`));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const wf = await res.json();
        if (cancelled) return;
        setRawWorkflow(wf);
        if (!wf.nodes || wf.nodes.length === 0) {
          setNodes([]); setEdges([]); setIsEmpty(true); setSyncState('idle'); return;
        }
        // 2026-08-25: self-heal trigger-less workflows. n8n rejects them at
        // activation ("No node to start the workflow from could be found" —
        // 15 hits in 24h on prod) and the canvas rendered them as a blank
        // grid. If the loaded graph has no trigger node, inject a Manual
        // Trigger upstream so the workflow is startable and visible instead
        // of silently broken.
        const hasTrigger = wf.nodes.some((n: any) =>
          typeof n?.type === 'string' && /trigger|webhook|n8n-nodes-base\.(cron|start|interval)$/i.test(n.type));
        if (!hasTrigger) {
          console.warn('[WorkflowCanvas] workflow has no trigger node — injecting Manual Trigger', fetchId);
          wf.nodes = [
            { id: `trigger-heal-${Date.now()}`, name: 'Manual Trigger', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [250, 300], parameters: {} },
            ...wf.nodes,
          ];
          const first = wf.nodes[1];
          wf.connections = {
            ...wf.connections,
            [wf.nodes[0].name]: { main: [[{ node: first?.name, type: 'main', index: 0 }]] },
          };
        }
        const { nodes: rfNodes, edges: rfEdges } = n8nToReactFlow(wf);
        setNodes(rehydrate(rfNodes) as any); setEdges(normalizeEdges(rfEdges, rfNodes)); setIsEmpty(false); setSyncState('idle');
      } catch (err: any) {
        if (!cancelled) { setErrorMsg(err?.message ?? 'Failed to load workflow'); setSyncState('error'); }
      }
    };
    load();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, n8nWorkflowId, workflowId, n8nInstanceHint, JSON.stringify(fallbackSteps)]);

  // ── Save to n8n ──────────────────────────────────────────
  // Saves an explicit graph (not the React state) so a caller that has just
  // replaced the canvas — Aether's "Update & save" — can persist it without
  // waiting for a re-render. Returns whether n8n accepted it.
  const saveGraph = useCallback(async (saveNodes: Node<WorkflowNodeData>[], saveEdges: Edge[]): Promise<boolean> => {
    if (!rawWorkflow || !isActive) return false;
    const saveId = n8nWorkflowId || workflowId;
    setSyncState('saving'); setErrorMsg(null);
    try {
      const payload = reactFlowToN8n(saveNodes, saveEdges, rawWorkflow);
      // 2026-08-25: never ship a trigger-less workflow to n8n — activation
      // fails with "No node to start the workflow from could be found" and
      // the retry loop that followed produced duplicate workflows on prod.
      if (!payload.nodes?.some((n: any) => typeof n?.type === 'string' && /trigger|webhook|n8n-nodes-base\.(cron|start|interval)$/i.test(n.type))) {
        const triggerNode = {
          id: `trigger-save-${Date.now()}`,
          name: 'Manual Trigger',
          type: 'n8n-nodes-base.manualTrigger',
          typeVersion: 1,
          position: [250, 300] as [number, number],
          parameters: {},
        };
        const first = payload.nodes?.[0];
        payload.nodes = [triggerNode, ...(payload.nodes ?? [])];
        if (first?.name) {
          payload.connections = {
            ...payload.connections,
            [triggerNode.name]: { main: [[{ node: first.name, type: 'main', index: 0 }]] },
          };
        }
        console.warn('[WorkflowCanvas] save payload had no trigger — prepended Manual Trigger', saveId);
      }
      const res = await authedFetch(asset(`/api/n8n/workflow/${saveId}${instanceQuery}`), {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.message || body?.error || `HTTP ${res.status}`);
      }
      const updated = await res.json();
      setRawWorkflow(updated); setSyncState('saved');
      setTimeout(() => setSyncState('idle'), 1500);
      return true;
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Save failed'); setSyncState('error');
      return false;
    }
  }, [rawWorkflow, workflowId, isActive, n8nWorkflowId, instanceQuery]);

  const handleSave = useCallback(async () => { await saveGraph(nodes, edges); }, [saveGraph, nodes, edges]);
  useEffect(() => { saveGraphRef.current = saveGraph; isActiveRef.current = isActive; }, [saveGraph, isActive]);

  const handleInspectorChange = useCallback(
    (nodeId: string, updates: Partial<WorkflowNodeData>) => {
      pushHistory(nodes, edges);
      setNodes((nds) => nds.map((n) => n.id === nodeId ? { ...n, data: { ...n.data, ...updates } } : n));
    },
    [setNodes, pushHistory, nodes, edges]
  );

  const handleInspectorDelete = useCallback(
    (nodeId: string) => {
      pushHistory(nodes, edges);
      setNodes((nds) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
      setSelectedNodeId(null);
      setInspectorOpen(false);
    },
    [setNodes, setEdges, pushHistory, nodes, edges]
  );

  const loadExecutions = useCallback(async () => {
    const fetchId = n8nWorkflowId || workflowId;
    setExecLoading(true); setExecError(null);
    try {
      const res = await authedFetch(asset(`/api/n8n/workflow/${fetchId}/executions?limit=20${n8nInstanceHint === 'aivory' ? '&instance=aivory' : ''}`));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setExecutions(data.data || []);
    } catch (err: any) {
      setExecError(err?.message ?? 'Failed to load executions');
    } finally {
      setExecLoading(false);
    }
  }, [n8nWorkflowId, workflowId, n8nInstanceHint]);

  // Fixture capture — grabs this execution's full input/output data via the
  // user's own n8n instance and stores it as a named regression fixture
  // (dashboard.workflow_fixtures). Uses Aivory's own workflowId (the fixture
  // is scoped to the Aivory workflow record, not the n8n one).
  const handleCaptureFixture = useCallback(async (execId: string) => {
    const name = window.prompt('Name this fixture (e.g. "happy path", "rate-limit error"):');
    if (!name) return;
    setCapturingExecId(execId);
    try {
      const res = await authedFetch(asset(`/api/workflows/${workflowId}/fixtures`), {
        method: 'POST',
        body: JSON.stringify({ executionId: execId, name, instance: n8nInstanceHint }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || `HTTP ${res.status}`);
      }
      window.alert(`Fixture "${name}" captured.`);
    } catch (err: any) {
      window.alert(`Failed to capture fixture: ${err?.message ?? 'unknown error'}`);
    } finally {
      setCapturingExecId(null);
    }
  }, [workflowId, n8nInstanceHint]);

  // Regression compare — diffs this execution's run data against the newest
  // captured fixture for this workflow. This is a LIVE re-run comparison, not
  // true offline replay against pinned data (that's a separate, VPS-side
  // capability) — worded that way in the result so it isn't confused with it.
  const handleCompareFixture = useCallback(async (execId: string) => {
    setComparingExecId(execId);
    try {
      const res = await authedFetch(asset(`/api/workflows/${workflowId}/fixtures/compare`), {
        method: 'POST',
        body: JSON.stringify({ executionId: execId, instance: n8nInstanceHint }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
      const entries = (body.entries || []) as { nodeName: string; matched: boolean; detail: string }[];
      const lines = entries.map(e => `${e.matched ? '✓' : '✗'} ${e.nodeName} — ${e.detail}`);
      window.alert(`Compared to fixture "${body.fixtureName}" (live re-run, not offline replay):\n\n${lines.join('\n') || 'No nodes to compare.'}`);
    } catch (err: any) {
      window.alert(`Failed to compare fixture: ${err?.message ?? 'unknown error'}`);
    } finally {
      setComparingExecId(null);
    }
  }, [workflowId, n8nInstanceHint]);

  // True offline replay for this ALREADY-DEPLOYED workflow — pins the newest
  // fixture's data onto the real n8n workflow definition. Unlike Stage 15/C4
  // (bridge-only, for copilot-generated drafts under sandbox test), there is
  // no way to also trigger the run ourselves — n8n's public API has no
  // API-key-authenticated "run now" endpoint, confirmed against a live
  // instance. The user must trigger it (its real webhook/schedule, or
  // manually in n8n's editor) and come back to clear the pin afterward.
  const handleReplayFixture = useCallback(async (execId: string) => {
    const fetchId = n8nWorkflowId || workflowId;
    setReplayingExecId(execId);
    try {
      const res = await authedFetch(asset(`/api/workflows/${workflowId}/fixtures/replay`), {
        method: 'POST',
        body: JSON.stringify({ n8nWorkflowId: fetchId, executionId: execId, instance: n8nInstanceHint }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
      setPinnedFixtureName(body.fixtureName ?? 'fixture');
      const nodes = (body.pinnedNodes || []).join(', ') || 'none';
      const trigger = body.webhookUrl
        ? `Trigger it via its webhook: ${body.webhookUrl}`
        : 'Trigger it manually inside n8n\'s editor, or wait for its next real trigger.';
      window.alert(
        `Fixture "${body.fixtureName}" pinned to nodes: ${nodes}.\n\n${trigger}\n\n` +
        `This affects the LIVE workflow until cleared — click "Clear pin" when you're done.`
      );
    } catch (err: any) {
      window.alert(`Failed to pin fixture: ${err?.message ?? 'unknown error'}`);
    } finally {
      setReplayingExecId(null);
    }
  }, [n8nWorkflowId, workflowId, n8nInstanceHint]);

  const handleClearReplayPin = useCallback(async () => {
    const fetchId = n8nWorkflowId || workflowId;
    setReplayingExecId('__clearing__');
    try {
      const res = await authedFetch(asset(`/api/workflows/${workflowId}/fixtures/replay/clear`), {
        method: 'POST',
        body: JSON.stringify({ n8nWorkflowId: fetchId, instance: n8nInstanceHint }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
      setPinnedFixtureName(null);
    } catch (err: any) {
      window.alert(`Failed to clear pin: ${err?.message ?? 'unknown error'}`);
    } finally {
      setReplayingExecId(null);
    }
  }, [n8nWorkflowId, workflowId, n8nInstanceHint]);

  const nodeTypes = useMemo(() => ({
    standardNode:  WorkflowNode as any,
    appNode:       WorkflowNode as any,
    agentNode:     WorkflowNode as any,
    workflowStep:  WorkflowNode as any,
    triggerNode:   WorkflowNode as any,
    agent:         WorkflowNode as any,
    // Legacy fallbacks
    appNodeLegacy: AppNode as any,
    standardNodeLegacy: StandardNode as any,
  }), []);
  const defaultEdgeOptions = useMemo(() => ({
    type: 'n8nAdaptive' as const,
    animated: false,
    markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'rgba(255,255,255,0.4)' },
  }), []);
  const edgeTypes = useMemo(() => ({
    n8nAdaptive: N8NAdaptiveEdge,
    // Legacy type fallbacks — all route through N8NAdaptiveEdge
    curved: N8NAdaptiveEdge,
    angular: N8NAdaptiveEdge,
    default: N8NAdaptiveEdge,
    smoothstep: N8NAdaptiveEdge,
    straight: N8NAdaptiveEdge,
    step: N8NAdaptiveEdge,
    simplebezier: N8NAdaptiveEdge,
    // LangChain sub-node connections (Chat Model/Memory/Tool -> Agent) —
    // dashed, arrowless, not part of the main step flow.
    aiSubConnection: AiSubConnectionEdge,
  }), []);
  const selectedNode = useMemo(() => nodes.find((n) => n.id === selectedNodeId) ?? null, [nodes, selectedNodeId]);

  // ── Auto-save canvas to localStorage for non-n8n workflows ──
  useCanvasAutosave(workflowId, nodes, edges, !isActive);

  const syncLabel =
    syncState === 'loading' ? 'Loading…' :
    syncState === 'saving'  ? 'Saving…' :
    syncState === 'saved'   ? 'Saved' :
    syncState === 'error'   ? `Error: ${errorMsg}` : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%' }}>
      {/* ── Inner canvas header bar ── */}
      <div style={innerHeaderStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
          {/* Sync status */}
          {syncLabel && (
            <span style={{ fontSize: 11, color: syncState === 'error' ? '#f87171' : syncState === 'saved' ? '#9cc7d6' : '#5a5a58', whiteSpace: 'nowrap' }}>
              {syncLabel}
            </span>
          )}
          {/* Mode pill — neutral, not high-contrast */}
          {!isActive && (
            <span style={{
              fontSize: 10.5, fontWeight: 600, padding: '4px 10px', borderRadius: 999,
              background: 'linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.025))', color: 'rgba(255,255,255,0.7)',
              border: '1px solid rgba(255,255,255,0.12)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)', letterSpacing: '0.2px', whiteSpace: 'nowrap',
            }}>
              Preview
            </span>
          )}
          {/* Tab pills — iOS Liquid Glass sliding segmented control */}
          <div
            role="tablist"
            aria-label="Workflow view"
            style={{
              position: 'relative',
              display: 'inline-grid',
              gridTemplateColumns: '1fr 1fr',
              alignItems: 'center',
              marginLeft: 4,
              padding: 3,
              borderRadius: 999,
              border: '1px solid rgba(255,255,255,0.14)',
              background: 'rgba(255,255,255,0.055)',
              backdropFilter: 'blur(20px) saturate(180%)',
              WebkitBackdropFilter: 'blur(20px) saturate(180%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12), inset 0 -1px 0 rgba(0,0,0,0.28), 0 4px 16px rgba(0,0,0,0.28)',
            }}
          >
            <span
              aria-hidden
              style={{
                pointerEvents: 'none',
                position: 'absolute',
                top: 3,
                bottom: 3,
                left: 3,
                width: 'calc(50% - 3px)',
                borderRadius: 999,
                border: '1px solid rgba(255,255,255,0.28)',
                background: 'linear-gradient(180deg, rgba(255,255,255,0.24) 0%, rgba(255,255,255,0.10) 58%, rgba(255,255,255,0.16) 100%)',
                backdropFilter: 'blur(16px) saturate(180%)',
                WebkitBackdropFilter: 'blur(16px) saturate(180%)',
                boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.45), inset 0 -1px 2px rgba(0,0,0,0.22), 0 2px 10px rgba(0,0,0,0.34)',
                transform: activeTab === 'executions' ? 'translateX(100%)' : 'translateX(0)',
                transition: 'transform 0.3s cubic-bezier(0.32, 0.72, 0, 1)',
              }}
            />
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'canvas'}
              onClick={() => setActiveTab('canvas')}
              style={{
                position: 'relative',
                zIndex: 1,
                border: 'none',
                background: 'transparent',
                borderRadius: 999,
                padding: '5px 14px',
                fontSize: 12,
                fontWeight: 600,
                cursor: activeTab === 'canvas' ? 'default' : 'pointer',
                color: activeTab === 'canvas' ? '#ffffff' : 'rgba(255,255,255,0.58)',
                whiteSpace: 'nowrap',
                transition: 'color 0.2s ease',
              }}
            >
              Canvas
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'executions'}
              onClick={() => { if (!isActive) return; setActiveTab('executions'); if (!executions.length) loadExecutions(); }}
              title={!isActive ? 'Available after activation' : undefined}
              style={{
                position: 'relative',
                zIndex: 1,
                border: 'none',
                background: 'transparent',
                borderRadius: 999,
                padding: '5px 14px',
                fontSize: 12,
                fontWeight: 600,
                opacity: !isActive ? 0.45 : 1,
                cursor: !isActive ? 'not-allowed' : (activeTab === 'executions' ? 'default' : 'pointer'),
                color: activeTab === 'executions' ? '#ffffff' : 'rgba(255,255,255,0.58)',
                whiteSpace: 'nowrap',
                transition: 'color 0.2s ease',
              }}
            >
              Execution Logs
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {isActive && (
            <>
              <button
                type="button"
                onClick={() => {
                  const workflowData: SavedWorkflow = {
                    workflow_id: workflowId,
                    title: 'Workflow',
                    trigger: 'Manual',
                    steps: nodes.map((n, i) => ({
                      step: i + 1,
                      action: n.data?.title || `Step ${i + 1}`,
                      tool: n.data?.subtitle || '',
                      output: n.data?.description || '',
                    })),
                    integrations: [],
                    status: 'draft',
                    source: 'n8n',
                    company_name: '',
                    created_at: new Date().toISOString(),
                    estimated_time: '0',
                    automation_percentage: '0',
                  }
                  setCurrentWorkflow(workflowData)
                  setShowWorkflowCopilotModal(true)
                }}
                disabled={copilotLoading || isEmpty}
                style={{
                  borderRadius: 7, background: 'var(--bg-elevated)', padding: '5px 14px',
                  fontSize: 11, fontWeight: 600, color: '#9cc7d6',
                  border: '1px solid #52525b', cursor: copilotLoading || isEmpty ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                  opacity: (copilotLoading || isEmpty) ? 0.5 : 1,
                  transition: 'all 0.15s',
                }}
                title={isEmpty ? 'Add steps to refine workflow' : 'Refine workflow with Aivory'}
              >
                Refine with Aivory
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={syncState === 'saving' || syncState === 'loading'}
                style={{
                  borderRadius: 7, background: 'var(--bg-elevated)', padding: '5px 14px',
                  fontSize: 11, fontWeight: 600, color: '#9cc7d6',
                  border: '1px solid #52525b', cursor: 'pointer', fontFamily: 'inherit',
                  opacity: (syncState === 'saving' || syncState === 'loading') ? 0.5 : 1,
                  transition: 'all 0.15s',
                }}
              >
                Save changes
              </button>
            </>
          )}
        </div>
      </div>

      {/* ── Body ── */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {/* Canvas */}
        <div style={{
          flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative',
          background: [
            'radial-gradient(ellipse 70% 60% at 20% 10%, rgb(from var(--color-accent) r g b / 0.035) 0%, transparent 55%)',
            'radial-gradient(ellipse 60% 50% at 90% 90%, rgba(156, 199, 214,0.03) 0%, transparent 55%)',
          ].join(', '),
        }}>
          {/* ── Inspector toggle button — right edge ── */}
          <button
            type="button"
            onClick={() => setInspectorOpen((prev) => !prev)}
            title={inspectorOpen ? 'Close panel' : 'Open panel'}
            aria-label={inspectorOpen ? 'Close inspector panel' : 'Open inspector panel'}
            style={{
              position: 'absolute',
              right: 0,
              top: '50%',
              transform: 'translateY(-50%)',
              zIndex: 10,
              width: 20,
              height: 48,
              background: 'var(--surface-secondary, var(--bg-main))',
              border: '1px solid var(--border-subtle, rgba(255,255,255,0.07))',
              borderRight: 'none',
              borderRadius: '6px 0 0 6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: 'var(--text-secondary, #a8a6a2)',
              transition: 'background 0.15s ease, color 0.15s ease',
              padding: 0,
              fontFamily: 'inherit',
              fontSize: 14,
              lineHeight: 1,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--surface-tertiary, #262520)';
              e.currentTarget.style.color = 'var(--text-primary, #e8e6e3)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'var(--surface-secondary, var(--bg-main))';
              e.currentTarget.style.color = 'var(--text-secondary, #a8a6a2)';
            }}
          >
            {inspectorOpen ? '›' : '‹'}
          </button>
          {activeTab === 'canvas' ? (
            <div style={{ position: 'absolute', inset: 0 }} onDragOver={onDragOver} onDrop={onDrop}>
              {syncState === 'loading' ? (
                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: 13, color: '#a1a1aa' }}>Loading workflow…</span>
                </div>
              ) : syncState === 'error' ? (
                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{
                    textAlign: 'center', padding: '28px 32px', borderRadius: 16, maxWidth: 360,
                    background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(248,113,113,0.15)',
                    boxShadow: '0 16px 40px rgba(0,0,0,0.3)',
                  }}>
                    <p style={{ fontSize: 13, color: '#f2a2a2', marginBottom: 8, lineHeight: 1.5 }}>
                      {errorMsg?.includes('502') || errorMsg?.includes('404')
                        ? 'Workflow graph not available in preview mode'
                        : errorMsg}
                    </p>
                    {!errorMsg?.includes('502') && !errorMsg?.includes('404') && (
                      <button onClick={() => window.location.reload()} style={{ fontSize: 11, color: '#a1a1aa', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              ) : isEmpty ? (
                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{
                    textAlign: 'center', padding: '32px 40px', borderRadius: 16,
                    background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)',
                    boxShadow: '0 16px 40px rgba(0,0,0,0.25)',
                  }}>
                    <p style={{ fontSize: 13, color: '#c8c6c2', marginBottom: 4, fontWeight: 500 }}>This workflow has no steps yet</p>
                    <p style={{ fontSize: 11.5, color: '#8b8985' }}>Drag nodes from the side panel onto the canvas to get started.</p>
                  </div>
                </div>
              ) : (
                <ReactFlow
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  defaultEdgeOptions={defaultEdgeOptions}
                  nodes={nodes}
                  edges={edges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onConnect={onConnect}
                  nodesConnectable
                  deleteKeyCode={['Delete', 'Backspace']}
                  onNodesDelete={() => pushHistory(nodes, edges)}
                  onEdgesDelete={() => pushHistory(nodes, edges)}
                  onNodeDragStart={() => pushHistory(nodes, edges)}
                  onNodeClick={(_, node) => {
                    // Single click: select only, do NOT open inspector
                  }}
                  onNodeDoubleClick={(_, node) => {
                    setSelectedNodeId(node.id);
                    setInspectorOpen(true);
                  }}
                  onPaneClick={() => { setSelectedNodeId(null); setInspectorOpen(false); }}
                  onInit={(instance) => { rfInstanceRef.current = instance; }}
                  connectionLineType={ConnectionLineType.Bezier}
                  // xyflow's default (20px) is tuned for one handle per side.
                  // Multi-output nodes (If/Switch) now render several source
                  // handles stacked ~15-25px apart (see WorkflowNode.tsx), so
                  // the default radius let a drag "magnetically" snap to the
                  // wrong branch. A tighter radius keeps snapping helpful
                  // without bridging between adjacent branch handles.
                  connectionRadius={8}
                  proOptions={{ hideAttribution: true }}
                  fitView
                  fitViewOptions={{ maxZoom: 1, padding: 0.2 }}
                  // xyflow's default minZoom (0.5) cuts off a 10+ step flow; allow a long
                  // zoom-out like n8n so the whole workflow can be seen at once.
                  minZoom={0.05}
                  maxZoom={2}
                >
                  <Background color="rgba(255,255,255,0.08)" gap={24} size={1} />
                  <Controls />
                  <MiniMap
                    pannable
                    zoomable
                    style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 8 }}
                    maskColor="rgba(0,0,0,0.4)"
                    nodeColor="rgba(255,255,255,0.08)"
                  />
                </ReactFlow>
              )}
            </div>
          ) : (
            <div style={{ height: '100%', overflowY: 'auto', padding: 16 }}>
              {execLoading ? (
                <p style={{ fontSize: 13, color: '#a1a1aa' }}>Loading executions…</p>
              ) : execError ? (
                <p style={{ fontSize: 13, color: '#f87171' }}>{execError}</p>
              ) : executions.length === 0 ? (
                <p style={{ fontSize: 13, color: '#a1a1aa' }}>No executions found.</p>
              ) : (
                <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                      {['ID', 'Status', 'Started', 'Stopped', ''].map(h => (
                        <th key={h} style={{ padding: '6px 12px', textAlign: 'left', color: '#5a5a58', fontWeight: 600, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {executions.map((exec: any) => (
                      <tr key={exec.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                        <td style={{ padding: '7px 12px', fontFamily: 'monospace', fontSize: 11, color: '#a1a1aa' }}>{exec.id}</td>
                        <td style={{ padding: '7px 12px' }}>
                          <span style={{
                            display: 'inline-block', borderRadius: 5, padding: '2px 8px', fontSize: 10, fontWeight: 600,
                            background: exec.status === 'success' ? 'var(--bg-elevated)' : exec.status === 'error' ? 'rgba(248,113,113,0.1)' : 'rgba(251,191,36,0.1)',
                            color: exec.status === 'success' ? '#9cc7d6' : exec.status === 'error' ? '#f87171' : '#fbbf24',
                            border: `1px solid ${exec.status === 'success' ? '#52525b' : exec.status === 'error' ? 'rgba(248,113,113,0.2)' : 'rgba(251,191,36,0.2)'}`,
                          }}>
                            {exec.status}
                          </span>
                        </td>
                        <td style={{ padding: '7px 12px', fontSize: 11, color: '#a1a1aa' }}>{new Date(exec.startedAt || exec.startTime).toLocaleString()}</td>
                        <td style={{ padding: '7px 12px', fontSize: 11, color: '#a1a1aa' }}>{exec.stoppedAt || exec.endTime ? new Date(exec.stoppedAt || exec.endTime).toLocaleString() : '—'}</td>
                        <td style={{ padding: '7px 12px', display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            onClick={() => handleCaptureFixture(String(exec.id))}
                            disabled={capturingExecId === String(exec.id)}
                            style={{
                              background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 6,
                              color: '#a1a1aa', fontSize: 10, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit',
                            }}
                          >
                            {capturingExecId === String(exec.id) ? 'Saving…' : 'Save as fixture'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCompareFixture(String(exec.id))}
                            disabled={comparingExecId === String(exec.id)}
                            style={{
                              background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 6,
                              color: '#a1a1aa', fontSize: 10, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit',
                            }}
                          >
                            {comparingExecId === String(exec.id) ? 'Comparing…' : 'Compare to latest fixture'}
                          </button>
                          {pinnedFixtureName ? (
                            <button
                              type="button"
                              onClick={handleClearReplayPin}
                              disabled={replayingExecId === '__clearing__'}
                              title={`"${pinnedFixtureName}" is pinned to this workflow`}
                              style={{
                                background: 'rgba(251,191,36,0.1)', border: '1px solid rgba(251,191,36,0.2)', borderRadius: 6,
                                color: '#fbbf24', fontSize: 10, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit',
                              }}
                            >
                              {replayingExecId === '__clearing__' ? 'Clearing…' : 'Clear pin'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleReplayFixture(String(exec.id))}
                              disabled={replayingExecId === String(exec.id)}
                              style={{
                                background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 6,
                                color: '#a1a1aa', fontSize: 10, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit',
                              }}
                            >
                              {replayingExecId === String(exec.id) ? 'Pinning…' : 'Replay against fixture'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>

      </div>

      {/* ── Node Inspector Panel ── */}
      {inspectorOpen && (
        <NodeInspectorPanel
          selectedNode={selectedNode}
          nodes={nodes}
          onSelectNode={(id) => setSelectedNodeId(id)}
          onChange={handleInspectorChange}
          onDelete={handleInspectorDelete}
          onClose={() => { setSelectedNodeId(null); setInspectorOpen(false); }}
        />
      )}

      {/* ── Aivory Modals ── */}
      {showWorkflowCopilotModal && currentWorkflow && (
        <WorkflowCopilotRefineModal
          workflow={currentWorkflow}
          onClose={() => setShowWorkflowCopilotModal(false)}
          onApply={(updatedWorkflow) => {
            // Same typed pipeline as the blueprint import and the Aivory
            // Copilot tab (see stepsToTypedReactFlow above) — this modal used
            // to build nodes with only a display icon and no rawN8n, which
            // deployed as "Edit Fields" for every step regardless of intent.
            const { nodes: updatedNodes, edges: updatedEdges } = stepsToTypedReactFlow(
              updatedWorkflow.steps,
              updatedWorkflow.trigger || 'Manual or scheduled start',
              updatedWorkflow.title || 'Workflow'
            )
            setNodes(rehydrate(updatedNodes))
            setEdges(normalizeEdges(updatedEdges, updatedNodes))
            setShowWorkflowCopilotModal(false)
          }}
        />
      )}

      {/* ── Aivory Node Copilot Panel ── */}
      {showAddWithCopilotPanel && copilotSourceStepId && nodes.find(n => n.id === copilotSourceStepId) && (
        <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.4)' }} onClick={() => setShowAddWithCopilotPanel(false)} />
          <div style={{ position: 'relative', zIndex: 1001 }}>
            <AddWithCopilotPanel
              workflow={rawWorkflow}
              sourceNode={nodes.find(n => n.id === copilotSourceStepId)!}
              onApplyConfig={(config) => {
                handleInspectorChange(copilotSourceStepId, { config });
              }}
              onOpenInspector={() => {
                setShowAddWithCopilotPanel(false);
                setSelectedNodeId(copilotSourceStepId);
                setInspectorOpen(true);
              }}
              onApply={(result) => {
                // Add new steps and edges to canvas
                const sourcePos = nodes.find((n) => n.id === copilotSourceStepId)!.position;
                const newSteps = result.newSteps.map((step, i) => ({
                  id: `${copilotSourceStepId}-ext-${i}`,
                  type: 'appNode' as const,
                  position: { x: sourcePos.x + (i + 1) * COLUMN_WIDTH, y: sourcePos.y },
                  data: {
                    title: step.actionId,
                    category: 'app' as const,
                    appName: step.appId,
                    appIcon: '',
                    appId: step.appId,
                    action: step.actionId,
                    connectionId: step.connectionId,
                    connectionName: step.connectionId,
                    onAddStep: () => {
                      setCopilotSourceStepId(`${copilotSourceStepId}-ext-${i}`);
                      setShowAddWithCopilotPanel(true);
                    },
                  } as any,
                }));
                const newEdges = result.newEdges.map((edge, i) => ({
                  id: `e-${edge.from}-${edge.to}`,
                  source: edge.from,
                  target: edge.to,
                  animated: false,
                  type: 'n8nAdaptive' as const,
                  markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'rgba(255,255,255,0.4)' },
                }));
                setNodes((nds) => [...nds, ...newSteps]);
                setEdges((eds) => [...eds, ...normalizeEdges(newEdges, newSteps)]);
                setShowAddWithCopilotPanel(false);
              }}
              onCancel={() => setShowAddWithCopilotPanel(false)}
              onManualAdd={() => {
                // TODO: Open manual step addition UI
                setShowAddWithCopilotPanel(false);
              }}
            />
          </div>
        </div>
      )}

      {/* ── Explain Path Modal ── */}
      {showExplainModal && explainTargetStep && rawWorkflow && (
        <ExplainPathModal
          workflow={rawWorkflow as AivoryWorkflowSpec}
          targetStep={explainTargetStep}
          onClose={() => {
            setShowExplainModal(false);
            setExplainTargetStep(null);
          }}
        />
      )}

      {/* ── Agent Config Panel ── */}
      {showAgentConfigPanel && agentConfigNodeId && (
        <AgentConfigPanel
          nodeId={agentConfigNodeId}
          agentId={nodes.find(n => n.id === agentConfigNodeId)?.data?.agentId}
          agentName={nodes.find(n => n.id === agentConfigNodeId)?.data?.agentName}
          onSave={(agentId, agentName) => {
            setNodes((nds) =>
              nds.map((n) =>
                n.id === agentConfigNodeId
                  ? {
                      ...n,
                      data: {
                        ...n.data,
                        agentId,
                        agentName,
                      },
                    }
                  : n
              )
            );
            setShowAgentConfigPanel(false);
            setAgentConfigNodeId(null);
          }}
          onClose={() => {
            setShowAgentConfigPanel(false);
            setAgentConfigNodeId(null);
          }}
        />
      )}
    </div>
  );
}
