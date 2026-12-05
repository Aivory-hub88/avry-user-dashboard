/**
 * TypeScript interfaces for the Aivory Dashboard
 */

export interface DiagnosticStatus {
  status: 'not_started' | 'in_progress' | 'completed'
  score?: number
  date?: string
  category?: string
}

export interface BlueprintStatus {
  status: 'none' | 'draft' | 'active'
  name?: string
  version?: string
  createdAt?: string
}

export interface WorkflowStatus {
  active: number
  total: number
  lastExecution?: string
}

export interface ActivityEvent {
  id: string
  type: 'diagnostic' | 'blueprint' | 'workflow' | 'execution'
  message: string
  timestamp: string
  metadata?: Record<string, any>
}

export interface DashboardData {
  diagnostic: DiagnosticStatus
  blueprint: BlueprintStatus
  workflows: WorkflowStatus
  recentActivity: ActivityEvent[]
}

export interface User {
  id: string
  email: string
  /**
   * Canonical subscription tiers plus the pre-rebrand aliases still found
   * on older rows. The previous union named 'builder' and 'operator',
   * which are not tiers this product has ever granted or charged for —
   * they appeared only in this type and in the wallet page's placeholder
   * usage data.
   */
  tier:
    | 'free'
    | 'snapshot'
    | 'blueprint'
    | 'operational'
    | 'business'
    | 'enterprise'
    | 'foundation'
    | 'pro'
  credits: number
}
