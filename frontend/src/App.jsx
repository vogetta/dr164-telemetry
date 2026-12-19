import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { ConfigProvider, App as AntApp } from 'antd'
import ptBR from 'antd/locale/pt_BR'
import dayjs from 'dayjs'
import 'dayjs/locale/pt-br'
import updateLocale from 'dayjs/plugin/updateLocale'
import { getTheme } from './theme'
import { ThemeProvider, useTheme } from './ThemeContext'

dayjs.extend(updateLocale)
dayjs.locale('pt-br')
// Semana começando na segunda-feira (ISO-8601), igual ao corte do relatório
// semanal no servidor. Sem isto o seletor de semana do antd marcaria dom→sáb
// enquanto o relatório gerado cobriria seg→dom.
dayjs.updateLocale('pt-br', { weekStart: 1 })

import Layout from './components/Layout'
import Login from './pages/Login'
import Convite from './pages/Convite'
import Dashboard from './pages/Dashboard'
import Equipamentos from './pages/Equipamentos'
import Gateways from './pages/Gateways'
import Logs from './pages/Logs'
import Usuarios from './pages/Usuarios'
import Relatorios from './pages/Relatorios'
import Sistema from './pages/Sistema'

function getUser() {
  try {
    const d = JSON.parse(localStorage.getItem('usuario') || '{}')
    return d?.user || null
  } catch {
    return null
  }
}

function RotaProtegida({ children }) {
  if (!getUser()) return <Navigate to="/login" replace />
  return children
}

function RotaAdmin({ children }) {
  const user = getUser()
  if (!user) return <Navigate to="/login" replace />
  if (user.role !== 'admin') return <Navigate to="/dashboard" replace />
  return children
}

// Usuário de demonstração não acessa a tela de gateways
function RotaSemDemo({ children }) {
  const user = getUser()
  if (user?.demo) return <Navigate to="/dashboard" replace />
  return children
}

function HomeRedirect() {
  return <Navigate to="/dashboard" replace />
}

function AppInner() {
  const { darkMode } = useTheme()
  const toastStyle = darkMode
    ? { borderRadius: '8px', fontSize: '13px', background: '#1f1f23', color: '#e4e4e8', border: '1px solid #34343a', boxShadow: '0 4px 16px rgba(0,0,0,0.4)' }
    : { borderRadius: '8px', fontSize: '13px', boxShadow: '0 4px 16px rgba(0,0,0,0.1)' }

  return (
    <ConfigProvider theme={getTheme(darkMode)} locale={ptBR}>
      <AntApp>
        <Toaster position="top-right" toastOptions={{ duration: 3500, style: toastStyle }} />
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/convite/:token" element={<Convite />} />
            <Route element={<RotaProtegida><Layout /></RotaProtegida>}>
              <Route path="/" element={<HomeRedirect />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/equipamentos" element={<Equipamentos />} />
              <Route path="/gateways" element={<RotaSemDemo><Gateways /></RotaSemDemo>} />
              <Route path="/relatorios" element={<Relatorios />} />
              <Route path="/logs" element={<Logs />} />
              <Route path="/usuarios" element={<RotaAdmin><Usuarios /></RotaAdmin>} />
              <Route path="/sistema" element={<RotaAdmin><Sistema /></RotaAdmin>} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <AppInner />
    </ThemeProvider>
  )
}
