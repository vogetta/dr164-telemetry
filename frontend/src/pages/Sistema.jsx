import { useState, useEffect, useCallback } from 'react'
import {
  Tabs, Card, Table, Button, Modal, Form, Input, Switch,
  Popconfirm, Tag, message, Space, Typography, Select,
  InputNumber, Alert, Statistic, DatePicker, Checkbox,
} from 'antd'
import {
  TeamOutlined, BellOutlined, PlusOutlined,
  DeleteOutlined, EditOutlined, SendOutlined,
  CheckCircleOutlined, ToolOutlined, WarningOutlined,
  ExclamationCircleOutlined, MailOutlined, CalendarOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import Usuarios from './Usuarios'
import { authFetch } from '../utils/authFetch'
import { getUser } from '../utils/authFetch'

const { Text } = Typography

// ── Configurações Telegram ────────────────────────────────────────────────────

function TelegramConfig() {
  const [chats,   setChats]   = useState([])
  const [loading, setLoading] = useState(true)
  const [modal,   setModal]   = useState(null)   // null | 'add' | objeto
  const [saving,  setSaving]  = useState(false)
  const [testing, setTesting] = useState(null)   // id sendo testado
  const [form] = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await authFetch('/api/telegram/chats')
      if (r.ok) setChats(await r.json())
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const openAdd = () => { form.resetFields(); setModal('add') }

  const openEdit = (row) => {
    form.setFieldsValue({ empresa: row.empresa, chat_id: row.chat_id, active: row.active })
    setModal(row)
  }

  const save = async () => {
    const vals = await form.validateFields()
    setSaving(true)
    const isEdit = modal !== 'add'
    try {
      const url    = isEdit ? `/api/telegram/chats/${modal.id}` : '/api/telegram/chats'
      const method = isEdit ? 'PUT' : 'POST'
      const r = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vals),
      })
      if (r.ok) { message.success(isEdit ? 'Configuração atualizada' : 'Configuração criada'); setModal(null); load() }
      else { const d = await r.json(); message.error(d.error || 'Erro ao salvar') }
    } finally { setSaving(false) }
  }

  const remove = async (id) => {
    const r = await authFetch(`/api/telegram/chats/${id}`, { method: 'DELETE' })
    if (r.ok) { message.success('Removido'); load() }
    else message.error('Erro ao remover')
  }

  const testNotif = async (id) => {
    setTesting(id)
    try {
      const r = await authFetch(`/api/telegram/test/${id}`, { method: 'POST' })
      const d = await r.json()
      if (r.ok) message.success('Mensagem de teste enviada!')
      else message.error(d.error || 'Erro ao enviar teste')
    } finally { setTesting(null) }
  }

  const isEdit = modal !== null && modal !== 'add'

  const columns = [
    {
      title: 'Empresa / Cliente', dataIndex: 'empresa', key: 'empresa',
      render: v => <Text strong>{v}</Text>,
    },
    {
      title: 'Chat ID', dataIndex: 'chat_id', width: 160,
      render: v => <Text code style={{ fontSize: 12 }}>{v}</Text>,
    },
    {
      title: 'Status', dataIndex: 'active', width: 100,
      render: v => v
        ? <Tag color="success" icon={<CheckCircleOutlined />}>Ativo</Tag>
        : <Tag color="default">Inativo</Tag>,
    },
    {
      title: '', width: 160,
      render: (_, row) => (
        <Space size={4}>
          <Button
            size="small"
            icon={<SendOutlined />}
            loading={testing === row.id}
            onClick={() => testNotif(row.id)}
          >
            Testar
          </Button>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} />
          <Popconfirm title="Remover esta configuração?" onConfirm={() => remove(row.id)} okText="Sim" cancelText="Não">
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <div>
      <Card styles={{ body: { padding: 0 } }}>
        <div style={{ padding: '16px 20px', display: 'flex', justifyContent: 'flex-end' }}>
          <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>
            Nova Configuração
          </Button>
        </div>

        <Table
            scroll={{ x: 'max-content' }}
          columns={columns}
          dataSource={chats}
          rowKey="id"
          loading={loading}
          size="small"
          pagination={false}
          style={{ borderTop: '1px solid var(--c-border-2)' }}
        />
      </Card>

      <Modal
        title={isEdit ? 'Editar Configuração' : 'Nova Configuração Telegram'}
        open={modal !== null}
        onOk={save}
        onCancel={() => setModal(null)}
        okText={isEdit ? 'Salvar' : 'Criar'}
        cancelText="Cancelar"
        confirmLoading={saving}
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="empresa" label="Empresa / Cliente" rules={[{ required: true, message: 'Obrigatório' }]}>
            <Input placeholder="ex: Empresa XYZ (deve coincidir com o campo Empresa do equipamento)" />
          </Form.Item>
          <Form.Item
            name="chat_id"
            label="Chat ID do Telegram"
            rules={[{ required: true, message: 'Obrigatório' }]}
            extra="Pode ser ID de usuário (-123456) ou grupo (-100123456789)"
          >
            <Input placeholder="ex: -1001234567890" />
          </Form.Item>
          {isEdit && (
            <Form.Item name="active" label="Ativo" valuePropName="checked" initialValue={true}>
              <Switch />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </div>
  )
}

// ── Manutenção (super-admin) ──────────────────────────────────────────────────

function ManutencaoTab() {
  const [machines,   setMachines]   = useState([])
  const [machineId,  setMachineId]  = useState(null)
  const [days,       setDays]       = useState(90)
  const [preview,    setPreview]    = useState(null)  // { total } | null
  const [previewing, setPreviewing] = useState(false)
  const [purging,    setPurging]    = useState(false)

  useEffect(() => {
    authFetch('/api/machines/list').then(r => r.json()).then(d => {
      if (Array.isArray(d)) setMachines(d)
    })
  }, [])

  const buildQS = () => {
    const p = new URLSearchParams()
    if (machineId) p.set('machine_id', machineId)
    if (days)      p.set('older_than_days', days)
    return p.toString()
  }

  const checkCount = async () => {
    setPreviewing(true)
    setPreview(null)
    try {
      const r = await authFetch(`/api/admin/telemetry/count?${buildQS()}`)
      if (r.ok) setPreview(await r.json())
      else message.error('Erro ao consultar registros')
    } finally { setPreviewing(false) }
  }

  const executePurge = async () => {
    setPurging(true)
    try {
      const r = await authFetch(`/api/admin/telemetry?${buildQS()}`, { method: 'DELETE' })
      if (r.ok) {
        const d = await r.json()
        message.success(`${d.deleted} registros apagados (${d.telemetry} telemetria + ${d.daily_stats} consumo diário)`)
        setPreview(null)
      } else {
        const d = await r.json()
        message.error(d.error || 'Erro ao apagar registros')
      }
    } finally { setPurging(false) }
  }

  const confirmPurge = () => {
    Modal.confirm({
      title: 'Confirmar exclusão',
      icon: <ExclamationCircleOutlined style={{ color: '#faad14' }} />,
      content: (
        <div>
          <p>Serão apagados <strong style={{ color: '#cf1322' }}>{preview?.total} registros</strong> de telemetria e consumo diário.</p>
          <p style={{ color: '#595959', fontSize: 13 }}>({preview?.telemetry} eventos + {preview?.daily_stats} registros de consumo diário)</p>
          <p style={{ color: '#595959', fontSize: 13 }}>Esta ação é <strong>irreversível</strong>. Os dados não poderão ser recuperados.</p>
        </div>
      ),
      okText: 'Apagar agora',
      okButtonProps: { danger: true },
      cancelText: 'Cancelar',
      onOk: executePurge,
    })
  }

  return (
    <div style={{ maxWidth: 640 }}>
      <Alert
        type="warning"
        showIcon
        message="Ação irreversível"
        description="Os registros de telemetria apagados não podem ser recuperados. Use com cuidado."
        style={{ marginBottom: 24 }}
      />

      <Card title="Purge de Telemetria e Consumo Diário">
        <Form layout="vertical">
          <Form.Item label="Equipamento (opcional — vazio = todos os equipamentos)">
            <Select
              allowClear
              placeholder="Todos os equipamentos"
              style={{ width: '100%' }}
              value={machineId}
              onChange={v => { setMachineId(v ?? null); setPreview(null) }}
              options={machines.map(m => ({ value: m.id, label: m.name }))}
            />
          </Form.Item>

          <Form.Item
            label="Apagar registros mais antigos que"
            extra="Vazio = sem filtro de data (apaga todos os registros do escopo acima)"
          >
            <InputNumber
              min={1}
              style={{ width: 160 }}
              value={days}
              onChange={v => { setDays(v); setPreview(null) }}
              addonAfter="dias"
            />
          </Form.Item>

          <Space size={12} style={{ marginTop: 4 }}>
            <Button
              icon={<WarningOutlined />}
              onClick={checkCount}
              loading={previewing}
            >
              Verificar quantidade
            </Button>

            {preview !== null && preview.total > 0 && (
              <Button
                danger
                icon={<DeleteOutlined />}
                loading={purging}
                onClick={confirmPurge}
              >
                Apagar {preview.total} registros
              </Button>
            )}
          </Space>

          {preview !== null && (
            <div style={{ marginTop: 20 }}>
              <Statistic
                title="Registros encontrados"
                value={preview.total}
                valueStyle={{ color: preview.total > 0 ? '#cf1322' : '#52c41a' }}
                suffix={preview.total === 0 ? ' — nenhum registro no filtro' : ''}
              />
            </div>
          )}
        </Form>
      </Card>
    </div>
  )
}

// ── Relatórios por e-mail (semanal e mensal) ──────────────────────────────────

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

// O que muda entre os dois relatórios: rota, seletor de período e textos
const TIPOS_RELATORIO = {
  semanal: {
    rota: 'weekly',
    rotulo: 'SEMANA',
    titulo: 'Disparo manual — relatório semanal',
    inicial: () => dayjs().subtract(7, 'day'),
    corpo: p => ({ week: p.format('YYYY-MM-DD') }),
    periodo: p => `a semana ${p.startOf('week').format('DD/MM')}–${p.startOf('week').add(6, 'day').format('DD/MM')}`,
    jaEnviado: d => `Semana ${d.semana.tag} já havia sido enviada. Marque "reenviar" para forçar.`,
  },
  mensal: {
    rota: 'monthly',
    rotulo: 'MÊS',
    titulo: 'Disparo manual — relatório mensal',
    inicial: () => dayjs().subtract(1, 'month'),
    corpo: p => ({ month: p.format('YYYY-MM') }),
    periodo: p => `o mês de ${p.format('MMMM [de] YYYY')}`,
    jaEnviado: d => `O mês ${d.periodo.descricao} já havia sido enviado. Marque "reenviar" para forçar.`,
  },
}

function DisparoManual({ tipo, onEnviado }) {
  const T = TIPOS_RELATORIO[tipo]
  const [periodo,  setPeriodo]  = useState(T.inicial)
  const [forcar,   setForcar]   = useState(false)
  const [enviando, setEnviando] = useState(null)      // 'teste' | 'todos'

  const semanaIni = periodo.startOf('week')
  const semanaFim = semanaIni.add(6, 'day')

  const enviarTeste = async () => {
    setEnviando('teste')
    try {
      const r = await authFetch(`/api/reports/${T.rota}/send-test`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(T.corpo(periodo)),
      })
      const d = await r.json()
      if (r.ok) message.success(`Enviado para ${d.para} (${d.empresa}, ${d.periodo.descricao})`, 6)
      else message.error(d.error || 'Falha no envio de teste', 6)
    } finally { setEnviando(null) }
  }

  const enviarTodos = async () => {
    setEnviando('todos')
    try {
      const r = await authFetch(`/api/reports/${T.rota}/send`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...T.corpo(periodo), forcar }),
      })
      const d = await r.json()
      if (!r.ok) { message.error(d.error || 'Falha no disparo', 6); return }
      const enviados = d.grupos.reduce((a, g) => a + g.enviados, 0)
      const pulados  = d.grupos.filter(g => g.pulado).length
      const erros    = d.grupos.filter(g => g.erro).length
      if (erros)         message.warning(`${enviados} e-mail(s) enviado(s), ${erros} empresa(s) com erro — veja o log`, 8)
      else if (enviados) message.success(`${enviados} e-mail(s) enviado(s) para ${d.grupos.length} empresa(s)`, 6)
      else if (pulados)  message.info(T.jaEnviado(d), 6)
      else               message.info(`Nenhum destinatário: ninguém com e-mail e relatório ${tipo} ligado.`, 6)
      onEnviado?.()
    } finally { setEnviando(null) }
  }

  return (
    <Card title={<span><MailOutlined style={{ marginRight: 8 }} />{T.titulo}</span>} style={{ marginBottom: 20 }}>
      <Space size={16} wrap align="end">
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-text-3)', marginBottom: 4 }}>{T.rotulo}</div>
          {tipo === 'mensal' ? (
            <DatePicker
              picker="month"
              value={periodo}
              onChange={v => v && setPeriodo(v)}
              allowClear={false}
              style={{ width: 200 }}
              format="MMMM [de] YYYY"
              disabledDate={d => d && d.isAfter(dayjs().endOf('month'))}
              suffixIcon={<CalendarOutlined />}
            />
          ) : (
            <DatePicker
              picker="week"
              value={periodo}
              onChange={v => v && setPeriodo(v)}
              allowClear={false}
              style={{ width: 200 }}
              format={v => `${v.startOf('week').format('DD/MM')} a ${v.startOf('week').add(6, 'day').format('DD/MM/YYYY')}`}
              suffixIcon={<CalendarOutlined />}
            />
          )}
          <div style={{ fontSize: 10.5, color: 'var(--c-text-3)', marginTop: 3 }}>
            {tipo === 'mensal'
              ? `${periodo.startOf('month').format('DD/MM')} → ${periodo.endOf('month').format('DD/MM/YYYY')}`
              : `${semanaIni.format('ddd DD/MM')} → ${semanaFim.format('ddd DD/MM/YYYY')}`}
          </div>
        </div>

        <Button
          icon={<SendOutlined />}
          loading={enviando === 'teste'}
          disabled={!!enviando}
          onClick={enviarTeste}
        >
          Enviar para mim (teste)
        </Button>

        <Popconfirm
          title="Disparar para todos os destinatários?"
          description={`Todos os usuários com e-mail e relatório ${tipo} ligado receberão ${T.periodo(periodo)}.`}
          okText="Disparar"
          cancelText="Cancelar"
          onConfirm={enviarTodos}
        >
          <Button type="primary" icon={<MailOutlined />} loading={enviando === 'todos'} disabled={!!enviando}>
            Disparar para todos
          </Button>
        </Popconfirm>

        <Checkbox checked={forcar} onChange={e => setForcar(e.target.checked)}>
          reenviar mesmo se já enviado
        </Checkbox>
      </Space>
    </Card>
  )
}

