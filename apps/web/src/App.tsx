import './App.css'
import { AnswerDraftPanel } from './AnswerDraftPanel.tsx'
import { AnswerReflectionPanel } from './AnswerReflectionPanel.tsx'
import { LabelConfirmPanel } from './LabelConfirmPanel.tsx'
import { OperationsDashboardPanel } from './OperationsDashboardPanel.tsx'

function App() {
  return (
    <main style={{ fontFamily: 'Georgia, serif', padding: '3rem', maxWidth: 720 }}>
      <p style={{ letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.7 }}>
        Alterock
      </p>
      <h1>Inquiry assist for engineers</h1>
      <p>
        Backlog intake → label → GitHub transfer → draft → human approve → reflect.
        Vector search stays behind a feature flag until label search is measured.
      </p>
      <ul>
        <li>Charter: agreed</li>
        <li>Stack: TypeScript · React+Vite · Azure Functions</li>
        <li>Mode: mock connectors until enterprise credentials arrive</li>
      </ul>
      <OperationsDashboardPanel />
      <LabelConfirmPanel />
      <AnswerDraftPanel />
      <AnswerReflectionPanel />
    </main>
  )
}

export default App
