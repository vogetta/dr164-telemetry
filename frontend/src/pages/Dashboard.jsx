import { useState, useEffect, useCallback } from 'react'
import { Row, Col, Card, Statistic, Empty, Spin, Tooltip, Modal, Button, Popconfirm, message, Select } from 'antd'
import {
  WifiOutlined, ThunderboltOutlined,
  WarningOutlined, ClockCircleOutlined,
  SettingOutlined, DeleteOutlined, BulbOutlined, BarChartOutlined, ToolOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTheme } from '../ThemeContext'
import { authFetch, getUser } from '../utils/authFetch'
import { CFW500_FAULTS, CFW500_ALARMS, SSW07_ERRORS } from '../utils/faultCodes'

const ONLINE_MS = 3 * 60 * 1000

// ── Helpers ───────────────────────────────────────────────────────────────────

function getUserRole() {
  try { return JSON.parse(localStorage.getItem('usuario') || '{}')?.user?.role || 'operador' } catch { return 'operador' }
}
const CAN_EDIT_ROLES = ['admin', 'tecnico']

function isOnline(ts) {
  if (!ts) return false
  return Date.now() - new Date(ts).getTime() < ONLINE_MS
}

function statusInfo(status) {
  if (status === 4) return { label: 'Falha',       color: '#f5222d' }
  if (status >= 1)  return { label: 'Em Operação', color: '#00b96b' }
  return                   { label: 'Parado',      color: '#8b8d97' }
}

function fmt(v, dec = 1) {
  const n = parseFloat(v)
  return isNaN(n) ? '—' : n.toFixed(dec)
}

function padCode(v, prefix, digits = 3) {
  return v > 0 ? `${prefix}${String(v).padStart(digits, '0')}` : null
}

// ── Modal de parâmetros completo ──────────────────────────────────────────────

function ParamRow({ label, value, alert }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
      padding: '6px 10px', borderRadius: 6,
      background: alert ? 'rgba(245,34,45,0.05)' : 'transparent',
      border: `1px solid ${alert ? '#ffa39e' : 'transparent'}`,
      marginBottom: 3,
    }}>
      <span style={{ fontSize: 12, color: 'var(--c-text-2)', flexShrink: 0, marginRight: 8 }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 600, color: alert ? '#cf1322' : 'var(--c-text)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </span>
    </div>
  )
}

function SectionTitle({ children }) {
  return (
    <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--c-text-3)', textTransform: 'uppercase', letterSpacing: '0.6px', margin: '14px 0 6px', paddingBottom: 4, borderBottom: '1px solid var(--c-border-2)' }}>
      {children}
    </div>
  )
}