function RelatoriosEmailTab() {
  const [info,    setInfo]    = useState(null)      // { config, configMensal, log }
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await authFetch('/api/reports/weekly/log')
      if (r.ok) setInfo(await r.json())
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const cfg  = info?.config
  const cfgM = info?.configMensal
  const hh   = h => `${String(h).padStart(2, '0')}:00`

  const logCols = [
    { title: 'Quando',   dataIndex: 'created_at', width: 150, render: v => v ? dayjs(v).format('DD/MM/YY HH:mm') : '—' },
    { title: 'Tipo',     dataIndex: 'tipo',       width: 95,
      render: v => v === 'mensal' ? <Tag color="geekblue">Mensal</Tag> : <Tag color="blue">Semanal</Tag> },
    { title: 'Período',  dataIndex: 'semana_tag', width: 100, render: v => <Text code>{v}</Text> },
    { title: 'Empresa',  dataIndex: 'empresa',    width: 180, ellipsis: true },
    { title: 'Enviados', dataIndex: 'enviados',   width: 90,  align: 'center',
      render: (v, row) => row.erro ? <Tag color="error">{v}</Tag> : <Tag color="success">{v}</Tag> },
    { title: 'Destinatários', dataIndex: 'destinatarios', ellipsis: true,
      render: v => <span style={{ fontSize: 12, color: 'var(--c-text-2)' }}>{v || '—'}</span> },
    { title: 'Erro', dataIndex: 'erro', width: 200, ellipsis: true,
      render: v => v ? <Text type="danger" style={{ fontSize: 12 }}>{v}</Text> : <Text style={{ color: 'var(--c-text-3)' }}>—</Text> },
  ]

  return (
    <div style={{ maxWidth: 960 }}>
      {cfg && (
        <Alert
          type={cfg.ativo ? (cfg.smtp ? 'success' : 'warning') : 'info'}
          showIcon
          style={{ marginBottom: 12 }}
          message={
            cfg.ativo
              ? `Relatório semanal: envio automático ligado — toda ${DIAS[cfg.dia]} a partir das ${hh(cfg.hora)}`
              : 'Relatório semanal: envio automático desligado'
          }
          description={
            !cfg.smtp
              ? 'SMTP_HOST não está configurado no servidor: nenhum e-mail pode sair até configurar.'
              : cfg.ativo
                ? `Próximo envio cobrirá a semana ${cfg.proximaSemana.tag} (${cfg.proximaSemana.label}). Cada usuário recebe o relatório da própria empresa; administradores recebem o consolidado. Para ligar/desligar por usuário, edite o cadastro na aba Usuários.`
                : 'Defina WEEKLY_REPORT_EMAIL=1 no servidor para ativar. O disparo manual abaixo funciona mesmo desligado.'
          }
        />
      )}

      {cfgM && (
        <Alert
          type={cfgM.ativo ? (cfgM.smtp ? 'success' : 'warning') : 'info'}
          showIcon
          style={{ marginBottom: 20 }}
          message={
            cfgM.ativo
              ? `Relatório mensal: envio automático ligado — todo dia ${cfgM.dia} a partir das ${hh(cfgM.hora)}`
              : 'Relatório mensal: envio automático desligado'
          }
          description={
            !cfgM.smtp
              ? 'SMTP_HOST não está configurado no servidor: nenhum e-mail pode sair até configurar.'
              : cfgM.ativo
                ? `Cada envio cobre o mês anterior inteiro (último mês fechado: ${cfgM.ultimoFechado.nome}), com resumo por semana e comparativo com o mês anterior. A chave do mensal é separada da do semanal no cadastro de cada usuário (aba Usuários).`
                : 'Defina MONTHLY_REPORT_EMAIL=1 no servidor para ativar (sem essa variável, o mensal acompanha o WEEKLY_REPORT_EMAIL). O disparo manual abaixo funciona mesmo desligado.'
          }
        />
      )}

      <DisparoManual tipo="semanal" onEnviado={load} />
      <DisparoManual tipo="mensal"  onEnviado={load} />

      <Card title="Histórico de envios" styles={{ body: { padding: 0 } }}>
        <Table
            scroll={{ x: 'max-content' }}
          columns={logCols}
          dataSource={info?.log || []}
          rowKey="id"
          loading={loading}
          size="small"
          pagination={false}
          locale={{ emptyText: 'Nenhum envio registrado ainda' }}
        />
      </Card>
    </div>
  )
}

// ── Página Sistema ────────────────────────────────────────────────────────────

export default function Sistema() {
  const user = getUser()
  const isAdmin = user?.role === 'admin'

  return (
    <div>
      <div className="page-header">
        <h1>Sistema</h1>
        <p>Administração de usuários e notificações de alerta</p>
      </div>

      <Tabs
        defaultActiveKey="usuarios"
        size="large"
        items={[
          {
            key: 'usuarios',
            label: <span><TeamOutlined /> Usuários</span>,
            children: <Usuarios hideHeader />,
          },
          {
            key: 'telegram',
            label: <span><BellOutlined /> Notificações Telegram</span>,
            children: <TelegramConfig />,
          },
          ...(isAdmin ? [{
            key: 'relatorio',
            label: <span><MailOutlined /> Relatórios por e-mail</span>,
            children: <RelatoriosEmailTab />,
          }, {
            key: 'manutencao',
            label: <span><ToolOutlined /> Manutenção</span>,
            children: <ManutencaoTab />,
          }] : []),
        ]}
      />
    </div>
  )
}
