import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { api, setUnauthorizedHandler, tokenStore, type Me, type Role } from './api'
import LoginPage from './pages/Login'
import MapPage from './pages/MapPage'
import ShuttlePage from './pages/Shuttle'
import DashboardPage from './pages/Dashboard'
import UsersPage from './pages/Users'

interface AuthCtx { user: Me | null; login: (token: string, user: Me) => void; logout: () => void }
const AuthContext = createContext<AuthCtx>(null!)
export const useAuth = () => useContext(AuthContext)

// Which roles may see which feature. The API enforces the same rules independently.
export const can = {
  operateStock: (r?: Role) => r === 'admin' || r === 'technician',
  audit: (r?: Role) => r === 'admin' || r === 'auditor',
  manageUsers: (r?: Role) => r === 'admin',
}

/** Fetch `path` now and every `ms` while the tab is visible (brief: other sessions' changes within 5 s). */
export function usePoll<T>(path: string, ms = 3000) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const reload = useCallback(async () => {
    const mine = ++seq.current
    try {
      const d = await api<T>(path)
      if (mine === seq.current) { setData(d); setError(null) }
    } catch (e) {
      if (mine === seq.current) setError((e as Error).message)
    }
  }, [path])
  useEffect(() => {
    reload()
    const id = setInterval(() => { if (!document.hidden) reload() }, ms)
    const onVisible = () => { if (!document.hidden) reload() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
  }, [reload, ms])
  return { data, error, reload }
}

function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  const links: [string, string, boolean][] = [
    ['/', 'Map', true],
    ['/shuttle', 'Shuttle', true],
    ['/dashboard', 'Dashboard', can.audit(user?.role)],
    ['/users', 'Users', can.manageUsers(user?.role)],
  ]
  return (
    <>
      <header className="topbar">
        <span className="brand">▦ Warehouse</span>
        <nav aria-label="Main">
          {links.filter(l => l[2]).map(([to, label]) => (
            <NavLink key={to} to={to} end>{label}</NavLink>
          ))}
        </nav>
        <span className="who">
          <span data-testid="current-user">{user?.username}</span>
          <span className={`role role-${user?.role}`} data-testid="current-role">{user?.role}</span>
          <button className="link" onClick={logout}>Log out</button>
        </span>
      </header>
      <main>{children}</main>
    </>
  )
}

function Guard({ allow, children }: { allow: boolean; children: ReactNode }) {
  return allow ? <>{children}</> : <p className="alert error" role="alert">Your role does not have access to this page.</p>
}

function AppRoutes() {
  const { user } = useAuth()
  const loc = useLocation()
  if (!user) return loc.pathname === '/login' ? <LoginPage /> : <Navigate to="/login" replace state={{ from: loc.pathname }} />
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<MapPage />} />
        <Route path="/shuttle" element={<ShuttlePage />} />
        <Route path="/dashboard" element={<Guard allow={can.audit(user.role)}><DashboardPage /></Guard>} />
        <Route path="/users" element={<Guard allow={can.manageUsers(user.role)}><UsersPage /></Guard>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

export default function App() {
  const [user, setUser] = useState<Me | null>(null)
  const [ready, setReady] = useState(false)
  const logout = useCallback(() => {
    api('/api/auth/logout/', { method: 'POST' }).catch(() => {})
    tokenStore.clear()
    setUser(null)
  }, [])
  const login = useCallback((token: string, u: Me) => { tokenStore.set(token); setUser(u) }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => { tokenStore.clear(); setUser(null) })
    if (!tokenStore.get()) { setReady(true); return }
    api<Me>('/api/auth/me/').then(setUser).catch(() => tokenStore.clear()).finally(() => setReady(true))
  }, [])

  if (!ready) return <p className="center">Loading…</p>
  return (
    <AuthContext.Provider value={{ user, login, logout }}>
      <BrowserRouter><AppRoutes /></BrowserRouter>
    </AuthContext.Provider>
  )
}
