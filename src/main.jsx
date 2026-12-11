import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n/index.js'
import App from './App.jsx'
import { usePath } from './router.js'
import { PRIVATE, watchSession } from './portal/api.js'
import { legacyRedirect } from './news/posts.js'

// The portal loads as its own chunk, so the marketing site stays light.
const Login = lazy(() => import('./portal/Login.jsx'))
const Dashboard = lazy(() => import('./portal/Dashboard.jsx'))
const Welcome = lazy(() => import('./portal/Welcome.jsx'))
const NewsList = lazy(() => import('./news/News.jsx').then((m) => ({ default: m.NewsList })))
const NewsPost = lazy(() => import('./news/News.jsx').then((m) => ({ default: m.NewsPost })))

// Old Wix blog links (shared on socials) land on the matching /news page.
const moved = legacyRedirect(location.pathname)
if (moved) history.replaceState(null, '', moved)
const Terms = lazy(() => import('./portal/Terms.jsx'))
const PhoneSign = lazy(() => import('./portal/PhoneSign.jsx'))
const NotFound = lazy(() => import('./portal/NotFound.jsx'))

function Root() {
  const path = usePath().replace(/(.)\/+$/, '$1') // '/news/' is '/news'
  // Opened on the home page? Then /login stays an overlay on top of it (shared hero background).
  const [startedHome] = useState(path === '/')
  // Signed-in pages check the session when the tab comes back and every minute; an ended session goes to /login.
  useEffect(() => (PRIVATE.includes(path) ? watchSession() : undefined), [path])
  if (startedHome && (path === '/' || path === '/login')) return <App login={path === '/login'} />
  if (path === '/login') return <Login />
  if (path === '/welcome') return <Welcome />
  if (path === '/terms') return <Terms />
  if (path.startsWith('/sign/')) return <PhoneSign token={path.slice(6)} />
  if (path === '/admin') return <Dashboard role="admin" />
  if (path === '/account') return <Dashboard role="customer" />
  if (path === '/news') return <NewsList />
  if (path.startsWith('/news/')) return <NewsPost slug={(() => { try { return decodeURIComponent(path.slice(6)) } catch { return '' } })()} />
  if (path === '/') return <App />
  return <NotFound />
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={null}><Root /></Suspense>
  </StrictMode>,
)
