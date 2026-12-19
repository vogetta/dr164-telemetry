import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Card, Form, Input, Button, Typography, Result, Spin, Alert, Divider,
} from 'antd'
import {
  LockOutlined, UserOutlined, IdcardOutlined, TeamOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons'

const { Title, Text } = Typography

const ROLE_LABELS = {
  admin: 'Administrador',
  tecnico: 'Técnico',
  operador: 'Operador',
  visualizador: 'Visualizador',
}

export default function Convite() {
  const { token } = useParams()
  const navigate  = useNavigate()
  const [form]    = Form.useForm()

  const [invite,  setInvite]  = useState(null)   // { email, empresa, role }
  const [status,  setStatus]  = useState('loading') // loading | ready | used | expired | invalid | done
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState(null)

  useEffect(() => {
    fetch(`/api/invite/${token}`)
      .then(async r => {
        if (r.ok) {
          setInvite(await r.json())
          setStatus('ready')
        } else {
          const d = await r.json().catch(() => ({}))
          const msg = d.error || ''
          if (r.status === 410) {
            setStatus(msg.includes('utilizado') ? 'used' : 'expired')
          } else {
            setStatus('invalid')
          }
        }
      })
      .catch(() => setStatus('invalid'))
  }, [token])

  const onFinish = async (vals) => {
    if (vals.password !== vals.confirm) {
      setError('As senhas não coincidem')
      return
    }
    setError(null)
    setSaving(true)
    try {
      const r = await fetch(`/api/invite/${token}/complete`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name:     vals.name,
          cpf:      vals.cpf  || '',
          setor:    vals.setor || '',
          password: vals.password,
        }),
      })
      if (r.ok) {
        setStatus('done')
      } else {
        const d = await r.json().catch(() => ({}))
        setError(d.error || 'Erro ao concluir cadastro')
      }
    } catch {
      setError('Erro de conexão. Tente novamente.')
    } finally {
      setSaving(false)
    }
  }

  // ── Layout externo (sem sidebar) ──────────────────────────────────────────
  const wrapper = (children) => (
    <div style={{
      minHeight: '100vh',
      background: 'linear-gradient(135deg, #1677ff 0%, #0958d9 100%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px',
    }}>
      <div style={{ width: '100%', maxWidth: 460 }}>
        {children}
      </div>
    </div>
  )

  if (status === 'loading') return wrapper(
    <Card style={{ borderRadius: 12, textAlign: 'center', padding: 32 }}>
      <Spin size="large" />
      <div style={{ marginTop: 16, color: 'var(--c-text-3)' }}>Verificando convite…</div>
    </Card>
  )

  if (status === 'used') return wrapper(
    <Result
      style={{ background: '#fff', borderRadius: 12, padding: 40 }}
      status="warning"
      title="Convite já utilizado"
      subTitle="Este link de convite já foi usado para criar uma conta. Faça login normalmente."
      extra={<Button type="primary" onClick={() => navigate('/login')}>Ir para o Login</Button>}
    />
  )

  if (status === 'expired') return wrapper(
    <Result
      style={{ background: '#fff', borderRadius: 12, padding: 40 }}
      status="error"
      title="Convite expirado"
      subTitle="Este link expirou (validade de 48 horas). Solicite um novo convite ao administrador."
    />
  )

  if (status === 'invalid') return wrapper(
    <Result
      style={{ background: '#fff', borderRadius: 12, padding: 40 }}
      status="404"
      title="Convite não encontrado"
      subTitle="Este link de convite é inválido ou foi cancelado. Solicite um novo ao administrador."
    />
  )

  if (status === 'done') return wrapper(
    <Result
      style={{ background: '#fff', borderRadius: 12, padding: 40 }}
      icon={<CheckCircleOutlined style={{ color: '#52c41a', fontSize: 56 }} />}
      title="Cadastro concluído!"
      subTitle={`Sua conta foi criada com sucesso. Use o email ${invite?.email} e a senha que você definiu para fazer login.`}
      extra={<Button type="primary" size="large" onClick={() => navigate('/login')}>Fazer Login</Button>}
    />
  )

  // ── Formulário de cadastro ─────────────────────────────────────────────────
  return wrapper(
    <Card
      style={{ borderRadius: 12, boxShadow: '0 8px 32px rgba(0,0,0,.12)' }}
      styles={{ body: { padding: '32px 32px 24px' } }}
    >
      <Title level={4} style={{ margin: '0 0 4px' }}>Complete seu cadastro</Title>

      <div style={{ marginBottom: 20, padding: '10px 14px', background: '#f0f5ff', borderRadius: 8, border: '1px solid #adc6ff' }}>
        <Text style={{ fontSize: 12, color: '#1677ff' }}>
          <strong>Email:</strong> {invite.email}
          {invite.empresa && <> &nbsp;·&nbsp; <strong>Empresa:</strong> {invite.empresa}</>}
          &nbsp;·&nbsp; <strong>Perfil:</strong> {ROLE_LABELS[invite.role] || invite.role}
        </Text>
      </div>

      {error && (
        <Alert type="error" message={error} style={{ marginBottom: 16 }} showIcon />
      )}

      <Form form={form} layout="vertical" onFinish={onFinish} requiredMark={false}>
        <Form.Item
          name="name"
          label="Nome Completo"
          rules={[
            { required: true, message: 'Informe seu nome completo' },
            { min: 3, message: 'Mínimo 3 caracteres' },
          ]}
        >
          <Input
            prefix={<UserOutlined style={{ color: 'var(--c-text-3)' }} />}
            placeholder="João da Silva"
            size="large"
          />
        </Form.Item>

        <Form.Item
          name="cpf"
          label="CPF"
          rules={[
            {
              pattern: /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/,
              message: 'CPF inválido',
              validateTrigger: 'onBlur',
            },
          ]}
        >
          <Input
            prefix={<IdcardOutlined style={{ color: 'var(--c-text-3)' }} />}
            placeholder="000.000.000-00 (opcional)"
            size="large"
            maxLength={14}
          />
        </Form.Item>

        <Form.Item name="setor" label="Setor / Cargo">
          <Input
            prefix={<TeamOutlined style={{ color: 'var(--c-text-3)' }} />}
            placeholder="Ex: Manutenção, Elétrica… (opcional)"
            size="large"
          />
        </Form.Item>

        <Divider style={{ margin: '8px 0 20px' }} />

        <Form.Item
          name="password"
          label="Crie sua senha"
          rules={[
            { required: true, message: 'Defina uma senha' },
            { min: 6, message: 'Mínimo 6 caracteres' },
          ]}
        >
          <Input.Password
            prefix={<LockOutlined style={{ color: 'var(--c-text-3)' }} />}
            placeholder="Mínimo 6 caracteres"
            size="large"
          />
        </Form.Item>

        <Form.Item
          name="confirm"
          label="Confirme a senha"
          rules={[{ required: true, message: 'Confirme sua senha' }]}
        >
          <Input.Password
            prefix={<LockOutlined style={{ color: 'var(--c-text-3)' }} />}
            placeholder="Repita a senha"
            size="large"
          />
        </Form.Item>

        <Button
          type="primary"
          htmlType="submit"
          size="large"
          block
          loading={saving}
          style={{ marginTop: 8, height: 44, fontWeight: 600 }}
        >
          Criar minha conta
        </Button>
      </Form>
    </Card>
  )
}
