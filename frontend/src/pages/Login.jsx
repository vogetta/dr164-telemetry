import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, Form, Input, Button, Typography, Divider } from 'antd'
import { LockOutlined, UserOutlined, PlayCircleOutlined } from '@ant-design/icons'
import toast from 'react-hot-toast'
import { useTheme } from '../ThemeContext'
import logoClaro  from '../assets/logo.png'
import logoBranco from '../assets/logo-branco.png'

export default function Login() {
  const [loading, setLoading]         = useState(false)
  const [demoLoading, setDemoLoading] = useState(false)
  const [demo, setDemo]               = useState(null)   // { enabled, username, empresa }
  const navigate = useNavigate()
  const { darkMode } = useTheme()

  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem('usuario') || '{}')
      if (d?.user) navigate('/dashboard', { replace: true })
    } catch {}
  }, [navigate])

  // Descobre se o ambiente de demonstração está ativo no servidor
  useEffect(() => {
    fetch('/api/demo')
      .then(r => (r.ok ? r.json() : null))
      .then(d => setDemo(d))
      .catch(() => setDemo(null))
  }, [])

  const entrar = (data) => {
    localStorage.setItem('usuario', JSON.stringify(data))
    toast.success(`Bem-vindo, ${data.user?.name || 'usuário'}!`)
    navigate('/dashboard')
  }

  const onFinish = async ({ username, senha }) => {
    setLoading(true)
    try {
      const res  = await fetch('/api/login', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ username, password: senha }),
      })
      const data = await res.json()
      if (res.ok) entrar(data)
      else toast.error(data.error || 'Credenciais inválidas')
    } catch {
      toast.error('Erro de conexão com o servidor')
    } finally {
      setLoading(false)
    }
  }

  const entrarDemo = async () => {
    setDemoLoading(true)
    try {
      const res  = await fetch('/api/login/demo', { method: 'POST' })
      const data = await res.json()
      if (res.ok) entrar(data)
      else toast.error(data.error || 'Demonstração indisponível')
    } catch {
      toast.error('Erro de conexão com o servidor')
    } finally {
      setDemoLoading(false)
    }
  }

  const bg = darkMode
    ? 'linear-gradient(135deg, #0a0a0c 0%, #111113 50%, #0d0f14 100%)'
    : 'linear-gradient(135deg, #e6f0ff 0%, #f0f2f5 50%, #e8f5e9 100%)'

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: bg, padding: 20,
    }}>
      <div style={{ width: '100%', maxWidth: 420 }} className="animate-fade-in">

        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <img
            src={darkMode ? logoBranco : logoClaro}
            alt="EletroVOG — Engenharia e Automação Industrial"
            style={{ width: 280, maxWidth: '80%', height: 'auto', display: 'inline-block', marginBottom: 14 }}
          />
          <Typography.Text type="secondary" style={{ fontSize: 13, display: 'block' }}>
            Telemetria Industrial — Painel de Monitoramento
          </Typography.Text>
        </div>

        <Card
          style={{
            borderRadius: 14,
            boxShadow: darkMode
              ? '0 8px 40px rgba(0,0,0,0.4)'
              : '0 8px 40px rgba(0,0,0,0.08)',
            border: darkMode ? '1px solid #28282e' : '1px solid #e5e6eb',
          }}
          styles={{ body: { padding: '28px 32px' } }}
        >
          <Form layout="vertical" onFinish={onFinish} size="large" autoComplete="off">
            <Form.Item
              label="Usuário"
              name="username"
              rules={[{ required: true, message: 'Informe o usuário' }]}
            >
              <Input
                prefix={<UserOutlined style={{ color: '#bfbfbf' }} />}
                placeholder="ex: admin"
                autoComplete="username"
              />
            </Form.Item>

            <Form.Item
              label="Senha"
              name="senha"
              rules={[{ required: true, message: 'Informe a senha' }]}
            >
              <Input.Password
                prefix={<LockOutlined style={{ color: '#bfbfbf' }} />}
                placeholder="••••••••"
                autoComplete="current-password"
              />
            </Form.Item>

            <Form.Item style={{ marginBottom: 0, marginTop: 8 }}>
              <Button
                type="primary"
                htmlType="submit"
                block
                loading={loading}
                size="large"
                style={{
                  borderRadius: 10,
                  height: 46,
                  fontSize: 15,
                  fontWeight: 600,
                  background: 'linear-gradient(135deg, #0052cc 0%, #1d39c4 100%)',
                  border: 'none',
                  boxShadow: '0 4px 12px rgba(0,82,204,0.3)',
                }}
              >
                Entrar
              </Button>
            </Form.Item>
          </Form>

          {demo?.enabled && (
            <>
              <Divider style={{ margin: '20px 0 14px', fontSize: 12 }}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>ainda não é cliente?</Typography.Text>
              </Divider>
              <Button
                block
                size="large"
                icon={<PlayCircleOutlined />}
                loading={demoLoading}
                onClick={entrarDemo}
                style={{ borderRadius: 10, height: 44, fontWeight: 600 }}
              >
                Acessar demonstração
              </Button>
            </>
          )}
        </Card>

        <div style={{ textAlign: 'center', marginTop: 20 }}>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            EletroVOG © {new Date().getFullYear()} — v3.0 · www.eletrovog.com.br
          </Typography.Text>
        </div>
      </div>
    </div>
  )
}
