import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// The portal loads as its own chunk, so the marketing site stays light.
const Login = lazy(() => import('./portal/Login.jsx'))
const Dashboard = lazy(() => import('./portal/Dashboard.jsx'))

const path = location.pathname.replace(/\/+$/, '') || '/'
const page =
  path === '/login' ? <Login /> :
  path === '/admin' ? <Dashboard role="admin" /> :
  path === '/account' ? <Dashboard role="customer" /> :
  <App />

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={null}>{page}</Suspense>
  </StrictMode>,
)
