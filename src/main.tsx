import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { installStandaloneDemo } from './demo/standalone'
import './styles.css'

// The hosted demo build has no server behind it; this swaps in an in-page
// stand-in for /api before anything can call it. The flag is replaced at build
// time, so normal builds drop both the call and the module.
if (import.meta.env.VITE_STANDALONE) installStandaloneDemo()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
