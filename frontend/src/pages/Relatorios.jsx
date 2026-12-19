import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { authFetch } from '../utils/authFetch'
import {
  Card, Table, Select, DatePicker, Button, Space,
  Row, Col, Typography, Tag, Tooltip, Spin, Empty, Segmented, Divider,
} from 'antd'
import {
  DownloadOutlined, SearchOutlined,
  CheckCircleOutlined, PoweroffOutlined, SlidersOutlined,
  WarningOutlined, FireOutlined, CheckSquareOutlined,
  ArrowUpOutlined, ArrowDownOutlined,
  FilePdfOutlined, FileExcelOutlined, CalendarOutlined,
} from '@ant-design/icons'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip as ReTooltip, ResponsiveContainer,
  BarChart, Bar, LabelList,
} from 'recharts'
import dayjs from 'dayjs'
import { descByCode } from '../utils/faultCodes'

const { RangePicker } = DatePicker
const { Text } = Typography

function fmtDate(ts) {
  if (!ts) return '—'
  return dayjs(ts).format('DD/MM/YYYY HH:mm:ss')
}

function fmt(v, dec = 1) {
  const n = parseFloat(v)
  return isNaN(n) ? null : n.toFixed(dec)
}

// Duração (segundos) em HH:MM. Não limita a 24h: total da semana pode ser "112:16".
function fmtHHMM(seg) {
  const s = Math.round(parseFloat(seg) || 0)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

const EVENT_META = {
  start:       { label: 'Operando',          color: 'success', icon: <CheckCircleOutlined /> },
  stop:        { label: 'Parou',             color: 'default', icon: <PoweroffOutlined /> },
  speed:       { label: 'Velocidade',        color: 'processing', icon: <SlidersOutlined /> },
  fault:       { label: 'Falha',             color: 'error', icon: <WarningOutlined /> },
  fault_active:{ label: 'Falha Ativa',       color: 'error', icon: <WarningOutlined /> },
  fault_clear: { label: 'Falha Resolvida',   color: 'success', icon: <CheckSquareOutlined /> },
  alarm_active:{ label: 'Alarme',            color: 'warning', icon: <WarningOutlined /> },
  alarm_clear: { label: 'Alarme Resolvido',  color: 'success', icon: <CheckSquareOutlined /> },
  temp:        { label: 'Temperatura Alta',  color: 'warning', icon: <FireOutlined /> },
}

const TYPE_FILTER_OPTIONS = [
  { value: '',            label: 'Todos os Eventos' },
  { value: 'start',       label: 'Operando' },
  { value: 'stop',        label: 'Parou' },
  { value: 'speed',       label: 'Mudança de Velocidade' },
  { value: 'fault',       label: 'Falhas' },
  { value: 'fault_clear', label: 'Falha Resolvida' },
  { value: 'alarm_active',label: 'Alarmes' },
  { value: 'temp',        label: 'Temperatura Alta' },
]

function EventTag({ type }) {
  const m = EVENT_META[type] || { label: type, color: 'default', icon: null }
  return (
    <Tag color={m.color} icon={m.icon} style={{ borderRadius: 6, fontWeight: 600 }}>
      {m.label}
    </Tag>
  )
}

function FaultDetail({ detail, isCFW }) {
  if (!detail) return null
  const rows = []
  if (detail.current_a != null) rows.push({ label: 'Corrente',    val: `${fmt(detail.current_a)} A` })
  if (detail.dc_v != null)      rows.push({ label: 'Barram. CC', val: `${detail.dc_v} V` })
  if (detail.freq_hz != null)   rows.push({ label: 'Frequência',  val: `${fmt(detail.freq_hz)} Hz` })
  if (detail.temp_c != null)    rows.push({ label: 'Temperatura', val: `${detail.temp_c} °C` })
  if (!rows.length) return <span style={{ color: 'var(--c-text-3)', fontSize: 12 }}>—</span>
  return (
    <Space size={16} wrap>
      {rows.map(r => (
        <span key={r.label} style={{ fontSize: 12 }}>
          <span style={{ color: 'var(--c-text-3)' }}>{r.label}: </span>
          <strong>{r.val}</strong>
        </span>
      ))}
      {!isCFW && <span style={{ fontSize: 11, color: 'var(--c-text-3)', fontStyle: 'italic' }}>(SSW07 — sem parâmetros de falha dedicados)</span>}
    </Space>
  )
}

// ── Componente de gráfico de linha ────────────────────────────────────────────
function TelChart({ data, dataKey, color, unit, loading }) {
  const fmtTick = ts => dayjs(ts).format('DD/MM HH:mm')
  const fmtTip  = ts => dayjs(ts).format('DD/MM/YY HH:mm')

  if (loading) return (
    <div style={{ height: 160, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Spin size="small" />
    </div>
  )
  const hasData = data.some(p => p[dataKey] != null)
  if (!hasData) return (
    <div style={{ height: 160, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-text-3)', fontSize: 12 }}>
      Sem dados no período
    </div>
  )

  return (
    <ResponsiveContainer width="100%" height={160}>
      <LineChart data={data} margin={{ top: 6, right: 6, left: -22, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--c-border-2)" vertical={false} />
        <XAxis
          dataKey="ts"
          tickFormatter={fmtTick}
          tick={{ fontSize: 9, fill: 'var(--c-text-3)' }}
          interval="preserveStartEnd"
          tickLine={false}
          axisLine={false}
          minTickGap={60}
        />
        <YAxis
          tick={{ fontSize: 9, fill: 'var(--c-text-3)' }}
          tickLine={false}
          axisLine={false}
          width={44}
        />
        <ReTooltip
          formatter={v => v != null ? [`${v} ${unit}`] : ['—']}
          labelFormatter={fmtTip}
          contentStyle={{ fontSize: 11, borderRadius: 6, border: '1px solid var(--c-border-2)', background: 'var(--c-bg)' }}
          itemStyle={{ color }}
        />
        <Line
          type="monotone"
          dataKey={dataKey}
          stroke={color}
          strokeWidth={1.5}
          dot={false}
          connectNulls={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}

// ── Página de Relatórios ──────────────────────────────────────────────────────
export default function Relatorios() {
  const [searchParams] = useSearchParams()
  const [machines,   setMachines]   = useState([])
  const [machineId,  setMachineId]  = useState(null)
  const [deviceType, setDeviceType] = useState('CFW500')
  const [dates,      setDates]      = useState([dayjs().subtract(7, 'day'), dayjs()])
  const [typeFilter, setTypeFilter] = useState('')
  const [loading,    setLoading]    = useState(false)
  const [events,     setEvents]     = useState([])
  const [energy,     setEnergy]     = useState([])
  const [chartData,    setChartData]    = useState([])
  const [chartLoading, setChartLoading] = useState(false)
  // Matriz de consumo diário de TODOS os equipamentos (independe do selecionado)
  const [matriz,        setMatriz]        = useState(null)
  const [matrizLoading, setMatrizLoading] = useState(false)
  // Relatório semanal consolidado (segunda → domingo)
  const [metrica,  setMetrica]  = useState('kwh')   // matriz: 'kwh' ou 'horas'
  const [semana,   setSemana]   = useState(dayjs())
  // Relatório mensal consolidado: abre no último mês fechado
  const [mes,      setMes]      = useState(dayjs().subtract(1, 'month'))
  const [baixando, setBaixando] = useState(null)      // 'semanal-pdf', 'mensal-xlsx'…
  const didApplyParam  = useRef(false)
  const chartTimerRef  = useRef(null)
  const evTimerRef     = useRef(null)

  useEffect(() => {
    authFetch('/api/machines/list')
      .then(r => r.json())
      .then(d => {
        if (!Array.isArray(d)) return
        setMachines(d)
        if (d.length === 0) return
        // Se veio ?machine=id na URL, pré-seleciona; caso contrário pega o primeiro
        const paramId = searchParams.get('machine') ? parseInt(searchParams.get('machine')) : null
        const target  = paramId ? d.find(m => m.id === paramId) : null
        const chosen  = target || d[0]
        setMachineId(chosen.id)
        setDeviceType(chosen.device_type || 'CFW500')
        didApplyParam.current = true
      })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const loadData = useCallback(async () => {
    if (!machineId || !dates || dates.length !== 2) return
    const [from, to] = dates
    const rangeQ = `from=${from.toISOString()}&to=${to.toISOString()}`
    const q = `?${rangeQ}${typeFilter ? `&type=${typeFilter}` : ''}`
    setLoading(true)
    try {
      const [evRes, enRes] = await Promise.all([
        authFetch(`/api/reports/events/${machineId}${q}`),
        authFetch(`/api/reports/energy/${machineId}?${rangeQ}`),
      ])
      if (evRes.ok) setEvents(await evRes.json())
      if (enRes.ok) setEnergy(await enRes.json())
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }, [machineId, dates, typeFilter])

  // Semana calendário seg→dom (weekStart=1 vem de App.jsx, igual ao servidor).
  // Dirige toda a visão do parque: gráfico, KPIs, matriz e o arquivo PDF/Excel.
  const semanaIni = semana.startOf('week')
  const semanaFim = semanaIni.add(6, 'day')

  // Matriz + totais de TODOS os equipamentos na semana selecionada
  const loadMatriz = useCallback(async () => {
    setMatrizLoading(true)
    try {
      const r = await authFetch(
        `/api/reports/energy-daily-all?from=${semanaIni.startOf('day').toISOString()}&to=${semanaFim.endOf('day').toISOString()}`
      )
      if (r.ok) setMatriz(await r.json())
    } catch (e) { console.error(e) }
    finally { setMatrizLoading(false) }
  }, [semana]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadMatriz() }, [loadMatriz])

  // Gráficos: sempre as últimas 24h, refresh a cada 60s
  const loadChart = useCallback(async (id) => {
    if (!id) return
    setChartLoading(true)
    const now  = new Date()
    const from = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    try {
      const r = await authFetch(
        `/api/reports/chart/${id}?from=${from.toISOString()}&to=${now.toISOString()}`
      )
      if (r.ok) setChartData(await r.json())
    } catch (e) { console.error(e) }
    finally { setChartLoading(false) }
  }, [])

  useEffect(() => {
    if (!machineId) return
    loadData()
    loadChart(machineId)
    clearInterval(chartTimerRef.current)
    clearInterval(evTimerRef.current)
    chartTimerRef.current = setInterval(() => loadChart(machineId), 60_000)
    // Recarrega eventos a cada 30s para mostrar novos eventos sem precisar clicar Filtrar
    evTimerRef.current = setInterval(() => loadData(), 30_000)
    return () => {
      clearInterval(chartTimerRef.current)
      clearInterval(evTimerRef.current)
    }
  }, [machineId, loadData, loadChart])

  const onMachineChange = (id) => {
    const m = machines.find(m => m.id === id)
    setMachineId(id)
    setDeviceType(m?.device_type || 'CFW500')
  }

  const isCFW = deviceType.toUpperCase().startsWith('CFW')

  const exportExcel = async () => {
    if (!machineId || !dates || dates.length !== 2) return
    setLoading(true)
    try {
      const [from, to] = dates
      const r = await authFetch(
        `/api/reports/export/${machineId}?from=${from.toISOString()}&to=${to.toISOString()}`
      )
      if (!r.ok) { toast.error('Erro ao gerar relatório'); return }
      const blob = await r.blob()
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      const name = machines.find(m => m.id === machineId)?.name || 'Maquina'
      a.href     = url
      a.download = `Relatorio_${name.replace(/\s+/g,'_')}_${dayjs().format('YYYYMMDD')}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } finally { setLoading(false) }
  }

  // ── Relatórios consolidados (todos os equipamentos, 1 arquivo) ────────────
  // tipo: 'semanal' (semana seg→dom do seletor) ou 'mensal' (mês do seletor)
  const baixarConsolidado = async (tipo, formato) => {
    const mensal = tipo === 'mensal'
    setBaixando(`${tipo}-${formato}`)
    try {
      const r = await authFetch(
        mensal
          ? `/api/reports/monthly?format=${formato}&month=${mes.format('YYYY-MM')}`
          : `/api/reports/weekly?format=${formato}&week=${semana.format('YYYY-MM-DD')}`
      )
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        toast.error(err.error || `Erro ao gerar o relatório ${tipo}`)
        return
      }
      // O servidor já devolve o nome com o período (ex: ..._2026-W39.pdf, ..._2026-10.pdf)
      const cd   = r.headers.get('content-disposition') || ''
      const m    = /filename="?([^";]+)"?/.exec(cd)
      const nome = m ? m[1] : (mensal
        ? `Relatorio_Mensal_${mes.format('YYYY-MM')}.${formato}`
        : `Relatorio_Semanal_${semanaIni.format('YYYY-MM-DD')}.${formato}`)
      const blob = await r.blob()
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a')
      a.href = url
      a.download = nome
      a.click()
      URL.revokeObjectURL(url)
      toast.success(`${formato.toUpperCase()} gerado — ${nome}`)
    } catch (e) {
      toast.error('Falha ao baixar o relatório')
    } finally {
      setBaixando(null)
    }
  }

  // ── Colunas da matriz dias × equipamentos ────────────────────────────────
  const matrizCols = useMemo(() => {
    const eqs   = matriz?.equipamentos || []
    const horas = metrica === 'horas'
    // m<id> = kWh do dia, r<id> = segundos em operação do dia
    const prefixo = horas ? 'r' : 'm'
    const mostrar = horas ? fmtHHMM : (n) => n.toFixed(2)
    // row.futuro: dia ainda não decorrido na semana corrente
    const numero = (v, cor, row) => {
      if (row?.futuro) return <span style={{ color: 'var(--c-text-3)' }}>—</span>
      const n = parseFloat(v || 0)
      return n > 0
        ? <Text style={{ color: cor, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{mostrar(n)}</Text>
        : <span style={{ color: 'var(--c-text-3)' }}>—</span>
    }
    return [
      {
        title: 'Data', dataIndex: 'data_ref', width: 116, fixed: 'left',
        render: v => (
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {dayjs(v).format('DD/MM/YY')}
            <span style={{ color: 'var(--c-text-3)', marginLeft: 6, fontSize: 11, textTransform: 'capitalize' }}>
              {dayjs(v).format('ddd')}
            </span>
          </span>
        ),
      },
      ...eqs.map(eq => ({
        title: (
          <Tooltip title={`${eq.name}${eq.sector ? ` — ${eq.sector}` : ''} (${eq.device_type})`}>
            <span>{eq.name}</span>
          </Tooltip>
        ),
        dataIndex: `${prefixo}${eq.id}`, width: 120, align: 'right',
        render: (v, row) => numero(v, 'var(--c-text)', row),
      })),
      {
        title: horas ? 'Total hh:mm' : 'Total kWh',
        dataIndex: horas ? 'runtime' : 'total',
        width: 118, align: 'right', fixed: 'right',
        render: (v, row) => numero(v, horas ? '#2563eb' : '#37b24d', row),
      },
      // Custo só faz sentido ao lado do consumo
      ...(horas ? [] : [{
        title: 'Custo R$', dataIndex: 'custo', width: 118, align: 'right', fixed: 'right',
        render: (v, row) => {
          if (row?.futuro) return <span style={{ color: 'var(--c-text-3)' }}>—</span>
          const n = parseFloat(v || 0)
          return n > 0
            ? <Text style={{ color: '#1890ff', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>R$ {n.toFixed(2)}</Text>
            : <span style={{ color: 'var(--c-text-3)' }}>—</span>
        },
      }]),
    ]
  }, [matriz, metrica])

  const evColumns = [
    {
      title: 'Data / Hora', dataIndex: 'time', width: 170,
      render: v => <Text style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{fmtDate(v)}</Text>,
    },
    {
      title: 'Tipo', dataIndex: 'type', width: 160,
      render: v => <EventTag type={v} />,
    },
    {
      title: 'Descrição / Código', dataIndex: 'val', width: 200,
      render: (v, row) => {
        const desc = descByCode(v)
        const el = <Text strong style={{ fontFamily: 'monospace', cursor: desc ? 'help' : undefined }}>{v}</Text>
        // Para eventos de velocidade, mostra seta de direção
        if (row.type === 'speed' && row.detail) {
          const { from_hz, to_hz } = row.detail
          const up = to_hz > from_hz
          const arrow = up
            ? <ArrowUpOutlined style={{ color: '#fa8c16', marginRight: 4 }} />
            : <ArrowDownOutlined style={{ color: '#52c41a', marginRight: 4 }} />
          return <span>{arrow}{el}</span>
        }
        return desc ? <Tooltip title={desc} placement="right">{el}</Tooltip> : el
      },
    },
    {
      title: 'Detalhes na Falha', key: 'detail',
      render: (_, row) => {
        if (!['fault', 'fault_active', 'alarm_active'].includes(row.type)) return <span style={{ color: 'var(--c-text-3)' }}>—</span>
        return <FaultDetail detail={row.detail} isCFW={isCFW} />
      },
    },
  ]

  const totalKwh   = energy.reduce((s, r) => s + parseFloat(r.kwh || 0), 0)
  const totalCusto = energy.reduce((s, r) => s + parseFloat(r.custo_reais || 0), 0)
  const totalHoras = energy.reduce((s, r) => s + parseInt(r.runtime || 0), 0)

  const enColumns = [
    { title: 'Data', dataIndex: 'data_ref', width: 100, render: v => dayjs(v).format('DD/MM/YY') },
    { title: 'Ligado', dataIndex: 'runtime', width: 80, align: 'right', render: v => <Text style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtHHMM(v)}</Text> },
    {
      title: 'kWh', dataIndex: 'kwh', width: 90, align: 'right',
      render: v => <Text style={{ color: '#37b24d', fontWeight: 600 }}>{parseFloat(v).toFixed(2)}</Text>,
    },
    {
      title: 'Custo R$', dataIndex: 'custo_reais', width: 90, align: 'right',
      render: v => <Text style={{ color: '#1890ff', fontWeight: 600 }}>R$ {parseFloat(v || 0).toFixed(2)}</Text>,
    },
  ]

  // Gráfico por equipamento na semana — segue a métrica selecionada
  const graficoEquip = useMemo(() => {
    const eqs = matriz?.equipamentos || []
    const horas = metrica === 'horas'
    return eqs.map(e => ({
      name:  e.name,
      valor: horas ? +((e.totRuntime || 0) / 3600).toFixed(2) : +((e.totKwh || 0)).toFixed(2),
      seg:   e.totRuntime || 0,
    }))
  }, [matriz, metrica])

  return (
    <div>
      <div className="page-header">
        <h1>Relatórios</h1>
        <p>Visão semanal do parque, relatório mensal e detalhe por equipamento</p>
      </div>

      {/* ══════════════ VISÃO SEMANAL DO PARQUE ══════════════ */}
      <Card
        style={{ marginBottom: 16 }}
        title={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>Visão Semanal do Parque</span>
            <Space size={10} wrap>
              <DatePicker
                picker="week"
                value={semana}
                onChange={v => v && setSemana(v)}
                allowClear={false}
                style={{ width: 200 }}
                format={v => `${v.startOf('week').format('DD/MM')} a ${v.startOf('week').add(6, 'day').format('DD/MM/YYYY')}`}
                suffixIcon={<CalendarOutlined />}
              />
              <Segmented
                size="small"
                value={metrica}
                onChange={setMetrica}
                options={[
                  { label: 'kWh',   value: 'kwh'   },
                  { label: 'Horas', value: 'horas' },
                ]}
              />
              <Tooltip title="Relatório semanal consolidado — todos os equipamentos em um PDF">
                <Button
                  danger
                  icon={<FilePdfOutlined />}
                  loading={baixando === 'semanal-pdf'}
                  disabled={!!baixando}
                  onClick={() => baixarConsolidado('semanal', 'pdf')}
                >
                  PDF
                </Button>
              </Tooltip>
              <Tooltip title="Relatório semanal consolidado — todos os equipamentos em um Excel">
                <Button
                  type="primary"
                  icon={<FileExcelOutlined />}
                  loading={baixando === 'semanal-xlsx'}
                  disabled={!!baixando}
                  onClick={() => baixarConsolidado('semanal', 'xlsx')}
                >
                  Excel
                </Button>
              </Tooltip>
            </Space>
          </div>
        }
        styles={{ body: { padding: '14px 20px 16px' } }}
      >
        <Row gutter={[24, 16]}>
          {/* Gráfico: equipamento × kWh / horas */}
          <Col xs={24} lg={15}>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-text-3)', marginBottom: 6, textTransform: 'uppercase' }}>
              {metrica === 'horas' ? 'Horas em operação' : 'Consumo'} por equipamento
              <span style={{ fontWeight: 400, marginLeft: 8 }}>
                {semanaIni.format('ddd DD/MM')} → {semanaFim.format('ddd DD/MM')}
              </span>
            </div>
            {matrizLoading ? (
              <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Spin size="small" /></div>
            ) : graficoEquip.length === 0 ? (
              <Empty description="Nenhum equipamento ativo" image={Empty.PRESENTED_IMAGE_SIMPLE} style={{ padding: '24px 0' }} />
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(170, graficoEquip.length * 26 + 24)}>
                <BarChart data={graficoEquip} layout="vertical" margin={{ top: 2, right: 64, left: 4, bottom: 2 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--c-border-2)" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 10, fill: 'var(--c-text-3)' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={v => metrica === 'horas' ? `${v}h` : v}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={160}
                    tick={{ fontSize: 11, fill: 'var(--c-text-2)' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <ReTooltip
                    cursor={{ fill: 'rgba(128,128,128,0.08)' }}
                    formatter={(v, _n, item) => [metrica === 'horas' ? fmtHHMM(item.payload.seg) : `${v} kWh`, metrica === 'horas' ? 'Operação' : 'Consumo']}
                    contentStyle={{ fontSize: 11, borderRadius: 6, border: '1px solid var(--c-border-2)', background: 'var(--c-bg)' }}
                  />
                  <Bar dataKey="valor" fill={metrica === 'horas' ? '#2563eb' : '#37b24d'} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                    <LabelList
                      dataKey={metrica === 'horas' ? 'seg' : 'valor'}
                      position="right"
                      formatter={v => metrica === 'horas' ? fmtHHMM(v) : Number(v).toFixed(2)}
                      style={{ fontSize: 10, fill: 'var(--c-text-2)', fontVariantNumeric: 'tabular-nums' }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </Col>

          {/* KPIs da semana */}
          <Col xs={24} lg={9}>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-text-3)', marginBottom: 6, textTransform: 'uppercase' }}>
              Totais da semana
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {[
                { label: 'Consumo',           val: `${(matriz?.totais?.total ?? 0).toFixed(2)} kWh`, color: '#37b24d' },
                { label: 'Custo estimado',    val: `R$ ${(matriz?.totais?.custo ?? 0).toFixed(2)}`, color: '#1890ff' },
                { label: 'Horas em operação', val: fmtHHMM(matriz?.totais?.runtime ?? 0),           color: '#2563eb' },
                { label: 'Equipamentos',      val: String(matriz?.equipamentos?.length ?? 0),       color: 'var(--c-text)' },
              ].map(({ label, val, color }) => (
                <div key={label} style={{
                  padding: '12px 14px', borderRadius: 8, border: '1px solid var(--c-border-2)',
                  background: 'var(--c-bg)',
                }}>
                  <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--c-text-3)', marginBottom: 4, textTransform: 'uppercase' }}>{label}</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums' }}>{val}</div>
                </div>
              ))}
            </div>
          </Col>
        </Row>
      </Card>

      {/* Matriz dias × equipamentos da semana */}
      <Card
        style={{ marginBottom: 16 }}
        title={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>
              {metrica === 'horas' ? 'Horas em Operação por Equipamento' : 'Consumo Diário por Equipamento'}
            </span>
            <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--c-text-3)' }}>
              {metrica === 'horas' ? 'hh:mm por dia' : 'kWh por dia'} · {semanaIni.format('DD/MM')} a {semanaFim.format('DD/MM/YYYY')}
            </span>
          </div>
        }
        styles={{ body: { padding: 0 } }}
      >
        {!matrizLoading && matriz && matriz.equipamentos.length === 0 ? (
          <Empty
            description="Nenhum equipamento ativo"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            style={{ padding: '32px 0' }}
          />
        ) : (
          <Table
            columns={matrizCols}
            dataSource={matriz?.linhas || []}
            rowKey="data_ref"
            loading={matrizLoading}
            size="small"
            pagination={false}
            scroll={{ x: 'max-content' }}
            summary={() => {
              const eqs = matriz?.equipamentos || []
              const tot = matriz?.totais || {}
              if (!eqs.length) return null
              const horas = metrica === 'horas'
              return (
                <Table.Summary fixed>
                  <Table.Summary.Row style={{ fontWeight: 700, background: 'var(--c-bg-3)' }}>
                    <Table.Summary.Cell index={0}>TOTAL</Table.Summary.Cell>
                    {eqs.map((eq, i) => (
                      <Table.Summary.Cell key={eq.id} index={i + 1} align="right">
                        <Text style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                          {horas ? fmtHHMM(tot[`r${eq.id}`] ?? 0) : (tot[`m${eq.id}`] ?? 0).toFixed(2)}
                        </Text>
                      </Table.Summary.Cell>
                    ))}
                    <Table.Summary.Cell index={eqs.length + 1} align="right">
                      <Text style={{ color: horas ? '#2563eb' : '#37b24d', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {horas ? fmtHHMM(tot.runtime ?? 0) : (tot.total ?? 0).toFixed(2)}
                      </Text>
                    </Table.Summary.Cell>
                    {!horas && (
                      <Table.Summary.Cell index={eqs.length + 2} align="right">
                        <Text style={{ color: '#1890ff', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                          R$ {(tot.custo ?? 0).toFixed(2)}
                        </Text>
                      </Table.Summary.Cell>
                    )}
                  </Table.Summary.Row>
                </Table.Summary>
              )
            }}
          />
        )}
      </Card>

      {/* ══════════════ RELATÓRIO MENSAL CONSOLIDADO ══════════════ */}
      <Card
        style={{ marginBottom: 28 }}
        title={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>Relatório Mensal Consolidado</span>
            <Space size={10} wrap>
              <DatePicker
                picker="month"
                value={mes}
                onChange={v => v && setMes(v)}
                allowClear={false}
                style={{ width: 200 }}
                format="MMMM [de] YYYY"
                disabledDate={d => d && d.isAfter(dayjs().endOf('month'))}
                suffixIcon={<CalendarOutlined />}
              />
              <Tooltip title="Relatório mensal consolidado — todos os equipamentos em um PDF">
                <Button
                  danger
                  icon={<FilePdfOutlined />}
                  loading={baixando === 'mensal-pdf'}
                  disabled={!!baixando}
                  onClick={() => baixarConsolidado('mensal', 'pdf')}
                >
                  PDF
                </Button>
              </Tooltip>
              <Tooltip title="Relatório mensal consolidado — todos os equipamentos em um Excel">
                <Button
                  type="primary"
                  icon={<FileExcelOutlined />}
                  loading={baixando === 'mensal-xlsx'}
                  disabled={!!baixando}
                  onClick={() => baixarConsolidado('mensal', 'xlsx')}
                >
                  Excel
                </Button>
              </Tooltip>
            </Space>
          </div>
        }
        styles={{ body: { padding: '12px 20px 14px' } }}
      >
        <div style={{ fontSize: 12.5, color: 'var(--c-text-2)', lineHeight: 1.6 }}>
          Todos os equipamentos em um único arquivo, de {mes.startOf('month').format('DD/MM')} a {mes.endOf('month').format('DD/MM/YYYY')}:
          consumo, custo e horas em operação por dia, resumo por semana, comparativo com o mês anterior e eventos do mês.
          {mes.isSame(dayjs(), 'month') && (
            <span style={{ color: 'var(--c-text-3)' }}> Mês em curso: o arquivo traz os dados até hoje e compara com o mesmo intervalo do mês anterior.</span>
          )}
        </div>
      </Card>

      {/* ══════════════ DETALHE POR EQUIPAMENTO ══════════════ */}
      <Divider orientation="left" style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 600, color: 'var(--c-text-2)' }}>
        Detalhe por equipamento
      </Divider>

      {/* Filtros */}
      <Card style={{ marginBottom: 20 }}>
        <Space size={16} wrap align="end">
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-text-3)', marginBottom: 4 }}>EQUIPAMENTO</div>
            <Select
              style={{ width: 240, maxWidth: '100%' }}
              value={machineId}
              onChange={onMachineChange}
              options={machines.map(m => ({ value: m.id, label: m.name }))}
            />
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-text-3)', marginBottom: 4 }}>PERÍODO</div>
            <RangePicker value={dates} onChange={setDates} format="DD/MM/YYYY" allowClear={false} />
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-text-3)', marginBottom: 4 }}>TIPO DE EVENTO</div>
            <Select
              style={{ width: 200, maxWidth: '100%' }}
              value={typeFilter}
              onChange={setTypeFilter}
              options={TYPE_FILTER_OPTIONS}
            />
          </div>
          <Button type="primary" icon={<SearchOutlined />} onClick={loadData} loading={loading}>
            Filtrar
          </Button>
          <Tooltip title="Exportar este equipamento para Excel">
            <Button icon={<DownloadOutlined />} onClick={exportExcel} disabled={loading || (!events.length && !energy.length)}>
              XLSX
            </Button>
          </Tooltip>
        </Space>
      </Card>

      {/* ── Gráficos de telemetria — últimas 24h ── */}
      <Row gutter={[16, 0]} style={{ marginBottom: 20 }}>
        {[
          { label: 'Tensão (V)',       key: 'voltage',   color: '#1890ff', unit: 'V'  },
          { label: 'Corrente (A)',     key: 'current_a', color: '#fa8c16', unit: 'A'  },
          { label: 'Temperatura (°C)', key: 'temp_c',    color: '#f5222d', unit: '°C' },
        ].map(({ label, key, color, unit }) => (
          <Col key={key} xs={24} md={8} style={{ marginBottom: 12 }}>
            <Card
              size="small"
              title={
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>{label}</span>
                  <span style={{ fontSize: 10, fontWeight: 400, color: 'var(--c-text-3)' }}>Últimas 24h</span>
                </div>
              }
              styles={{ body: { padding: '4px 12px 8px' } }}
            >
              <TelChart data={chartData} dataKey={key} color={color} unit={unit} loading={chartLoading} />
            </Card>
          </Col>
        ))}
      </Row>

      <Row gutter={[20, 20]}>
        {/* Eventos */}
        <Col xs={24} xl={16}>
          <Card
            title={`Histórico de Eventos${events.length ? ` — ${events.length} registros` : ''}`}
            styles={{ body: { padding: 0 } }}
          >
            <Table
            scroll={{ x: 'max-content' }}
              columns={evColumns}
              dataSource={events}
              rowKey={(_, i) => i}
              loading={loading}
              size="small"
              pagination={{ pageSize: 20, showSizeChanger: false }}
              rowClassName={r => r.type === 'fault' ? 'row-fault' : ''}
            />
          </Card>

        </Col>

        {/* Consumo diário */}
        <Col xs={24} xl={8}>
          {/* Totais do período */}
          {energy.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 12 }}>
              {[
                { label: 'Horas Ligado', val: fmtHHMM(totalHoras), color: '#8b8d97' },
                { label: 'Consumo Total', val: `${totalKwh.toFixed(2)} kWh`, color: '#37b24d' },
                { label: 'Custo Total', val: `R$ ${totalCusto.toFixed(2)}`, color: '#1890ff' },
              ].map(({ label, val, color }) => (
                <div key={label} style={{
                  padding: '10px 12px', borderRadius: 8, border: '1px solid var(--c-border-2)',
                  background: 'var(--c-bg)',
                }}>
                  <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--c-text-3)', marginBottom: 3, textTransform: 'uppercase' }}>{label}</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color }}>{val}</div>
                </div>
              ))}
            </div>
          )}
          <Card title="Consumo Diário" styles={{ body: { padding: 0 } }}>
            <Table
            scroll={{ x: 'max-content' }}
              columns={enColumns}
              dataSource={energy}
              rowKey="data_ref"
              loading={loading}
              size="small"
              pagination={{ pageSize: 20, showSizeChanger: false }}
            />
          </Card>
        </Col>
      </Row>
    </div>
  )
}
