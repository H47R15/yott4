import { StrictMode, Suspense, lazy, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n/index.js'
import App from './App.jsx'
import { usePath } from './router.js'

// The portal loads as its own chunk, so the marketing site stays light.
const Login = lazy(() => import('./portal/Login.jsx'))
const Dashboard = lazy(() => import('./portal/Dashboard.jsx'))
const Welcome = lazy(() => import('./portal/Welcome.jsx'))

function Root() {
  const path = usePath()
  // Opened on the home page? Then /login stays an overlay on top of it (shared hero background).
  const [startedHome] = useState(path === '/')
  if (startedHome && (path === '/' || path === '/login')) return <App login={path === '/login'} />
  if (path === '/login') return <Login />
  if (path === '/welcome') return <Welcome />
  if (path === '/admin') return <Dashboard role="admin" />
  if (path === '/account') return <Dashboard role="customer" />
  return <App />
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={null}><Root /></Suspense>
  </StrictMode>,
)
