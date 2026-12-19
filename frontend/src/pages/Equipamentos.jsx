import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, Modal, Form, Input, Select, AutoComplete, Drawer,
  Popconfirm, Tag, Space, message, Card, Row, Col,
  Typography, Divider, Descriptions, Badge,
} from 'antd'
import {
  PlusOutlined, EditOutlined, DeleteOutlined,
  SearchOutlined, EyeOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { authFetch } from '../utils/authFetch'

const { Text } = Typography
const TIPOS = ['CFW500', 'CFW300', 'SSW07']

function getStoredUserObj() {
  try { return JSON.parse(localStorage.getItem('usuario') || '{}')?.user || {} } catch { return {} }
}

function getUserRole() {
  return getStoredUserObj().role || 'operador'
}

const CAN_EDIT_ROLES = ['admin', 'tecnico']

function fmtDate(ts) {
  if (!ts) return '—'
  return dayjs(ts).format('DD/MM/YY HH:mm')
}

function fmt(v, dec = 1) {
  const n = parseFloat(v)
  return isNaN(n) ? '—' : n.toFixed(dec)
}

function acOpts(arr) {
  return arr.map(v => ({ value: v }))
}

function acFilter(input, opt) {
  return opt.value.toLowerCase().includes(input.toLowerCase())
}

export default function Equipamentos() {
  const [machines,   setMachines]   = useState([])
  const [gateways,   setGateways]   = useState([])
  const [statusMap,  setStatusMap]  = useState({})
  const [empresas,   setEmpresas]   = useState([])
  const [grupos,     setGrupos]     = useState([])
  const [setores,    setSetores]    = useState([])
  const [loading,    setLoading]    = useState(true)
  const [modal,      setModal]      = useState(null)
  const [saving,     setSaving]     = useState(false)
  const [detail,     setDetail]     = useState(null)
  const [search,     setSearch]     = useState('')
  const [filterType, setFilterType] = useState(null)
  const [form] = Form.useForm()
  const canEdit  = CAN_EDIT_ROLES.includes(getUserRole())
  const isAdmin  = getUserRole() === 'admin'
  const userObj  = getStoredUserObj()

  // Observa o campo empresa no formulário para filtrar gateways dinamicamente
  const empresaWatch = Form.useWatch('empresa', form)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [mRes, gRes, sRes] = await Promise.all([
        authFetch('/api/machines/list'),
        authFetch('/api/gateways/list'),
        authFetch('/api/status'),
      ])
      if (mRes.ok) setMachines(await mRes.json())
      if (gRes.ok) setGateways((await gRes.json()).filter(g => g.active))
      if (sRes.ok) setStatusMap(await sRes.json())
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    load()
    // Carrega listas para autocomplete
    Promise.all([
      authFetch('/api/empresas').then(r => r.ok ? r.json() : []),
      authFetch('/api/grupos').then(r => r.ok ? r.json() : []),
      authFetch('/api/setores').then(r => r.ok ? r.json() : []),
    ]).then(([e, g, s]) => { setEmpresas(e); setGrupos(g); setSetores(s) })
  }, [load])

  const openAdd = () => {
    setModal('add')
    form.resetFields()
    // Pré-preenche empresa para usuários não-admin
    if (!isAdmin && userObj.empresa) {
      form.setFieldValue('empresa', userObj.empresa)
    }
  }

  const openEdit = (m) => {
    setModal(m)
    form.setFieldsValue({
      name:        m.name,
      empresa:     m.empresa,
      sector:      m.sector,
      device_type: m.device_type,
      custo_kwh:   m.custo_kwh,
      grupo:       m.grupo,
    })
  }

  // Gateways filtrados pela empresa selecionada no formulário
  const gwOptions = gateways
    .filter(g => !empresaWatch || !g.empresa || g.empresa === empresaWatch)
    .map(g => ({
      value: g.serial_number,
      label: g.label ? `${g.serial_number} — ${g.label}` : g.serial_number,
    }))

  const onGatewayChange = (sn) => {
    const slaveId = form.getFieldValue('slave_id') || 1
    form.setFieldValue('lora_id', sn ? `${sn}:${slaveId}` : '')
  }

  const onSlaveChange = (e) => {
    const gw = form.getFieldValue('gateway_id')
    if (gw) form.setFieldValue('lora_id', `${gw}:${e.target.value}`)
  }

  const save = async () => {
    const vals = await form.validateFields()
    setSaving(true)
    try {
      const isEdit = modal !== 'add'
      const url    = isEdit ? `/api/machines/${modal.id}` : '/api/machines'
      const method = isEdit ? 'PUT' : 'POST'
      const r = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vals),
      })
      if (r.ok) {
        message.success(isEdit ? 'Equipamento atualizado' : 'Equipamento cadastrado')
        setModal(null)
        load()
        // Recarrega grupos/setores para incluir novos valores
        authFetch('/api/grupos').then(r => r.ok ? r.json() : []).then(setGrupos)
        authFetch('/api/setores').then(r => r.ok ? r.json() : []).then(setSetores)
      } else {
        const d = await r.json()
        message.error(d.error || 'Erro ao salvar')
      }
    } finally { setSaving(false) }
  }

  const remove = async (id) => {
    const r = await authFetch(`/api/machines/${id}`, { method: 'DELETE' })
    if (r.ok) { message.success('Equipamento removido'); load() }
    else message.error('Erro ao remover')
  }

  const ONLINE_MS = 3 * 60 * 1000
  const isOnline = (ts) => ts && (Date.now() - new Date(ts).getTime() < ONLINE_MS)

  const filtered = machines.filter(m => {
    if (search && !m.name.toLowerCase().includes(search.toLowerCase()) && !m.lora_id?.toLowerCase().includes(search.toLowerCase())) return false
    if (filterType && m.device_type !== filterType) return false
    return true
  })

  const columns = [
    {
      title: 'Equipamento',
      key: 'name',
      render: (_, m) => (
        <div>
          <Text strong style={{ fontSize: 13 }}>{m.name}</Text>
          <div style={{ fontSize: 11, color: 'var(--c-text-3)', fontFamily: "'Inter', monospace" }}>{m.lora_id}</div>
        </div>
      ),
    },
    { title: 'Empresa', dataIndex: 'empresa', width: 150, render: v => v || <Text type="secondary">—</Text> },
    { title: 'Grupo', dataIndex: 'grupo', width: 110, render: v => v || <Text type="secondary">—</Text> },
    { title: 'Setor', dataIndex: 'sector', width: 110, render: v => v || <Text type="secondary">—</Text> },
    { title: 'Tipo', dataIndex: 'device_type', width: 90, render: v => <Tag>{v}</Tag> },
    {
      title: 'Status', width: 110, key: 'status',
      render: (_, m) => {
        const tel = statusMap[m.lora_id]
        const on = isOnline(tel?.last_seen || m.last_seen)
        if (!on) return <Badge status="default" text="Offline" />
        const s = tel?.status
        if (s === 4) return <Badge status="error" text="Falha" />
        if (s >= 1)  return <Badge status="success" text="Operando" />
        return <Badge status="warning" text="Parado" />
      },
    },
    {
      title: 'Gateway', dataIndex: 'gateway_id', width: 150,
      render: v => v ? <Text code style={{ fontSize: 11 }}>{v}</Text> : '—',
    },
    { title: 'Slave', dataIndex: 'slave_id', width: 70, align: 'center' },
    {
      title: 'kWh', key: 'kwh', width: 90, align: 'right',
      render: (_, m) => fmt(statusMap[m.lora_id]?.kwh_acumulado ?? m.kwh_acumulado, 1),
    },
    {
      title: '', width: canEdit ? 120 : 90,
      render: (_, m) => (
        <Space size={4}>
          <Button size="small" icon={<EyeOutlined />} onClick={() => setDetail(m)}>Detalhes</Button>
          {canEdit && <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(m)} />}
          {canEdit && (
            <Popconfirm title="Remover equipamento?" onConfirm={() => remove(m.id)} okText="Sim" cancelText="Não">
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  const isEdit = modal !== null && modal !== 'add'
  const detailTel = detail ? statusMap[detail.lora_id] : null

  return (
    <div>
      <div className="page-header">
        <h1>Equipamentos</h1>
        <p>Cadastro e monitoramento de inversores e soft-starters</p>
      </div>

      <Card styles={{ body: { padding: 0 } }}>
        <div style={{ padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Space size={8} wrap>
            <Input
              placeholder="Buscar por nome ou ID..."
              prefix={<SearchOutlined style={{ color: 'var(--c-text-3)' }} />}
              value={search}
              onChange={e => setSearch(e.target.value)}
              allowClear
              style={{ width: 240 }}
            />
            <Select
              placeholder="Tipo"
              allowClear
              value={filterType}
              onChange={setFilterType}
              options={TIPOS.map(t => ({ value: t, label: t }))}
              style={{ width: 120 }}
            />
          </Space>
          {canEdit && (
            <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>
              Novo Equipamento
            </Button>
          )}
        </div>

        <Table
            scroll={{ x: 'max-content' }}
          columns={columns}
          dataSource={filtered}
          rowKey="id"
          loading={loading}
          size="small"
          pagination={{ pageSize: 20, showSizeChanger: false }}
          style={{ borderTop: '1px solid var(--c-border-2)' }}
        />
      </Card>

      {/* Detail Drawer */}
      <Drawer
        title={detail?.name || 'Detalhes'}
        open={!!detail}
        onClose={() => setDetail(null)}
        width={420}
      >
        {detail && (
          <div>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="ID (lora_id)">{detail.lora_id}</Descriptions.Item>
              <Descriptions.Item label="Empresa">{detail.empresa || '—'}</Descriptions.Item>
              <Descriptions.Item label="Grupo">{detail.grupo || '—'}</Descriptions.Item>
              <Descriptions.Item label="Setor">{detail.sector || '—'}</Descriptions.Item>
              <Descriptions.Item label="Tipo">{detail.device_type}</Descriptions.Item>
              <Descriptions.Item label="Gateway">{detail.gateway_id || '—'}</Descriptions.Item>
              <Descriptions.Item label="Slave ID">{detail.slave_id}</Descriptions.Item>
              <Descriptions.Item label="Custo/kWh">R$ {parseFloat(detail.custo_kwh || 0.75).toFixed(2)}</Descriptions.Item>
            </Descriptions>

            {detailTel && Object.keys(detailTel).length > 0 ? (
              <>
                <Divider orientation="left" style={{ fontSize: 13 }}>Última Telemetria</Divider>
                <Descriptions column={2} size="small" bordered>
                  {detailTel.freq_hz !== undefined && (
                    <Descriptions.Item label="Frequência">{fmt(detailTel.freq_hz)} Hz</Descriptions.Item>
                  )}
                  {detailTel.current_a !== undefined && (
                    <Descriptions.Item label="Corrente">{fmt(detailTel.current_a)} A</Descriptions.Item>
                  )}
                  {(detailTel.power_kw ?? detailTel.potencia_estimada_kw) !== undefined && (
                    <Descriptions.Item label="Potência">{fmt(detailTel.power_kw ?? detailTel.potencia_estimada_kw, 2)} kW</Descriptions.Item>
                  )}
                  {detailTel.heatsink_temp_c !== undefined && (
                    <Descriptions.Item label="Temperatura">{fmt(detailTel.heatsink_temp_c, 0)} °C</Descriptions.Item>
                  )}
                  {detailTel.dc_link_v !== undefined && (
                    <Descriptions.Item label="Link DC">{fmt(detailTel.dc_link_v, 0)} V</Descriptions.Item>
                  )}
                  {detailTel.ac_input_v !== undefined && (
                    <Descriptions.Item label="Tensão AC">{fmt(detailTel.ac_input_v, 0)} V</Descriptions.Item>
                  )}
                </Descriptions>

                <Divider orientation="left" style={{ fontSize: 13 }}>Acumuladores</Divider>
                <Descriptions column={1} size="small" bordered>
                  <Descriptions.Item label="Horímetro">
                    {detailTel.horimetro_horas ?? 0}h {detailTel.horimetro_minutos ?? 0}min
                  </Descriptions.Item>
                  <Descriptions.Item label="kWh Acumulado">
                    {fmt(detailTel.kwh_acumulado ?? detail.kwh_acumulado, 2)} kWh
                  </Descriptions.Item>
                  <Descriptions.Item label="Custo Estimado">
                    R$ {fmt(detailTel.custo_reais ?? 0, 2)}
                  </Descriptions.Item>
                </Descriptions>
              </>
            ) : (
              <div style={{ textAlign: 'center', padding: 32, color: 'var(--c-text-3)' }}>
                Nenhuma telemetria disponível
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Add/Edit Modal */}
      <Modal
        title={isEdit ? 'Editar Equipamento' : 'Novo Equipamento'}
        open={modal !== null}
        onOk={save}
        onCancel={() => setModal(null)}
        okText="Salvar"
        cancelText="Cancelar"
        confirmLoading={saving}
        width={520}
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Row gutter={12}>
            <Col span={14}>
              <Form.Item name="name" label="Nome" rules={[{ required: true, message: 'Obrigatório' }]}>
                <Input placeholder="ex: Compressor #1" />
              </Form.Item>
            </Col>
            <Col span={10}>
              <Form.Item name="device_type" label="Tipo" initialValue="CFW500">
                <Select options={TIPOS.map(t => ({ value: t, label: t }))} />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="empresa" label="Empresa">
            <AutoComplete
              options={acOpts(empresas)}
              placeholder="Selecione ou digite a empresa"
              filterOption={acFilter}
              allowClear
              disabled={!isAdmin && !!userObj.empresa}
            />
          </Form.Item>

          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="grupo" label="Grupo">
                <AutoComplete
                  options={acOpts(grupos)}
                  placeholder="ex: Compressores, Bombas..."
                  filterOption={acFilter}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="sector" label="Setor">
                <AutoComplete
                  options={acOpts(setores)}
                  placeholder="ex: Produção, Utilidades..."
                  filterOption={acFilter}
                  allowClear
                />
              </Form.Item>
            </Col>
          </Row>

          {!isEdit && (
            <>
              <Divider style={{ margin: '4px 0 16px' }} />
              <Row gutter={12}>
                <Col span={14}>
                  <Form.Item name="gateway_id" label="Gateway" rules={[{ required: true, message: 'Selecione o gateway' }]}>
                    <Select
                      placeholder={empresaWatch ? `Gateways de "${empresaWatch}"` : 'Selecione'}
                      options={gwOptions}
                      onChange={onGatewayChange}
                      showSearch
                      filterOption={(input, opt) => opt.label?.toLowerCase().includes(input.toLowerCase())}
                    />
                  </Form.Item>
                </Col>
                <Col span={10}>
                  <Form.Item name="slave_id" label="Slave ID (Modbus)" initialValue={1}>
                    <Input type="number" min={1} max={247} onChange={onSlaveChange} />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="lora_id" label="ID Gerado" rules={[{ required: true }]}>
                <Input disabled style={{ fontFamily: "'Inter', monospace" }} />
              </Form.Item>
            </>
          )}

          <Form.Item name="custo_kwh" label="Custo por kWh (R$)" initialValue={0.75}>
            <Input type="number" step={0.01} min={0} style={{ width: 140 }} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
