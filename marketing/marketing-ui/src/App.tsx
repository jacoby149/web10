import { useEffect } from 'react'
import { Navigate, Outlet, Routes, Route, useLocation, useMatch } from 'react-router-dom'
import Navbar from './components/Navbar'
import { StarsProvider } from './components/GitHubStarsContext'
import DeployStatus from './components/DeployStatus'
import SocialRedirect from './pages/SocialRedirect'
import StoreLayout from './components/StoreLayout'
import Revolution from './pages/Revolution'
import StoreTopic from './pages/StoreTopic'
import Audience from './pages/Audience'
import Join from './pages/Join'
import Docs from './pages/Docs'
import AppStore from './pages/AppStore'
import AppDetail from './pages/AppDetail'
import Freedom from './pages/Freedom'

import Links from './pages/Links'
import Appearance from './pages/Appearance'

function InteriorLayout() {
  return <div className="interior-theme min-h-[calc(100dvh-4rem)] bg-background"><Outlet /></div>
}

function StoreRedirect() {
  return <Navigate to={{ pathname: '/', search: useLocation().search }} replace />
}

function ScrollToTop() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0)
  }, [pathname, hash])
  return null
}

// Marketing explains the product. Social owns discovery (D111).
function App() {
  const quickLinks = useMatch('/links')
  return (
    <StarsProvider>
      <ScrollToTop />
      {!quickLinks && <Navbar />}
      <Routes>
        {/* The store is the home page; the classic landing is /revolution. */}
        <Route element={<StoreLayout />}>
          <Route path="/" element={<AppStore />} />
          <Route path="/app-store/topic/:topic" element={<StoreTopic />} />
          <Route path="/app-store/app/:id" element={<AppDetail />} />
        </Route>
        <Route path="/app-store" element={<StoreRedirect />} />
        <Route path="/revolution" element={<Revolution />} />
        <Route path="/audience" element={<Audience />} />
        <Route path="/trending/*" element={<SocialRedirect />} />
        <Route path="/links" element={<Links />} />
        <Route path="/everything" element={<Navigate to="/" replace />} />
        <Route path="/groups" element={<SocialRedirect />} />
        <Route path="/join" element={<Join />} />
        <Route element={<InteriorLayout />}>
          <Route path="/appearance" element={<Appearance />} />
          <Route path="/freedom" element={<Freedom />} />
          <Route path="/docs" element={<Docs />} />
          <Route path="/docs/:page" element={<Docs />} />
        </Route>

      </Routes>
      <DeployStatus />
    </StarsProvider>
  )
}

export default App
