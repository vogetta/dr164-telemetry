import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import {
  Layout, Menu, Avatar, Dropdown, Button,
  Space, Tooltip, ConfigProvider, Drawer,
} from 'antd'
import {
  DashboardOutlined, SettingOutlined, LogoutOutlined,
  SunOutlined, MoonOutlined, MenuOutlined,
  ApiOutlined, DesktopOutlined, BarChartOutlined,
} from '@ant-design/icons'
import useIsMobile from '../hooks/useIsMobile'
import toast from 'react-hot-toast'
import { useTheme } from '../ThemeContext'
import logoSrc from '../assets/logo.png'

const { Sider, Header, Content } = Layout

const SIDER_WIDTH = 300
const LOGO_W      = 300
const HEADER_H    = 113   // proporcional a 300x(150/400*300)
const HEADER_H_MOBILE = 60

const SIDER_BG_DARK  = '#0d0d0f'
const SIDER_BG_LIGHT = '#001529'

const TITULOS = {
  '/dashboard':    'Dashboard',
  '/equipamentos': 'Equipamentos',
  '/gateways':     'Gateways',
  '/relatorios':   'Relatórios',
  '/usuarios':     'Usuários',
  '/sistema':      'Sistema',
}

const ROLE_LABELS = {
  admin:        'Administrador',
  tecnico:      'Técnico',
  operador:     'Operador',
  visualizador: 'Visualizador',
}

function getUser() {
  try {
    const d = JSON.parse(localStorage.getItem('usuario') || '{}')
    return d?.user || {}
  } catch { return {} }
}

function RelogioGMT3({ darkMode }) {
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  const tz = 'America/Sao_Paulo'

  const diaSemana = now.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: tz })
  const data      = now.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: tz })
  const hora      = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: tz })

  const diaCap = diaSemana.charAt(0).toUpperCase() + diaSemana.slice(1)

  return (
    <div style={{ textAlign: 'right', lineHeight: 1.5, marginRight: 8 }}>
      <div style={{ fontSize: 16, fontWeight: 600, color: darkMode ? 'rgba(255,255,255,0.85)' : '#1d1d1f' }}>
        {diaCap}, {data}
      </div>
      <div style={{ fontSize: 15, color: 'var(--c-text-3)', fontVariantNumeric: 'tabular-nums' }}>
        {hora}
      </div>
    </div>
  )
}

