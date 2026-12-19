import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, Modal, Form, Input, AutoComplete, Popconfirm,
  Tag, Badge, Space, message, Card, Row, Col,
  Statistic, Typography,
} from 'antd'
import {
  EditOutlined, DeleteOutlined, CheckOutlined,
  StopOutlined, WifiOutlined, ExclamationCircleOutlined,
  CloudServerOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { authFetch } from '../utils/authFetch'

const { Text } = Typography

function fmtDate(ts) {
  if (!ts) return '—'
  return dayjs(ts).format('DD/MM/YY HH:mm')
}

export default function Gateways() {
  const [gateways,  setGateways]  = useState([])
  const [empresas,  setEmpresas]  = useState([])
  const [loading,   setLoading]   = useState(true)
  const [editGw,    setEditGw]    = useState(null)
  const [form] = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await authFetch('/api/gateways/list')
      if (r.ok) setGateways(await r.json())
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    load()
    authFetch('/api/empresas').then(r => r.ok ? r.json() : []).then(setEmpresas)
  }, [load])

  const approve = async (gw) => {
    const r = await authFetch(`/api/gateways/${gw.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !gw.active }),
    })
    if (r.ok) { message.success(gw.active ? 'Gateway bloqueado' : 'Gateway aprovado'); load() }
    else message.error('Erro ao atualizar gateway')
  }

  const remove = async (id) => {
    const r = await authFetch(`/api/gateways/${id}`, { method: 'DELETE' })
    if (r.ok) { message.success('Gateway removido'); load() }
    else message.error('Erro ao remover')
  }

  const openEdit = (gw) => {
    setEditGw(gw)
    form.setFieldsValue({ label: gw.label || '', empresa: gw.empresa || '' })
  }

  const saveEdit = async () => {
    const vals = await form.validateFields()
    const r = await authFetch(`/api/gateways/${editGw.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: vals.label, empresa: vals.empresa }),
    })
    if (r.ok) { message.success('Gateway atualizado'); setEditGw(null); load() }
    else message.error('Erro ao salvar')
  }

  const pending = gateways.filter(g => !g.active).length
  const online  = gateways.filter(g => g.active && g.status_calc === 'online').length
  const offline = gateways.filter(g => g.active && g.status_calc !== 'online').length

  const empresaOpts = empresas.map(e => ({ value: e }))

  const columns = [
    {
      title: 'Serial / Identificação',
      key: 'sn',
      render: (_, g) => (
        <div>
          <Text strong style={{ fontFamily: "'Inter', monospace", fontSize: 13 }}>{g.serial_number}</Text>
          {g.label && <div style={{ fontSize: 12, color: 'var(--c-text-3)', marginTop: 2 }}>{g.label}</div>}
        </div>
      ),
    },
    {
      title: 'Empresa',
      dataIndex: 'empresa',
      width: 180,
      render: v => v ? <Text style={{ fontSize: 13 }}>{v}</Text> : <Text type="secondary">—</Text>,
    },
    {
      title: 'IP',
      dataIndex: 'last_ip',
      width: 150,
      render: v => {
        if (!v) return <Text type="secondary">—</Text>
        const isInternal = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.)/.test(v)
        return (
          <Space size={4} direction="vertical" style={{ gap: 0 }}>
            <Text code style={{ fontSize: 12 }}>{v}</Text>
            {isInternal && (
              <Text type="secondary" style={{ fontSize: 10 }}>IP interno (Docker/NAT)</Text>
            )}
          </Space>
        )
      },
    },
    {
      title: 'Status',
      width: 120,
      render: (_, g) => {
        if (!g.active) return <Badge status="warning" text={<span style={{ fontWeight: 500 }}>Pendente</span>} />
        if (g.status_calc === 'online') return <Badge status="success" text={<span style={{ fontWeight: 500 }}>Online</span>} />
        return <Badge status="default" text="Offline" />
      },
    },
    {
      title: 'Equipamentos',
      dataIndex: 'slave_count',
      width: 110,
      align: 'center',
      render: v => <Tag>{v || 0}</Tag>,
    },
    {
      title: 'Última Conexão',
      dataIndex: 'last_seen',
      width: 140,
      render: fmtDate,
    },
    {
      title: '',
      width: 180,
      render: (_, g) => (
        <Space size={4}>
          <Button
            size="small"
            type={g.active ? 'default' : 'primary'}
            icon={g.active ? <StopOutlined /> : <CheckOutlined />}
            onClick={() => approve(g)}
          >
            {g.active ? 'Bloquear' : 'Aprovar'}
          </Button>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(g)} />
          <Popconfirm title="Remover este gateway?" onConfirm={() => remove(g.id)} okText="Sim" cancelText="Não">
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <div>
      <div className="page-header">
        <h1>Gateways</h1>
        <p>Concentradores Modbus TCP conectados ao servidor</p>
      </div>

      <Row gutter={[16, 16]} style={{ marginBottom: 24 }} className="stagger">
        <Col xs={24} sm={8}>
          <div className="animate-fade-in-up">
            <Card size="small" styles={{ body: { padding: '18px 20px' } }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div className="stat-card-icon" style={{ background: 'rgba(250,140,22,0.1)' }}>
                  <ExclamationCircleOutlined style={{ fontSize: 22, color: '#fa8c16' }} />
                </div>
                <Statistic
                  title={<span style={{ fontSize: 12, color: 'var(--c-text-3)', fontWeight: 500 }}>Pendentes</span>}
                  value={pending}
                  valueStyle={{ color: pending > 0 ? '#fa8c16' : 'var(--c-text)', fontSize: 24, fontWeight: 700 }}
                />
              </div>
            </Card>
          </div>
        </Col>
        <Col xs={24} sm={8}>
          <div className="animate-fade-in-up">
            <Card size="small" styles={{ body: { padding: '18px 20px' } }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div className="stat-card-icon" style={{ background: 'rgba(0,185,107,0.1)' }}>
                  <WifiOutlined style={{ fontSize: 22, color: '#00b96b' }} />
                </div>
                <Statistic
                  title={<span style={{ fontSize: 12, color: 'var(--c-text-3)', fontWeight: 500 }}>Online</span>}
                  value={online}
                  valueStyle={{ color: '#00b96b', fontSize: 24, fontWeight: 700 }}
                />
              </div>
            </Card>
          </div>
        </Col>
        <Col xs={24} sm={8}>
          <div className="animate-fade-in-up">
            <Card size="small" styles={{ body: { padding: '18px 20px' } }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div className="stat-card-icon" style={{ background: 'rgba(139,141,151,0.1)' }}>
                  <CloudServerOutlined style={{ fontSize: 22, color: '#8b8d97' }} />
                </div>
                <Statistic
                  title={<span style={{ fontSize: 12, color: 'var(--c-text-3)', fontWeight: 500 }}>Offline</span>}
                  value={offline}
                  valueStyle={{ color: offline > 0 ? '#8b8d97' : 'var(--c-text)', fontSize: 24, fontWeight: 700 }}
                />
              </div>
            </Card>
          </div>
        </Col>
      </Row>

      <Card styles={{ body: { padding: 0 } }}>
        <Table
            scroll={{ x: 'max-content' }}
          columns={columns}
          dataSource={gateways}
          rowKey="id"
          loading={loading}
          size="small"
          pagination={{ pageSize: 20, showSizeChanger: false }}
        />
      </Card>

      <Modal
        title="Editar Gateway"
        open={!!editGw}
        onOk={saveEdit}
        onCancel={() => setEditGw(null)}
        okText="Salvar"
        cancelText="Cancelar"
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item label="Serial Number">
            <Input value={editGw?.serial_number} disabled />
          </Form.Item>
          <Form.Item name="empresa" label="Empresa / Cliente">
            <AutoComplete
              options={empresaOpts}
              placeholder="Selecione ou digite o nome da empresa"
              filterOption={(input, opt) => opt.value.toLowerCase().includes(input.toLowerCase())}
              allowClear
            />
          </Form.Item>
          <Form.Item name="label" label="Identificação / Nome">
            <Input placeholder="ex: Linha 1 — Piso A" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
