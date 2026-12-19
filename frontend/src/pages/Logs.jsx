import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Table, Button, Card, Select, Input, Space, Tag, Switch, Typography,
} from 'antd'
import {
  ReloadOutlined, SearchOutlined, PlayCircleOutlined, PauseCircleOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { authFetch } from '../utils/authFetch'

const LEVEL_OPTIONS = [
  { value: '',      label: 'Todos os Níveis' },
  { value: 'INFO',  label: 'INFO' },
  { value: 'WARN',  label: 'WARN' },
  { value: 'ERROR', label: 'ERROR' },
]

const LEVEL_COLORS = {
  INFO:  'blue',
  WARN:  'orange',
  ERROR: 'red',
}

export default function Logs() {
  const [logs,       setLogs]       = useState([])
  const [loading,    setLoading]    = useState(true)
  const [level,      setLevel]      = useState('')
  const [search,     setSearch]     = useState('')
  const [autoRefresh, setAutoRefresh] = useState(false)
  const intervalRef = useRef(null)

  const fetchLogs = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: '300' })
      if (level) params.set('level', level)
      const r = await authFetch(`/api/logs?${params}`)
      if (r.ok) {
        const data = await r.json()
        setLogs(data.reverse())
      }
    } catch {}
    finally { setLoading(false) }
  }, [level])

  useEffect(() => {
    setLoading(true)
    fetchLogs()
  }, [fetchLogs])

  useEffect(() => {
    if (autoRefresh) {
      intervalRef.current = setInterval(fetchLogs, 5000)
    } else {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [autoRefresh, fetchLogs])

  const filtered = search
    ? logs.filter(l => l.msg?.toLowerCase().includes(search.toLowerCase()))
    : logs

  const columns = [
    {
      title: 'Horário',
      dataIndex: 'ts',
      width: 160,
      render: v => (
        <Typography.Text style={{ fontSize: 12, fontFamily: "'Inter', monospace", color: 'var(--c-text-3)' }}>
          {dayjs(v).format('DD/MM HH:mm:ss.SSS')}
        </Typography.Text>
      ),
    },
    {
      title: 'Nível',
      dataIndex: 'level',
      width: 90,
      align: 'center',
      render: v => <Tag color={LEVEL_COLORS[v] || 'default'} style={{ minWidth: 50, textAlign: 'center' }}>{v}</Tag>,
    },
    {
      title: 'Mensagem',
      dataIndex: 'msg',
      render: v => (
        <Typography.Text
          style={{
            fontSize: 12,
            fontFamily: "'Inter', 'Menlo', 'Consolas', monospace",
            color: 'var(--c-text)',
            wordBreak: 'break-all',
          }}
        >
          {v}
        </Typography.Text>
      ),
    },
  ]

  return (
    <div>
      <div className="page-header">
        <h1>Logs do Servidor</h1>
        <p>Registros do sistema em tempo real — últimas 300 entradas</p>
      </div>

      <Card styles={{ body: { padding: 0 } }}>
        <div style={{
          padding: '16px 20px',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          gap: 12, flexWrap: 'wrap',
          borderBottom: '1px solid var(--c-border-2)',
        }}>
          <Space size={8} wrap>
            <Select
              value={level}
              onChange={setLevel}
              options={LEVEL_OPTIONS}
              style={{ width: 160 }}
            />
            <Input
              placeholder="Filtrar mensagem..."
              prefix={<SearchOutlined style={{ color: 'var(--c-text-3)' }} />}
              value={search}
              onChange={e => setSearch(e.target.value)}
              allowClear
              style={{ width: 260 }}
            />
          </Space>

          <Space size={12}>
            <Space size={6}>
              {autoRefresh
                ? <PauseCircleOutlined style={{ color: '#00b96b', fontSize: 14 }} />
                : <PlayCircleOutlined  style={{ color: 'var(--c-text-3)', fontSize: 14 }} />
              }
              <Typography.Text style={{ fontSize: 12, color: 'var(--c-text-3)' }}>Auto</Typography.Text>
              <Switch
                size="small"
                checked={autoRefresh}
                onChange={setAutoRefresh}
              />
            </Space>
            <Button
              icon={<ReloadOutlined />}
              onClick={() => { setLoading(true); fetchLogs() }}
              loading={loading}
              size="small"
            >
              Atualizar
            </Button>
          </Space>
        </div>

        <Table
            scroll={{ x: 'max-content' }}
          columns={columns}
          dataSource={filtered}
          rowKey={(_, i) => i}
          loading={loading}
          size="small"
          pagination={{ pageSize: 50, showSizeChanger: true, pageSizeOptions: ['25', '50', '100', '200'] }}
          rowClassName={r => r.level === 'ERROR' ? 'log-row-error' : r.level === 'WARN' ? 'log-row-warn' : ''}
        />
      </Card>
    </div>
  )
}
