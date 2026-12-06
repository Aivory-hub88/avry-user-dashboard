'use client'

import ChatDiagnostic from '@/components/diagnostics/chat/ChatDiagnostic'
import DiagnosticErrorBoundary from '@/components/diagnostics/DiagnosticErrorBoundary'
import DiagnosticConsentGate from '@/components/diagnostics/DiagnosticConsentGate'

export default function DeepDiagnosticPage() {
  return (
    <DiagnosticErrorBoundary>
      <DiagnosticConsentGate>
        <ChatDiagnostic />
      </DiagnosticConsentGate>
    </DiagnosticErrorBoundary>
  )
}