function ParametrosModal({ open, onClose, machine, tel, isSSW, onResetHorimetro }) {
  if (!open) return null
  const canEdit = CAN_EDIT_ROLES.includes(getUserRole())

  const erroRows = isSSW ? [
    { label: 'Erro atual (P020)',  raw: tel?.current_error, prefix: 'E', digits: 3, dict: SSW07_ERRORS },
    { label: 'Último erro (P014)', raw: tel?.error_1,       prefix: 'E', digits: 3, dict: SSW07_ERRORS },
    { label: '2º erro (P015)',     raw: tel?.error_2,       prefix: 'E', digits: 3, dict: SSW07_ERRORS },
    { label: '3º erro (P016)',     raw: tel?.error_3,       prefix: 'E', digits: 3, dict: SSW07_ERRORS },
    { label: '4º erro (P017)',     raw: tel?.error_4,       prefix: 'E', digits: 3, dict: SSW07_ERRORS },
  ] : [
    { label: 'Falha ativa (P049)',  raw: tel?.fault_code,  prefix: 'F', digits: 4, dict: CFW500_FAULTS },
    { label: 'Alarme ativo (P048)', raw: tel?.alarm_code,  prefix: 'A', digits: 4, dict: CFW500_ALARMS },
    {
      label: 'Última Falha (P050)', raw: tel?.fault_h1, prefix: 'F', digits: 4, dict: CFW500_FAULTS,
      detail: { current_a: tel?.last_fault_current_a, dc_v: tel?.last_fault_dc_v, freq_hz: tel?.last_fault_freq_hz, temp_c: tel?.last_fault_temp_c },
    },
    {
      label: '2ª Falha (P060)', raw: tel?.fault_h2, prefix: 'F', digits: 4, dict: CFW500_FAULTS,
      detail: { current_a: tel?.fault2_current_a, dc_v: tel?.fault2_dc_v, freq_hz: tel?.fault2_freq_hz, temp_c: tel?.fault2_temp_c },
    },
    {
      label: '3ª Falha (P070)', raw: tel?.fault_h3, prefix: 'F', digits: 4, dict: CFW500_FAULTS,
      detail: { current_a: tel?.fault3_current_a, dc_v: tel?.fault3_dc_v, freq_hz: tel?.fault3_freq_hz, temp_c: tel?.fault3_temp_c },
    },
  ]

  return (
    <Modal
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <SettingOutlined style={{ color: '#8b8d97' }} />
          <span>{machine.name} — Parâmetros</span>
        </div>
      }
      open={open}
      onCancel={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          {canEdit ? (
            <Popconfirm
              title="Zerar horímetro?"
              description="O contador será resetado para 0h. Confirma?"
              onConfirm={onResetHorimetro}
              okText="Sim, Zerar"
              cancelText="Cancelar"
              okButtonProps={{ danger: true }}
            >
              <Button danger size="small" icon={<DeleteOutlined />}>Zerar Horímetro</Button>
            </Popconfirm>
          ) : <span />}
          <Button onClick={onClose}>Fechar</Button>
        </div>
      }
      width={480}
    >
      {/* ── Leituras ── */}
      <SectionTitle>Leituras</SectionTitle>
      {isSSW ? (<>
        <ParamRow label="Corrente motor (P003)" value={`${fmt(tel?.current_a)} A`} />
        <ParamRow label="Potência aparente (P011)" value={`${fmt(tel?.apparent_kva, 1)} kVA`} />
        <ParamRow label="Temperatura (P081)" value={`${fmt(tel?.temperature_c, 0)} °C`} />
        <ParamRow label="Corrente R (P030)" value={`${fmt(tel?.current_r)} A`} />
        <ParamRow label="Corrente S (P031)" value={`${fmt(tel?.current_s)} A`} />
        <ParamRow label="Corrente T (P032)" value={`${fmt(tel?.current_t)} A`} />
        <ParamRow label="Estado (P006)" value={tel?.p006_label || '—'} />
      </>) : (<>
        <ParamRow label="Frequência (P002)" value={`${fmt(tel?.freq_hz)} Hz`} />
        <ParamRow label="Setpoint (P001)" value={`${fmt(tel?.setpoint_hz)} Hz`} />
        <ParamRow label="Corrente (P003)" value={`${fmt(tel?.current_a)} A`} />
        <ParamRow label="Tensão CA estimada" value={`${fmt(tel?.ac_input_v ?? tel?.dc_link_v, 0)} V`} />
        <ParamRow label="Link DC (P004)" value={`${fmt(tel?.dc_link_v, 0)} V`} />
        <ParamRow label="Potência (P010)" value={`${fmt(tel?.power_kw, 2)} kW`} />
        <ParamRow label="Torque (P009)" value={`${fmt(tel?.torque_pct, 0)} %`} />
        <ParamRow label="Temperatura dissipador (P030)" value={`${fmt(tel?.heatsink_temp_c, 0)} °C`} />
      </>)}

      {/* ── Energia ── */}
      <SectionTitle>Energia</SectionTitle>
      <ParamRow label="Horímetro" value={`${tel?.horimetro_horas ?? 0}h ${tel?.horimetro_minutos ?? 0}m`} />
      <ParamRow label="kWh Acumulado" value={`${fmt(tel?.kwh_acumulado, 2)} kWh`} />
      <ParamRow label="Custo Estimado" value={`R$ ${fmt(tel?.custo_reais, 2)}`} />

      {/* ── Falhas / Erros ── */}
      <SectionTitle>Falhas e Erros</SectionTitle>
      {erroRows.map(r => {
        const code = padCode(r.raw, r.prefix, r.digits)
        const desc = r.raw > 0 ? (r.dict[r.raw] || null) : null
        const hasError = !!code
        const detailItems = r.detail && hasError ? [
          r.detail.current_a != null && { k: 'Corrente', v: `${fmt(r.detail.current_a)} A` },
          r.detail.dc_v      != null && { k: 'Link DC',  v: `${fmt(r.detail.dc_v, 0)} V` },
          r.detail.freq_hz   != null && { k: 'Freq.',    v: `${fmt(r.detail.freq_hz)} Hz` },
          r.detail.temp_c    != null && { k: 'Temp.',    v: `${fmt(r.detail.temp_c, 0)} °C` },
        ].filter(Boolean) : []
        return (
          <div key={r.label} style={{
            padding: '6px 10px', borderRadius: 6, marginBottom: 3,
            background: hasError ? 'rgba(245,34,45,0.05)' : 'transparent',
            border: `1px solid ${hasError ? '#ffa39e' : 'transparent'}`,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--c-text-2)' }}>{r.label}</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: hasError ? '#cf1322' : 'var(--c-text-3)', fontVariantNumeric: 'tabular-nums' }}>
                {code || '—'}
              </span>
            </div>
            {desc && <div style={{ fontSize: 11, color: '#cf1322', marginTop: 2, lineHeight: 1.4 }}>{desc}</div>}
            {detailItems.length > 0 && (
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 5 }}>
                {detailItems.map(({ k, v }) => (
                  <span key={k} style={{ fontSize: 11, color: 'var(--c-text-3)' }}>
                    {k}: <strong style={{ color: 'var(--c-text-2)' }}>{v}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </Modal>
  )
}

// ── Card de equipamento ───────────────────────────────────────────────────────

function MachineCard({ machine, tel, onToggle }) {
  const online   = isOnline(tel?.last_seen || machine.last_seen)
  const si       = tel?.status !== undefined ? statusInfo(tel.status) : null
  const [showParams, setShowParams] = useState(false)
  const isSSW    = machine.device_type === 'SSW07'
  const navigate = useNavigate()
  const canEdit  = CAN_EDIT_ROLES.includes(getUserRole())

  const handleResetHorimetro = async () => {
    try {
      const r = await authFetch(`/api/machines/${machine.id}/reset-horimetro`, { method: 'POST' })
      if (r.ok) message.success('Horímetro zerado com sucesso')
      else message.error('Erro ao zerar horímetro')
    } catch { message.error('Erro de conexão') }
    setShowParams(false)
  }

  const handleToggleManutencao = async () => {
    try {
      const r = await authFetch(`/api/machines/${machine.id}/manutencao`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ em_manutencao: !machine.em_manutencao }),
      })
      if (r.ok) onToggle?.()
      else message.error('Erro ao atualizar manutenção')
    } catch { message.error('Erro de conexão') }
  }

  const statusColor = !online ? '#8b8d97' : (si?.color || '#8b8d97')
  const statusLabel = !online ? 'Offline' : (si?.label || 'Aguardando')

  const metricLabel = { fontSize: 10, color: 'var(--c-text-3)', marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.3px', fontWeight: 600 }
  const metricValue = { fontSize: 16, fontWeight: 700, color: 'var(--c-text)', lineHeight: 1.2 }

  // Alerta de falha ativa (com descrição)
  let faultNode = null
  if (online && !isSSW && tel?.fault_code > 0) {
    const desc = CFW500_FAULTS[tel.fault_code]
    faultNode = (
      <div style={{ margin: '0 14px 10px', padding: '5px 10px', background: '#fff1f0', border: '1px solid #ffa39e', borderRadius: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <WarningOutlined style={{ color: '#cf1322', fontSize: 12 }} />
          <span style={{ color: '#cf1322', fontSize: 12, fontWeight: 700 }}>
            F{String(tel.fault_code).padStart(4, '0')}
          </span>
        </div>
        {desc && <div style={{ fontSize: 11, color: '#cf1322', marginTop: 2, lineHeight: 1.3 }}>{desc}</div>}
      </div>
    )
  } else if (online && !isSSW && tel?.alarm_code > 0 && !tel?.fault_code) {
    const desc = CFW500_ALARMS[tel.alarm_code]
    faultNode = (
      <div style={{ margin: '0 14px 10px', padding: '5px 10px', background: '#fffbe6', border: '1px solid #ffe58f', borderRadius: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <WarningOutlined style={{ color: '#d48806', fontSize: 12 }} />
          <span style={{ color: '#d48806', fontSize: 12, fontWeight: 700 }}>
            A{String(tel.alarm_code).padStart(4, '0')}
          </span>
        </div>
        {desc && <div style={{ fontSize: 11, color: '#d48806', marginTop: 2, lineHeight: 1.3 }}>{desc}</div>}
      </div>
    )
  } else if (online && isSSW && tel?.current_error > 0) {
    const desc = SSW07_ERRORS[tel.current_error]
    faultNode = (
      <div style={{ margin: '0 14px 10px', padding: '5px 10px', background: '#fff1f0', border: '1px solid #ffa39e', borderRadius: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <WarningOutlined style={{ color: '#cf1322', fontSize: 12 }} />
          <span style={{ color: '#cf1322', fontSize: 12, fontWeight: 700 }}>
            {tel.p006_label || `E${String(tel.current_error).padStart(3, '0')}`}
          </span>
        </div>
        {desc && <div style={{ fontSize: 11, color: '#cf1322', marginTop: 2, lineHeight: 1.3 }}>{desc}</div>}
      </div>
    )
  }

  return (
    <div className="animate-fade-in-up" style={{ height: '100%' }}>
      <ParametrosModal open={showParams} onClose={() => setShowParams(false)} machine={machine} tel={tel} isSSW={isSSW} onResetHorimetro={handleResetHorimetro} />

      <div style={{
        borderRadius: 10,
        border: '1px solid var(--c-border-2)',
        overflow: 'hidden',
        background: 'var(--c-bg)',
        boxShadow: 'var(--c-card-shadow)',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        opacity: online ? 1 : 0.65,
        transition: 'all 0.3s ease',
      }}>

        {/* ── Status bar ── */}
        <div style={{ background: statusColor, padding: '7px 14px', display: 'flex', alignItems: 'center', gap: 7 }}>
          <div style={{ width: 7, height: 7, borderRadius: '50%', background: 'rgba(255,255,255,0.75)', flexShrink: 0 }} />
          <span style={{ color: '#fff', fontSize: 11, fontWeight: 700, letterSpacing: '0.6px', textTransform: 'uppercase' }}>
            {statusLabel}
          </span>
        </div>

        {/* ── Banner manutenção ── */}
        {machine.em_manutencao && (
          <div style={{ background: '#faad14', padding: '4px 14px', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ToolOutlined style={{ color: '#fff', fontSize: 11 }} />
            <span style={{ color: '#fff', fontSize: 11, fontWeight: 700, letterSpacing: '0.5px', textTransform: 'uppercase' }}>
              Em Manutenção
            </span>
          </div>
        )}

        {/* ── Nome ── */}
        <div style={{ padding: '11px 14px 0' }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--c-text)', lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {machine.name}
          </div>
          <div style={{ fontSize: 11, color: 'var(--c-text-3)', marginTop: 3 }}>
            {machine.sector || 'Geral'} · {machine.device_type}
          </div>
        </div>

        {/* ── Informações / Telemetria ── */}
        <div style={{ padding: '12px 14px', flex: 1 }}>
          {isSSW ? (
            <Row gutter={[10, 12]}>
              <Col span={8}>
                <div style={metricLabel}>Corr (A)</div>
                <div style={metricValue}>{fmt(tel?.current_a)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>KVA Saída</div>
                <div style={metricValue}>{fmt(tel?.apparent_kva, 1)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>Temp (°C)</div>
                <div style={metricValue}>{fmt(tel?.temperature_c, 0)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>Corr R (A)</div>
                <div style={metricValue}>{fmt(tel?.current_r)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>Corr S (A)</div>
                <div style={metricValue}>{fmt(tel?.current_s)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>Corr T (A)</div>
                <div style={metricValue}>{fmt(tel?.current_t)}</div>
              </Col>
            </Row>
          ) : (
            /* CFW500 — coluna a coluna: Freq/SP | Temp/POT | Corr/Tensão */
            <Row gutter={[10, 12]}>
              <Col span={8}>
                <div style={metricLabel}>Freq (Hz)</div>
                <div style={metricValue}>{fmt(tel?.freq_hz)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>Temp (°C)</div>
                <div style={metricValue}>{fmt(tel?.heatsink_temp_c, 0)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>Corr (A)</div>
                <div style={metricValue}>{fmt(tel?.current_a)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>SP (Hz)</div>
                <div style={metricValue}>{fmt(tel?.setpoint_hz)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>Pot (kW)</div>
                <div style={metricValue}>{fmt(tel?.power_kw, 2)}</div>
              </Col>
              <Col span={8}>
                <div style={metricLabel}>Tensão (V)</div>
                <div style={metricValue}>{fmt(tel?.ac_input_v ?? tel?.dc_link_v, 0)}</div>
              </Col>
            </Row>
          )}
        </div>

        {/* ── Alerta de falha ── */}
        {faultNode}

        {/* ── Rodapé: horímetro | kWh | engrenagem ── */}
        <div style={{
          padding: '8px 14px',
          borderTop: '1px solid var(--c-border-2)',
          display: 'flex',
          alignItems: 'center',
          gap: 4,
        }}>
          <span style={{ flex: 1, fontSize: 11, color: 'var(--c-text-3)', display: 'flex', alignItems: 'center', gap: 4 }}>
            <ClockCircleOutlined style={{ fontSize: 11 }} />
            {tel?.horimetro_horas ?? 0}h {tel?.horimetro_minutos ?? 0}m
          </span>
          <Tooltip title={`kWh acumulado: ${fmt(tel?.kwh_acumulado ?? machine.kwh_acumulado, 2)}`}>
            <span style={{ fontSize: 11, color: 'var(--c-text-3)' }}>
              {fmt(tel?.kwh_acumulado ?? machine.kwh_acumulado, 1)} kWh
            </span>
          </Tooltip>
          <Tooltip title="Ver relatórios deste equipamento">
            <Button
              type="text" size="small"
              icon={<BarChartOutlined style={{ fontSize: 13 }} />}
              onClick={() => navigate(`/relatorios?machine=${machine.id}`)}
              style={{ color: 'var(--c-text-3)', padding: '0 2px', height: 22, minWidth: 22 }}
            />
          </Tooltip>
          {canEdit && (
            <Tooltip title={machine.em_manutencao ? 'Concluir manutenção' : 'Marcar em manutenção'}>
              <Button
                type="text" size="small"
                icon={<ToolOutlined style={{ fontSize: 13, color: machine.em_manutencao ? '#faad14' : undefined }} />}
                onClick={handleToggleManutencao}
                style={{ color: machine.em_manutencao ? '#faad14' : 'var(--c-text-3)', padding: '0 2px', height: 22, minWidth: 22 }}
              />
            </Tooltip>
          )}
          <Tooltip title="Parâmetros e histórico de erros">
            <Button
              type="text" size="small"
              icon={<SettingOutlined style={{ fontSize: 13 }} />}
              onClick={() => setShowParams(true)}
              style={{ color: 'var(--c-text-3)', padding: '0 2px', height: 22, minWidth: 22 }}
            />
          </Tooltip>
        </div>

      </div>
    </div>
  )
}

// ── Stat card ─────────────────────────────────────────────────────────────────

function StatCard({ title, value, icon, color, suffix, precision, subtitle }) {
  return (
    <Card size="small" styles={{ body: { padding: '12px 14px' } }} style={{ height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div className="stat-card-icon" style={{ background: color + '14', width: 34, height: 34, minWidth: 34, borderRadius: 8 }}>
          {icon}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <Statistic
            title={<span style={{ fontSize: 11, color: 'var(--c-text-3)', fontWeight: 500 }}>{title}</span>}
            value={value}
            suffix={suffix}
            precision={precision}
            valueStyle={{ fontSize: 20, fontWeight: 700, color, lineHeight: 1.2 }}
          />
          {subtitle && <div style={{ fontSize: 10, color: 'var(--c-text-3)', marginTop: 1 }}>{subtitle}</div>}
        </div>
      </div>
    </Card>
  )
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

export default function Dashboard() {
  const currentUser  = getUser()
  const isAdmin      = currentUser?.role === 'admin'
  const [machines,      setMachines]      = useState([])
  const [statusMap,     setStatusMap]     = useState({})
  const [monthly,       setMonthly]       = useState({ kwh_month: 0, cost_month: 0 })
  const [loading,       setLoading]       = useState(true)
  const [empresas,      setEmpresas]      = useState([])
  const [empresaFilter, setEmpresaFilter] = useState('')

  // Admin: carrega lista de empresas para o filtro
  useEffect(() => {
    if (!isAdmin) return
    authFetch('/api/empresas').then(r => r.ok && r.json()).then(d => d && setEmpresas(d)).catch(() => {})
  }, [isAdmin])

  const fetchAll = useCallback(async () => {
    try {
      const q = empresaFilter ? `?empresa=${encodeURIComponent(empresaFilter)}` : ''
      const [mRes, sRes, moRes] = await Promise.all([
        authFetch(`/api/machines/list${q}`),
        authFetch(`/api/status${q}`),
        authFetch(`/api/reports/monthly-summary${q}`),
      ])
      if (mRes.ok) setMachines(await mRes.json())
      if (sRes.ok) setStatusMap(await sRes.json())
      if (moRes.ok) setMonthly(await moRes.json())
    } catch {}
    finally { setLoading(false) }
  }, [empresaFilter])

  useEffect(() => {
    fetchAll()
    const id = setInterval(fetchAll, 5000)
    return () => clearInterval(id)
  }, [fetchAll])

  const active        = machines.filter(m => m.active)
  const onlineList    = active.filter(m => isOnline(statusMap[m.lora_id]?.last_seen || m.last_seen))
  const operating     = active.filter(m => { const s = statusMap[m.lora_id]?.status ?? -1; return s >= 1 && s <= 3 })
  const alarms        = active.filter(m => statusMap[m.lora_id]?.status === 4)
  const potenciaTotal = active.reduce((sum, m) => {
    const pw = parseFloat(statusMap[m.lora_id]?.power_kw)
    return sum + (isNaN(pw) ? 0 : pw)
  }, 0)
  const kwhTotal = active.reduce((sum, m) => {
    const kwh = parseFloat(statusMap[m.lora_id]?.kwh_acumulado ?? m.kwh_acumulado ?? 0)
    return sum + (isNaN(kwh) ? 0 : kwh)
  }, 0)
  const mesRef = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' })

  if (loading) return <div className="page-loading"><Spin size="large" /></div>

  return (
    <div>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1>Dashboard</h1>
          <p>Monitoramento em tempo real</p>
        </div>
        {isAdmin && empresas.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 4 }}>
            <span style={{ fontSize: 12, color: 'var(--c-text-3)', fontWeight: 600 }}>EMPRESA</span>
            <Select
              style={{ width: 200, maxWidth: '100%' }}
              value={empresaFilter || ''}
              onChange={setEmpresaFilter}
              options={[
                { value: '', label: 'Todas as empresas' },
                ...empresas.map(e => ({ value: e, label: e })),
              ]}
            />
          </div>
        )}
      </div>

      <div className="stats-grid">
        <StatCard
          title="Online"
          value={onlineList.length}
          icon={<WifiOutlined style={{ fontSize: 18, color: '#00b96b' }} />}
          color="#00b96b"
        />
        <StatCard
          title="Em Operação"
          value={operating.length}
          icon={<ThunderboltOutlined style={{ fontSize: 18, color: '#0052cc' }} />}
          color="#0052cc"
        />
        <StatCard
          title="Alarmes"
          value={alarms.length}
          icon={<WarningOutlined style={{ fontSize: 18, color: alarms.length > 0 ? '#f5222d' : '#8b8d97' }} />}
          color={alarms.length > 0 ? '#f5222d' : '#8b8d97'}
        />
        <StatCard
          title="Potência Total"
          value={potenciaTotal}
          suffix="kW"
          precision={1}
          icon={<ThunderboltOutlined style={{ fontSize: 18, color: '#fa8c16' }} />}
          color="#fa8c16"
        />
        <StatCard
          title="kWh Total Acumulado"
          value={kwhTotal}
          suffix="kWh"
          precision={1}
          icon={<ThunderboltOutlined style={{ fontSize: 18, color: '#13c2c2' }} />}
          color="#13c2c2"
        />
        <StatCard
          title="Consumo do Mês"
          value={parseFloat(monthly.kwh_month)}
          suffix="kWh"
          precision={1}
          subtitle={mesRef}
          icon={<BulbOutlined style={{ fontSize: 18, color: '#1890ff' }} />}
          color="#1890ff"
        />
        <StatCard
          title="Custo do Mês"
          value={parseFloat(monthly.cost_month)}
          suffix="R$"
          precision={2}
          subtitle={mesRef}
          icon={<BulbOutlined style={{ fontSize: 18, color: '#52c41a' }} />}
          color="#52c41a"
        />
      </div>

      {active.length === 0 ? (
        <Card>
          <Empty description="Nenhum equipamento cadastrado" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        </Card>
      ) : (() => {
        // Agrupa máquinas por grupo (vazio = sem grupo, fica por último)
        const groups = {}
        active.forEach(m => {
          const g = m.grupo || ''
          if (!groups[g]) groups[g] = []
          groups[g].push(m)
        })
        const sorted = Object.keys(groups).sort((a, b) => {
          if (!a && b) return 1   // sem grupo vai por último
          if (a && !b) return -1
          return a.localeCompare(b)
        })
        return sorted.map(grupo => (
          <div key={grupo || '__sem_grupo'} style={{ marginBottom: 28 }}>
            {grupo && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--c-text-3)', textTransform: 'uppercase', letterSpacing: '0.7px', whiteSpace: 'nowrap' }}>
                  {grupo}
                </span>
                <div style={{ flex: 1, height: 1, background: 'var(--c-border-2)' }} />
              </div>
            )}
            <Row gutter={[16, 16]}>
              {groups[grupo].map(m => (
                <Col key={m.id} xs={24} sm={12} md={8} lg={6} xl={6} xxl={4}>
                  <MachineCard machine={m} tel={statusMap[m.lora_id]} onToggle={fetchAll} />
                </Col>
              ))}
            </Row>
          </div>
        ))
      })()}
    </div>
  )
}
