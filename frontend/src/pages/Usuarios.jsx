import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, Modal, Form, Input, Select, AutoComplete,
  Popconfirm, Tag, message, Card, Space, Typography, Row, Col, Tabs,
  Alert, Tooltip, Radio, Divider, Switch,
} from 'antd'
import {
  PlusOutlined, DeleteOutlined, EditOutlined, MailOutlined,
  CopyOutlined, ClockCircleOutlined, UserAddOutlined, SendOutlined,
  LockOutlined, GlobalOutlined, EnvironmentOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { authFetch } from '../utils/authFetch'

const { Text, Paragraph } = Typography

const ROLES = [
  { value: 'admin',        label: 'Administrador' },
  { value: 'tecnico',      label: 'Técnico'       },
  { value: 'operador',     label: 'Operador'      },
  { value: 'visualizador', label: 'Visualizador'  },
]

const ROLE_COLORS = { admin: 'blue', tecnico: 'cyan', operador: 'green', visualizador: 'orange' }
const ROLE_LABELS = { admin: 'Admin', tecnico: 'Técnico', operador: 'Operador', visualizador: 'Visualizador' }

function fmtDate(ts) {
  if (!ts) return '—'
  return dayjs(ts).format('DD/MM/YY HH:mm')
}

function timeLeft(expires) {
  const diff = dayjs(expires).diff(dayjs(), 'hour')
  if (diff <= 0) return <Tag color="red">Expirado</Tag>
  if (diff < 4)  return <Tag color="orange">{diff}h restantes</Tag>
  return <Tag color="default" icon={<ClockCircleOutlined />}>{diff}h restantes</Tag>
}

export default function Usuarios({ hideHeader = false }) {
  const [users,    setUsers]    = useState([])
  const [invites,  setInvites]  = useState([])
  const [empresas, setEmpresas] = useState([])
  const [loading,  setLoading]  = useState(true)
  const [modal,    setModal]    = useState(null)      // null | 'add' | user-object
  const [invModal, setInvModal] = useState(false)
  const [saving,   setSaving]   = useState(false)
  const [invResult, setInvResult] = useState(null)   // { link, emailSent }
  const [form]     = Form.useForm()
  const [invForm]  = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [uRes, iRes] = await Promise.all([
        authFetch('/api/users'),
        authFetch('/api/users/invites'),
      ])
      if (uRes.ok) setUsers(await uRes.json())
      if (iRes.ok) setInvites(await iRes.json())
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    load()
    authFetch('/api/empresas').then(r => r.ok ? r.json() : []).then(setEmpresas)
  }, [load])

  // ── Usuários (CRUD) ──────────────────────────────────────────────────────

  const openAdd = () => { form.resetFields(); setModal('add') }

  const openEdit = (u) => {
    form.setFieldsValue({
      name: u.name, empresa: u.empresa, role: u.role, password: '',
      ip_mode: u.ip_mode || 'none', allowed_ip: u.allowed_ip || '',
      recebe_relatorio: u.recebe_relatorio !== false,
      recebe_relatorio_mensal: u.recebe_relatorio_mensal !== false,
      email: u.email || '',
    })
    setModal(u)
  }

  const save = async () => {
    const vals = await form.validateFields()
    setSaving(true)
    const isEdit = modal !== 'add'
    try {
      if (isEdit) {
        const body = {
          name: vals.name, empresa: vals.empresa, role: vals.role,
          ip_mode: vals.ip_mode || 'none', allowed_ip: vals.allowed_ip || '',
          recebe_relatorio: vals.recebe_relatorio !== false,
          recebe_relatorio_mensal: vals.recebe_relatorio_mensal !== false,
          email: (vals.email || '').trim(),
        }
        if (vals.password) body.password = vals.password
        const r = await authFetch(`/api/users/${modal.id}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (r.ok) { message.success('Usuário atualizado'); setModal(null); load() }
        else { const d = await r.json(); message.error(d.error || 'Erro ao atualizar') }
      } else {
        const r = await authFetch('/api/users', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(vals),
        })
        if (r.ok) { message.success('Usuário criado'); setModal(null); load() }
        else { const d = await r.json(); message.error(d.error || 'Erro ao criar usuário') }
      }
    } finally { setSaving(false) }
  }

  const remove = async (id) => {
    const r = await authFetch(`/api/users/${id}`, { method: 'DELETE' })
    if (r.ok) { message.success('Usuário removido'); load() }
    else message.error('Erro ao remover')
  }

  // ── Convites ─────────────────────────────────────────────────────────────

  const openInvite = () => { invForm.resetFields(); setInvResult(null); setInvModal(true) }

  const sendInvite = async () => {
    const vals = await invForm.validateFields()
    setSaving(true)
    try {
      const r = await authFetch('/api/users/invite', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vals),
      })
      const d = await r.json()
      if (r.ok) {
        setInvResult(d)
        invForm.resetFields()
        load()
      } else {
        message.error(d.error || 'Erro ao enviar convite')
      }
    } finally { setSaving(false) }
  }

  const cancelInvite = async (id) => {
    const r = await authFetch(`/api/users/invites/${id}`, { method: 'DELETE' })
    if (r.ok) { message.success('Convite cancelado'); load() }
    else message.error('Erro ao cancelar')
  }

  const resendInvite = async (inv) => {
    const r = await authFetch(`/api/users/invites/${inv.id}/resend`, { method: 'POST' })
    const d = await r.json()
    if (!r.ok) { message.error(d.error || 'Erro ao reenviar'); return }
    if (d.emailSent) {
      message.success(`Convite reenviado para ${inv.email}`)
    } else {
      await navigator.clipboard.writeText(d.link).catch(() => {})
      message.warning(
        d.emailError === 'smtp_not_configured'
          ? 'SMTP não configurado. Link copiado!'
          : `Erro SMTP: ${d.emailError}. Link copiado!`,
        5
      )
    }
    load()
  }

  const copyLink = (link) => {
    navigator.clipboard.writeText(link).then(() => message.success('Link copiado!'))
  }

  const isEdit = modal !== null && modal !== 'add'

  // ── Colunas ───────────────────────────────────────────────────────────────

  const IP_MODE_TAG = {
    none:    <Tag icon={<GlobalOutlined />} color="default">Livre</Tag>,
    fixed:   <Tag icon={<LockOutlined />}   color="red">IP Fixo</Tag>,
    dynamic: <Tag icon={<EnvironmentOutlined />} color="blue">Dinâmico</Tag>,
  }

  const userColumns = [
    {
      title: 'Nome',
      key: 'name',
      render: (_, u) => (
        <div>
          <Text strong style={{ fontSize: 13 }}>{u.name}</Text>
          {u.setor && <div style={{ fontSize: 11, color: 'var(--c-text-3)' }}>{u.setor}</div>}
          {u.empresa && <div style={{ fontSize: 11, color: 'var(--c-text-3)' }}>{u.empresa}</div>}
        </div>
      ),
    },
    {
      title: 'Login / Email',
      dataIndex: 'username',
      width: 220,
      ellipsis: true,
      render: v => (
        <Tooltip title={v}>
          <Text code style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{v}</Text>
        </Tooltip>
      ),
    },
    {
      title: 'Perfil',
      dataIndex: 'role',
      width: 110,
      render: v => <Tag color={ROLE_COLORS[v] || 'default'}>{ROLE_LABELS[v] || v}</Tag>,
    },
    {
      title: 'Relatório',
      key: 'relatorio',
      width: 210,
      render: (_, u) => {
        // Duas chaves independentes: relatório semanal e relatório mensal
        const semanal = u.recebe_relatorio !== false
        const mensal  = u.recebe_relatorio_mensal !== false
        if (!semanal && !mensal) return <Tag color="default">Desligado</Tag>
        if (!u.email) return (
          <Tooltip title="Ligado, mas o usuário não tem e-mail cadastrado — não receberá.">
            <Tag color="warning" icon={<MailOutlined />}>Sem e-mail</Tag>
          </Tooltip>
        )
        return (
          <Space size={4} wrap>
            {semanal && <Tag color="blue" icon={<MailOutlined />} style={{ marginInlineEnd: 0 }}>Semanal</Tag>}
            {mensal  && <Tag color="geekblue" icon={<MailOutlined />} style={{ marginInlineEnd: 0 }}>Mensal</Tag>}
          </Space>
        )
      },
    },
    {
      title: 'Acesso por IP',
      key: 'ip',
      width: 160,
      render: (_, u) => (
        <div>
          {IP_MODE_TAG[u.ip_mode || 'none']}
          {u.ip_mode === 'fixed' && u.allowed_ip && (
            <div style={{ fontSize: 11, color: 'var(--c-text-3)', marginTop: 2 }}>
              {u.allowed_ip}
            </div>
          )}
          {u.ip_mode === 'dynamic' && u.last_login_ip && (
            <Tooltip title={`Último acesso: ${fmtDate(u.last_login_at)}`}>
              <div style={{ fontSize: 11, color: 'var(--c-text-3)', marginTop: 2, cursor: 'help' }}>
                {u.last_login_ip}
              </div>
            </Tooltip>
          )}
        </div>
      ),
    },
    {
      title: 'Criado em',
      dataIndex: 'created_at',
      width: 120,
      render: fmtDate,
    },
    {
      title: '',
      width: 90,
      render: (_, u) => (
        <Space size={4}>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(u)} />
          <Popconfirm title="Remover este usuário?" onConfirm={() => remove(u.id)} okText="Sim" cancelText="Não">
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const inviteColumns = [
    {
      title: 'Email convidado',
      dataIndex: 'email',
      width: 260,
      ellipsis: true,
      render: v => (
        <Tooltip title={v}>
          <Text code style={{ whiteSpace: 'nowrap' }}>{v}</Text>
        </Tooltip>
      ),
    },
    {
      title: 'Empresa',
      dataIndex: 'empresa',
      width: 160,
      render: v => v || <Text style={{ color: 'var(--c-text-3)' }}>—</Text>,
    },
    {
      title: 'Perfil',
      dataIndex: 'role',
      width: 120,
      render: v => <Tag color={ROLE_COLORS[v] || 'default'}>{ROLE_LABELS[v] || v}</Tag>,
    },
    {
      title: 'Enviado por',
      dataIndex: 'invited_by_name',
      width: 140,
      render: v => v || '—',
    },
    {
      title: 'Expira em',
      dataIndex: 'expires_at',
      width: 150,
      render: v => timeLeft(v),
    },
    {
      title: 'Enviado em',
      dataIndex: 'created_at',
      width: 130,
      render: fmtDate,
    },
    {
      title: '',
      width: 110,
      render: (_, inv) => (
        <Space size={4}>
          <Tooltip title="Reenviar convite (gera novo link)">
            <Button size="small" icon={<SendOutlined />} onClick={() => resendInvite(inv)} />
          </Tooltip>
          <Popconfirm title="Cancelar este convite?" onConfirm={() => cancelInvite(inv.id)} okText="Sim" cancelText="Não">
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const tabItems = [
    {
      key: 'users',
      label: `Usuários (${users.length})`,
      children: (
        <Table
          scroll={{ x: 'max-content' }}
          columns={userColumns}
          dataSource={users}
          rowKey="id"
          loading={loading}
          size="small"
          scroll={{ x: 'max-content' }}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          style={{ borderTop: '1px solid var(--c-border-2)' }}
        />
      ),
    },
    {
      key: 'invites',
      label: (
        <span>
          Convites Pendentes
          {invites.length > 0 && (
            <Tag color="blue" style={{ marginLeft: 6, fontSize: 11 }}>{invites.length}</Tag>
          )}
        </span>
      ),
      children: (
        <Table
          scroll={{ x: 'max-content' }}
          columns={inviteColumns}
          dataSource={invites}
          rowKey="id"
          loading={loading}
          size="small"
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'Nenhum convite pendente' }}
          pagination={false}
          style={{ borderTop: '1px solid var(--c-border-2)' }}
        />
      ),
    },
  ]

  return (
    <div>
      {!hideHeader && (
        <div className="page-header">
          <h1>Usuários</h1>
          <p>Gerenciamento de acesso ao painel de telemetria</p>
        </div>
      )}

      <Card styles={{ body: { padding: 0 } }}>
        <div style={{ padding: '16px 20px', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button icon={<MailOutlined />} onClick={openInvite}>
            Convidar por Email
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>
            Novo Usuário
          </Button>
        </div>

        <Tabs
          items={tabItems}
          style={{ paddingLeft: 8 }}
          tabBarStyle={{ margin: 0, paddingLeft: 12 }}
        />
      </Card>

      {/* Modal — Criar/Editar usuário */}
      <Modal
        title={isEdit ? 'Editar Usuário' : 'Novo Usuário'}
        open={modal !== null}
        onOk={save}
        onCancel={() => setModal(null)}
        okText={isEdit ? 'Salvar' : 'Criar'}
        cancelText="Cancelar"
        confirmLoading={saving}
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Row gutter={12}>
            <Col span={14}>
              <Form.Item name="name" label="Nome Completo" rules={[{ required: true, message: 'Obrigatório' }]}>
                <Input placeholder="João Silva" />
              </Form.Item>
            </Col>
            <Col span={10}>
              <Form.Item name="role" label="Perfil" initialValue="operador">
                <Select options={ROLES} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="empresa" label="Empresa">
            <AutoComplete
              options={empresas.map(e => ({ value: e }))}
              placeholder="Selecione ou digite a empresa"
              filterOption={(input, opt) => opt.value.toLowerCase().includes(input.toLowerCase())}
              allowClear
            />
          </Form.Item>

          <Form.Item
            name="recebe_relatorio"
            label="Relatório semanal por e-mail"
            valuePropName="checked"
            initialValue={true}
            extra="Toda semana, PDF e Excel da semana anterior — só os equipamentos da empresa do usuário (administradores recebem o consolidado)."
            style={{ marginBottom: 8 }}
          >
            <Switch checkedChildren="Recebe" unCheckedChildren="Não recebe" />
          </Form.Item>
          <Form.Item
            name="recebe_relatorio_mensal"
            label="Relatório mensal por e-mail"
            valuePropName="checked"
            initialValue={true}
            extra="Todo início de mês, PDF e Excel do mês anterior, com resumo por semana e comparativo com o mês anterior. Independente do semanal."
            style={{ marginBottom: 8 }}
          >
            <Switch checkedChildren="Recebe" unCheckedChildren="Não recebe" />
          </Form.Item>
          <Form.Item
            name="email"
            label="E-mail"
            rules={[{ type: 'email', message: 'E-mail inválido' }]}
            extra={isEdit ? undefined : 'Pode deixar em branco se o login já for um e-mail: ele será usado como endereço.'}
          >
            <Input placeholder="nome@empresa.com.br" prefix={<MailOutlined />} allowClear />
          </Form.Item>

          {!isEdit && (
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item name="username" label="Login" rules={[{ required: true, message: 'Obrigatório' }]}>
                  <Input placeholder="joao.silva" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="password" label="Senha" rules={[{ required: true, message: 'Obrigatório' }, { min: 6, message: 'Mín. 6 caracteres' }]}>
                  <Input.Password placeholder="••••••••" />
                </Form.Item>
              </Col>
            </Row>
          )}

          {isEdit && (
            <Form.Item name="password" label="Nova senha (deixe em branco para não alterar)">
              <Input.Password placeholder="••••••••" />
            </Form.Item>
          )}

          <Divider style={{ margin: '4px 0 16px' }} />
          <Form.Item name="ip_mode" label="Restrição de Acesso por IP" initialValue="none">
            <Radio.Group>
              <Radio value="none"><GlobalOutlined /> Sem restrição</Radio>
              <Radio value="fixed"><LockOutlined /> IP Fixo (bloqueia outros IPs)</Radio>
              <Radio value="dynamic"><EnvironmentOutlined /> IP Dinâmico (monitora sem bloquear)</Radio>
            </Radio.Group>
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(prev, cur) => prev.ip_mode !== cur.ip_mode}>
            {({ getFieldValue }) =>
              getFieldValue('ip_mode') === 'fixed' && (
                <Form.Item
                  name="allowed_ip"
                  label="IP(s) permitido(s)"
                  rules={[{ required: true, message: 'Informe ao menos um IP' }]}
                  extra="Separe múltiplos IPs com vírgula: 1.2.3.4, 5.6.7.8"
                >
                  <Input placeholder="ex: 203.0.113.10" prefix={<LockOutlined />} />
                </Form.Item>
              )
            }
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal — Enviar convite */}
      <Modal
        title={<span><UserAddOutlined style={{ marginRight: 8 }} />Convidar Usuário por Email</span>}
        open={invModal}
        onCancel={() => { setInvModal(false); setInvResult(null) }}
        footer={invResult ? (
          <Button onClick={() => { setInvModal(false); setInvResult(null) }}>Fechar</Button>
        ) : (
          <Space>
            <Button onClick={() => { setInvModal(false); setInvResult(null) }}>Cancelar</Button>
            <Button type="primary" icon={<MailOutlined />} loading={saving} onClick={sendInvite}>
              Enviar Convite
            </Button>
          </Space>
        )}
        width={500}
      >
        {invResult ? (
          <div style={{ padding: '8px 0' }}>
            {invResult.emailSent ? (
              <Alert
                type="success"
                showIcon
                message="Email enviado com sucesso!"
                description="O convite foi enviado. Válido por 48 horas."
                style={{ marginBottom: 16 }}
              />
            ) : invResult.emailError === 'smtp_not_configured' ? (
              <Alert
                type="warning"
                showIcon
                message="SMTP não configurado"
                description="Defina as variáveis SMTP_* no servidor para envio automático. Use o link abaixo para compartilhar o convite manualmente."
                style={{ marginBottom: 16 }}
              />
            ) : (
              <Alert
                type="error"
                showIcon
                message="Falha ao enviar email"
                description={`Erro SMTP: ${invResult.emailError || 'verifique as credenciais no servidor'}. Use o link abaixo para enviar o convite manualmente.`}
                style={{ marginBottom: 16 }}
              />
            )}
            <div style={{ background: 'var(--c-bg-2, #f9f9f9)', borderRadius: 8, padding: 12, border: '1px solid var(--c-border-2)' }}>
              <div style={{ fontSize: 12, color: 'var(--c-text-3)', marginBottom: 6, fontWeight: 600 }}>
                LINK DE CONVITE (válido por 48h)
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Text
                  style={{ fontSize: 12, wordBreak: 'break-all', flex: 1, color: '#1677ff' }}
                >
                  {invResult.link}
                </Text>
                <Tooltip title="Copiar link">
                  <Button
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() => copyLink(invResult.link)}
                  />
                </Tooltip>
              </div>
            </div>
          </div>
        ) : (
          <Form form={invForm} layout="vertical" style={{ marginTop: 16 }}>
            <Form.Item
              name="email"
              label="Email do usuário"
              rules={[
                { required: true, message: 'Email obrigatório' },
                { type: 'email', message: 'Email inválido' },
              ]}
            >
              <Input prefix={<MailOutlined />} placeholder="usuario@empresa.com.br" size="large" />
            </Form.Item>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item name="role" label="Perfil" initialValue="operador">
                  <Select options={ROLES} size="large" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="empresa" label="Empresa">
                  <AutoComplete
                    options={empresas.map(e => ({ value: e }))}
                    placeholder="Empresa (opcional)"
                    filterOption={(i, o) => o.value.toLowerCase().includes(i.toLowerCase())}
                    allowClear
                    size="large"
                  />
                </Form.Item>
              </Col>
            </Row>
            <Alert
              type="info"
              showIcon
              message="O usuário receberá um link por email para criar sua própria senha e preencher nome, CPF e setor. O link expira em 48 horas."
              style={{ marginTop: 4 }}
            />
          </Form>
        )}
      </Modal>
    </div>
  )
}