export default function AppLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const { darkMode, toggleDark } = useTheme()
  const user = getUser()
  const isMobile = useIsMobile()
  const [menuAberto, setMenuAberto] = useState(false)

  // Fecha a gaveta ao navegar
  useEffect(() => { setMenuAberto(false) }, [location.pathname])

  useEffect(() => {
    const titulo = TITULOS[location.pathname]
    document.title = titulo ? `${titulo} — EletroVOG` : 'EletroVOG — Telemetria Industrial'
  }, [location.pathname])

  const sair = () => {
    localStorage.removeItem('usuario')
    toast.success('Sessão encerrada. Até logo!')
    navigate('/login')
  }

  const siderBg   = darkMode ? SIDER_BG_DARK  : SIDER_BG_LIGHT
  const headerBg  = darkMode ? '#17171a' : '#fff'
  const contentBg = darkMode ? '#111113' : '#f0f2f5'
  const borderClr = darkMode ? '#28282e' : '#ebebeb'

  const menuItems = [
    { key: '/dashboard',    icon: <DashboardOutlined />, label: 'Dashboard'    },
    { key: '/relatorios',   icon: <BarChartOutlined  />, label: 'Relatórios'   },
    { key: '/gateways',     icon: <ApiOutlined       />, label: 'Gateways'     },
    { key: '/equipamentos', icon: <DesktopOutlined   />, label: 'Equipamentos' },
  ].filter(item => !(user.demo && item.key === '/gateways'))   // demonstração não mostra gateways

  const userMenu = [
    {
      key: 'info',
      type: 'group',
      label: (
        <div style={{ padding: '2px 0' }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{user.name || 'Usuário'}</div>
          {user.empresa && (
            <div style={{ fontSize: 12, color: '#8b8d97', marginTop: 1 }}>{user.empresa}</div>
          )}
          <div style={{ fontSize: 11, color: '#b0b3be', marginTop: 1 }}>
            {ROLE_LABELS[user.role] || user.role || 'Operador'}
          </div>
        </div>
      ),
    },
    { type: 'divider' },
    { key: 'sair', icon: <LogoutOutlined />, label: 'Sair', danger: true, onClick: sair },
  ]

  const menuConfig = (
    <ConfigProvider theme={{
      components: {
        Menu: {
          darkItemBg:            siderBg,
          darkSubMenuItemBg:     darkMode ? '#161618' : '#000c17',
          darkItemSelectedBg:    'rgba(64,150,255,0.15)',
          darkItemColor:         'rgba(255,255,255,0.65)',
          darkItemSelectedColor: '#fff',
          darkItemHoverColor:    'rgba(255,255,255,0.85)',
          darkItemHoverBg:       'rgba(255,255,255,0.06)',
        },
      },
    }}>
      <Menu
        theme="dark"
        mode="inline"
        selectedKeys={[location.pathname]}
        style={{ background: siderBg, border: 'none' }}
        items={menuItems}
        onClick={({ key }) => navigate(key)}
      />
    </ConfigProvider>
  )

  const sistemaAtivo = ['/sistema', '/usuarios'].includes(location.pathname)
  const linkSistema = user.role === 'admin' && (
    <div
      onClick={() => navigate('/sistema')}
      style={{
        padding: '14px 24px',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        cursor: 'pointer',
        borderTop: `1px solid ${darkMode ? '#28282e' : 'rgba(255,255,255,0.08)'}`,
        color: sistemaAtivo ? '#fff' : 'rgba(255,255,255,0.55)',
        background: sistemaAtivo ? 'rgba(64,150,255,0.15)' : 'transparent',
        transition: 'all 0.2s',
        flexShrink: 0,
      }}
      onMouseEnter={e => { if (!sistemaAtivo) e.currentTarget.style.color = 'rgba(255,255,255,0.85)' }}
      onMouseLeave={e => { if (!sistemaAtivo) e.currentTarget.style.color = 'rgba(255,255,255,0.55)' }}
    >
      <SettingOutlined style={{ fontSize: 16 }} />
      <span style={{ fontSize: 14 }}>Sistema</span>
    </div>
  )

  const avatar = (
    <Avatar
      size={36}
      style={{
        background: 'linear-gradient(135deg, #0052cc 0%, #1d39c4 100%)',
        fontWeight: 700, fontSize: 15,
        boxShadow: '0 2px 8px rgba(0,82,204,0.25)',
        flexShrink: 0,
      }}
    >
      {(user.name || 'U').charAt(0).toUpperCase()}
    </Avatar>
  )

  const botaoTema = (
    <Tooltip title={darkMode ? 'Modo claro' : 'Modo escuro'}>
      <Button
        type="text"
        icon={darkMode
          ? <SunOutlined  style={{ fontSize: 16, color: '#faad14' }} />
          : <MoonOutlined style={{ fontSize: 16, color: '#8b8d97' }} />
        }
        onClick={toggleDark}
        style={{ width: 36, height: 36 }}
      />
    </Tooltip>
  )

  // ── LAYOUT MOBILE / TABLET ──────────────────────────────────────────────
  if (isMobile) {
    return (
      <Layout style={{ minHeight: '100vh' }}>
        <Header style={{
          position: 'fixed', top: 0, left: 0, right: 0, zIndex: 200,
          height: HEADER_H_MOBILE, padding: '0 8px 0 4px',
          display: 'flex', alignItems: 'center', gap: 4,
          background: headerBg, borderBottom: `1px solid ${borderClr}`,
          boxShadow: darkMode ? 'none' : '0 1px 6px rgba(0,0,0,0.06)',
        }}>
          <Button
            type="text"
            aria-label="Abrir menu"
            icon={<MenuOutlined style={{ fontSize: 20, color: darkMode ? 'rgba(255,255,255,0.85)' : '#1d1d1f' }} />}
            onClick={() => setMenuAberto(true)}
            style={{ width: 44, height: 44 }}
          />
          <div style={{ flex: 1, display: 'flex', justifyContent: 'center', overflow: 'hidden' }}>
            <div style={{ background: '#fff', borderRadius: 8, padding: '3px 10px', lineHeight: 0 }}>
              <img src={logoSrc} alt="EletroVOG" style={{ height: 40, width: 'auto', display: 'block' }} />
            </div>
          </div>
          {botaoTema}
          <Dropdown menu={{ items: userMenu }} placement="bottomRight" arrow trigger={['click']}>
            <div style={{ cursor: 'pointer', padding: '0 4px' }}>{avatar}</div>
          </Dropdown>
        </Header>

        <Drawer
          placement="left"
          open={menuAberto}
          onClose={() => setMenuAberto(false)}
          width={280}
          styles={{ body: { padding: 0, background: siderBg, display: 'flex', flexDirection: 'column' }, header: { display: 'none' } }}
        >
          <div style={{ padding: '18px 20px 10px', borderBottom: `1px solid ${darkMode ? '#28282e' : 'rgba(255,255,255,0.08)'}` }}>
            <div style={{ fontWeight: 600, fontSize: 14, color: '#fff' }}>{user.name || 'Usuário'}</div>
            {user.empresa && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>{user.empresa}</div>}
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', marginTop: 2 }}>{ROLE_LABELS[user.role] || user.role || 'Operador'}</div>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', paddingTop: 8 }}>{menuConfig}</div>
          {linkSistema}
          <div
            onClick={sair}
            style={{ padding: '14px 24px', display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
              borderTop: `1px solid ${darkMode ? '#28282e' : 'rgba(255,255,255,0.08)'}`, color: '#ff7875', fontSize: 14 }}
          >
            <LogoutOutlined style={{ fontSize: 16 }} /> Sair
          </div>
        </Drawer>

        <Content style={{
          marginTop: HEADER_H_MOBILE,
          background: contentBg,
          minHeight: `calc(100vh - ${HEADER_H_MOBILE}px)`,
          padding: 12,
          overflowX: 'hidden',
        }}>
          <Outlet />
        </Content>
      </Layout>
    )
  }

  // ── LAYOUT DESKTOP ──────────────────────────────────────────────────────
  return (
    <Layout style={{ minHeight: '100vh' }}>

      {/* ── HEADER ───────────────────────────────────────────────────────────── */}
      <Header style={{
        position: 'fixed',
        top: 0, left: 0, right: 0,
        zIndex: 200,
        height: HEADER_H,
        padding: 0,
        display: 'flex',
        alignItems: 'stretch',
        background: headerBg,
        borderBottom: `1px solid ${borderClr}`,
        boxShadow: darkMode ? 'none' : '0 1px 6px rgba(0,0,0,0.06)',
      }}>

        {/* Logo */}
        <div style={{
          width: LOGO_W,
          minWidth: LOGO_W,
          height: HEADER_H,
          background: '#ffffff',
          overflow: 'hidden',
          flexShrink: 0,
        }}>
          <img
            src={logoSrc}
            alt="EletroVOG"
            style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
          />
        </div>

        {/* Espaço central */}
        <div style={{ flex: 1 }} />

        {/* Relógio + ações */}
        <Space size={16} style={{ padding: '0 24px' }} align="center">
          <RelogioGMT3 darkMode={darkMode} />

          <div style={{ width: 1, height: 36, background: borderClr }} />

          <Tooltip title={darkMode ? 'Modo claro' : 'Modo escuro'}>
            <Button
              type="text"
              icon={darkMode
                ? <SunOutlined  style={{ fontSize: 16, color: '#faad14' }} />
                : <MoonOutlined style={{ fontSize: 16, color: '#8b8d97' }} />
              }
              onClick={toggleDark}
              style={{ width: 36, height: 36 }}
            />
          </Tooltip>

          <Dropdown menu={{ items: userMenu }} placement="bottomRight" arrow trigger={['click']}>
            <Space style={{ cursor: 'pointer' }} size={8}>
              <div style={{ textAlign: 'right', lineHeight: 1.3 }}>
                <div style={{ fontSize: 13, fontWeight: 600,
                  color: darkMode ? 'rgba(255,255,255,0.85)' : '#1d1d1f' }}>
                  {user.name || 'Usuário'}
                </div>
                {user.empresa && (
                  <div style={{ fontSize: 11, color: 'var(--c-text-3)' }}>{user.empresa}</div>
                )}
                <div style={{ fontSize: 11, color: 'var(--c-text-3)' }}>
                  {ROLE_LABELS[user.role] || user.role || 'Operador'}
                </div>
              </div>
              <Avatar
                size={36}
                style={{
                  background: 'linear-gradient(135deg, #0052cc 0%, #1d39c4 100%)',
                  fontWeight: 700, fontSize: 15,
                  boxShadow: '0 2px 8px rgba(0,82,204,0.25)',
                  flexShrink: 0,
                }}
              >
                {(user.name || 'U').charAt(0).toUpperCase()}
              </Avatar>
            </Space>
          </Dropdown>
        </Space>
      </Header>

      {/* ── ABAIXO DO HEADER ─────────────────────────────────────────────────── */}
      <Layout style={{ marginTop: HEADER_H }}>

        {/* SIDEBAR */}
        <Sider
          width={SIDER_WIDTH}
          style={{
            background: siderBg,
            position: 'fixed',
            top: HEADER_H,
            left: 0,
            bottom: 0,
            zIndex: 100,
            overflow: 'hidden',
          }}
        >
          {/* Wrapper flex — ocupa toda a altura do .ant-layout-sider-children */}
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
          <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', paddingTop: 8 }}>
            <ConfigProvider theme={{
              components: {
                Menu: {
                  darkItemBg:            siderBg,
                  darkSubMenuItemBg:     darkMode ? '#161618' : '#000c17',
                  darkItemSelectedBg:    'rgba(64,150,255,0.15)',
                  darkItemColor:         'rgba(255,255,255,0.65)',
                  darkItemSelectedColor: '#fff',
                  darkItemHoverColor:    'rgba(255,255,255,0.85)',
                  darkItemHoverBg:       'rgba(255,255,255,0.06)',
                },
              },
            }}>
              <Menu
                theme="dark"
                mode="inline"
                selectedKeys={[location.pathname]}
                style={{ background: siderBg, border: 'none' }}
                items={menuItems}
                onClick={({ key }) => navigate(key)}
              />
            </ConfigProvider>
          </div>

          {/* Footer sidebar — Sistema (admin) */}
          {user.role === 'admin' && (
            <div
              onClick={() => navigate('/sistema')}
              style={{
                padding: '14px 24px',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                cursor: 'pointer',
                borderTop: `1px solid ${darkMode ? '#28282e' : 'rgba(255,255,255,0.08)'}`,
                color: ['/sistema','/usuarios'].includes(location.pathname) ? '#fff' : 'rgba(255,255,255,0.55)',
                background: ['/sistema','/usuarios'].includes(location.pathname) ? 'rgba(64,150,255,0.15)' : 'transparent',
                transition: 'all 0.2s',
                flexShrink: 0,
              }}
              onMouseEnter={e => { if (!['/sistema','/usuarios'].includes(location.pathname)) e.currentTarget.style.color = 'rgba(255,255,255,0.85)' }}
              onMouseLeave={e => { if (!['/sistema','/usuarios'].includes(location.pathname)) e.currentTarget.style.color = 'rgba(255,255,255,0.55)' }}
            >
              <SettingOutlined style={{ fontSize: 16 }} />
              <span style={{ fontSize: 14 }}>Sistema</span>
            </div>
          )}

          </div>{/* fim wrapper flex */}
        </Sider>

        {/* CONTEÚDO */}
        <Content style={{
          marginLeft: SIDER_WIDTH,
          background: contentBg,
          minHeight: `calc(100vh - ${HEADER_H}px)`,
          padding: 24,
        }}>
          <Outlet />
        </Content>

      </Layout>
    </Layout>
  )
}
