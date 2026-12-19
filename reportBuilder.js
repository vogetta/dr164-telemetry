'use strict';

/**
 * Geração de relatórios consolidados (todos os equipamentos em um arquivo).
 *
 * Dois períodos, um só caminho: semanal (segunda → domingo) e mensal (mês
 * calendário). semanaDe() / mesDe() descrevem o período; coletarPeriodo()
 * busca e agrega os dados uma única vez; os dois renderizadores
 * (reportXlsx / reportPdf) consomem exatamente a mesma estrutura — o PDF e
 * o Excel nunca divergem entre si, e o mensal nunca diverge do semanal.
 *
 * O mensal traz dois blocos a mais: o resumo por semana e o comparativo com
 * o mês anterior (consumo, custo e horas em operação).
 *
 * O design segue o padrão EletroVOG já usado no export por equipamento:
 * navy #1E3A5F nos cabeçalhos, zebra branco/#DCE6F1, logo e faixa de
 * período abaixo do título.
 */

const path = require('path');
const fs   = require('fs');

// ── Paleta (idêntica à do export por equipamento em server.js) ───────────────
const NAVY     = '1E3A5F';
const BRANCO   = 'FFFFFF';
const AZ_CLARO = 'DCE6F1';
const BORDA    = 'B8CCE4';

const TIPO_COR = {
    start:        '16A34A',
    stop:         '6B7280',
    speed:        '2563EB',
    fault:        'DC2626',
    fault_active: 'DC2626',
    fault_clear:  '16A34A',
    alarm_active: 'D97706',
    alarm_clear:  '16A34A',
    temp:         'D97706',
};

const TIPO_LABEL = {
    start: 'Operando', stop: 'Parou', speed: 'Velocidade',
    fault: 'Falha', fault_active: 'Falha Ativa', fault_clear: 'Falha Resolvida',
    alarm_active: 'Alarme', alarm_clear: 'Alarme Resolvido',
    temp: 'Temperatura Alta',
};

// ── Formatação ───────────────────────────────────────────────────────────────

const pad = n => String(n).padStart(2, '0');

// 'YYYY-MM-DD' → 'DD/MM/YY' (sem passar por Date: evita deslocamento de fuso)
function fmtDataISO(iso) {
    const [a, m, d] = String(iso).slice(0, 10).split('-');
    return `${d}/${m}/${a.slice(2)}`;
}

function fmtDataCompleta(iso) {
    const [a, m, d] = String(iso).slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
}

// Sempre em America/Sao_Paulo, e não no fuso do processo: o container pode
// subir em UTC e aí o relatório mostraria 3h a mais do que o dashboard.
const FMT_DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});

function fmtDataHora(ts) {
    const dt = new Date(ts);
    if (isNaN(dt.getTime())) return '—';
    // pt-BR devolve "DD/MM/AAAA, HH:MM:SS" — a vírgula não interessa aqui
    return FMT_DATA_HORA.format(dt).replace(',', '');
}

function fmtHoras(seg) {
    seg = parseInt(seg) || 0;
    return `${Math.floor(seg / 3600)}h ${pad(Math.floor((seg % 3600) / 60))}m`;
}

// Duração em HH:MM. As horas não são limitadas a 24: um dia inteiro sai como
// "24:00", a semana de uma máquina que roda direto como "168:00" e o total do
// parque pode passar de "1000:00".
function fmtHHMM(seg) {
    seg = Math.round(parseFloat(seg)) || 0;
    const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60);
    return `${String(h).padStart(2, '0')}:${pad(m)}`;
}

// Duração para célula de Excel: fração de dia exibida com numFmt '[h]:mm'.
// Continua numérica (SUM funciona) e o [h] entre colchetes deixa passar de 24h.
const EXCEL_DURACAO_FMT = '[h]:mm';
function excelDuracao(seg) {
    return (Math.round(parseFloat(seg)) || 0) / 86400;
}

// Número no padrão brasileiro (1.234,56). O Excel já renderiza assim via
// numFmt + locale; sem isto o PDF sairia com ponto decimal e os dois arquivos
// do mesmo relatório mostrariam o mesmo valor escrito de formas diferentes.
const _fmtNumCache = new Map();
function fmtNum(v, dec = 2) {
    const n = parseFloat(v);
    if (v === null || v === undefined || isNaN(n)) return '—';
    let f = _fmtNumCache.get(dec);
    if (!f) {
        f = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
        _fmtNumCache.set(dec, f);
    }
    return f.format(n);
}

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function diaDaSemana(iso) {
    const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
    return DIAS_SEMANA[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
}

// PDFKit usa as fontes padrão (WinAnsi/CP1252). Acentos passam, mas alguns
// símbolos que usamos na tela não existem nessa tabela e sairiam como lixo.
function pdfSafe(s) {
    return String(s == null ? '' : s)
        .replace(/[→⇒]/g, '->')
        .replace(/[←⇐]/g, '<-')
        .replace(/≥/g, '>=')
        .replace(/≤/g, '<=')
        .replace(/[·•]/g, '-')
        .replace(/[‘’]/g, '\'')
        .replace(/[“”]/g, '"');
}

// ── Semana calendário (segunda → domingo), fuso America/Sao_Paulo ────────────
// O Brasil não tem horário de verão desde 2019, então o offset -03:00 é estável.
const TZ_OFFSET = '-03:00';

function isoDe(d) {
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/**
 * Dada qualquer data de referência, devolve a semana calendário que a contém.
 * @param {string} ref 'YYYY-MM-DD' (ou ISO completo). Vazio = semana atual.
 */
function semanaDe(ref) {
    let base;
    if (ref) {
        // Meio-dia UTC: qualquer fuso entre -11 e +12 cai no mesmo dia civil.
        base = new Date(String(ref).slice(0, 10) + 'T12:00:00Z');
    } else {
        const agora  = new Date();
        const hojeSP = new Date(agora.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
        base = new Date(Date.UTC(hojeSP.getFullYear(), hojeSP.getMonth(), hojeSP.getDate(), 12));
    }
    if (isNaN(base.getTime())) throw new Error('Data de referência inválida');

    const dow     = base.getUTCDay();             // 0 = domingo
    const segunda = new Date(base);
    segunda.setUTCDate(base.getUTCDate() + (dow === 0 ? -6 : 1 - dow));

    const dias = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(segunda);
        d.setUTCDate(segunda.getUTCDate() + i);
        dias.push(isoDe(d));
    }

    // Número da semana ISO-8601 (a quinta-feira da semana define o ano)
    const quinta = new Date(segunda);
    quinta.setUTCDate(segunda.getUTCDate() + 3);
    const inicioAno = new Date(Date.UTC(quinta.getUTCFullYear(), 0, 1));
    const numero    = Math.ceil((((quinta - inicioAno) / 86400000) + 1) / 7);

    // Dia civil de hoje em SP: na semana corrente, os dias que ainda não
    // chegaram não são "consumo zero", são "sem dado" — os renderizadores
    // usam isto para mostrar "—" em vez de 0,00.
    const hojeISO = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

    const tag = `${quinta.getUTCFullYear()}-W${pad(numero)}`;

    return {
        tipo: 'semanal',
        dias,
        hojeISO,
        temFuturos: dias.some(d => d > hojeISO),
        inicioISO: dias[0],
        fimISO:    dias[6],
        // Timestamps reais para consultar a tabela telemetry
        from:  new Date(`${dias[0]}T00:00:00.000${TZ_OFFSET}`),
        to:    new Date(`${dias[6]}T23:59:59.999${TZ_OFFSET}`),
        label: `${fmtDataCompleta(dias[0])} a ${fmtDataCompleta(dias[6])}`,
        tag,
        descricao: `semana ${tag}`,
    };
}

// ── Mês calendário (dia 1 → último dia), fuso America/Sao_Paulo ──────────────

const MESES       = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
                     'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// Dias 'YYYY-MM-DD' de um mês (mes0 = 0…11; valores fora da faixa "viram" o ano)
function diasDoMes(ano, mes0) {
    const n = new Date(Date.UTC(ano, mes0 + 1, 0)).getUTCDate();
    const dias = [];
    for (let d = 1; d <= n; d++) dias.push(isoDe(new Date(Date.UTC(ano, mes0, d))));
    return dias;
}

/**
 * Dada qualquer data de referência, devolve o mês calendário que a contém.
 * Mesma forma de semanaDe() (dias, from, to, label, tag…), mais:
 *   • semanas  — as semanas seg→dom do mês, recortadas nos limites dele
 *   • anterior — o período de comparação no mês anterior
 * @param {string} ref 'YYYY-MM' ou 'YYYY-MM-DD'. Vazio = mês atual.
 */
function mesDe(ref) {
    const hojeISO = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

    const m = /^(\d{4})-(\d{2})/.exec(String(ref || hojeISO));
    if (!m) throw new Error('Mês de referência inválido');
    const ano = parseInt(m[1]), mes0 = parseInt(m[2]) - 1;
    if (mes0 < 0 || mes0 > 11 || ano < 2000 || ano > 2100) throw new Error('Mês de referência inválido');

    const dias    = diasDoMes(ano, mes0);
    const fimISO  = dias[dias.length - 1];
    const emCurso = dias[0] <= hojeISO && hojeISO <= fimISO;

    // Semanas calendário dentro do mês. A primeira e a última costumam ser
    // parciais (o mês raramente começa numa segunda).
    const semanas = [];
    dias.forEach(dia => {
        const ultima = semanas[semanas.length - 1];
        if (!ultima || diaDaSemana(dia) === 'Seg') {
            semanas.push({ numero: semanas.length + 1, dias: [dia] });
        } else {
            ultima.dias.push(dia);
        }
    });
    semanas.forEach(s => {
        s.inicioISO = s.dias[0];
        s.fimISO    = s.dias[s.dias.length - 1];
        s.rotulo    = `Semana ${s.numero}`;
        s.label     = s.dias.length === 1
            ? fmtDataISO(s.inicioISO).slice(0, 5)
            : `${fmtDataISO(s.inicioISO).slice(0, 5)} a ${fmtDataISO(s.fimISO).slice(0, 5)}`;
        s.futuro    = s.inicioISO > hojeISO;
    });

    // ── Base de comparação: o mês anterior ──────────────────────────────────
    // Mês fechado compara com o mês anterior inteiro. Mês em curso compara
    // com o MESMO intervalo do mês anterior (dia 1 até o dia de hoje): pôr
    // 16 dias contra 31 mostraria sempre uma queda que não existe.
    const diasAnt = diasDoMes(ano, mes0 - 1);
    const [anoAnt, mesAnt] = diasAnt[0].split('-').map(Number);
    const decorridos = emCurso ? dias.filter(d => d <= hojeISO).length : dias.length;
    const nComparar  = emCurso ? Math.min(decorridos, diasAnt.length) : diasAnt.length;
    const antUsados  = diasAnt.slice(0, nComparar);
    const antFimISO  = antUsados[antUsados.length - 1];

    const anterior = {
        tag:       `${anoAnt}-${pad(mesAnt)}`,
        nome:      `${MESES[mesAnt - 1]}/${anoAnt}`,
        nomeCurto: `${MESES_CURTO[mesAnt - 1]}/${anoAnt}`,
        inicioISO: antUsados[0],
        fimISO:    antFimISO,
        nDias:     antUsados.length,
        parcial:   emCurso && antUsados.length < diasAnt.length,
        label:     `${fmtDataCompleta(antUsados[0])} a ${fmtDataCompleta(antFimISO)}`,
    };

    const nome = `${MESES[mes0]}/${ano}`;

    return {
        tipo: 'mensal',
        dias,
        hojeISO,
        temFuturos: dias.some(d => d > hojeISO),
        emCurso,
        // Dias já decorridos (hoje incluso): base da média diária
        nDiasDecorridos: dias.filter(d => d <= hojeISO).length,
        inicioISO: dias[0],
        fimISO,
        from:  new Date(`${dias[0]}T00:00:00.000${TZ_OFFSET}`),
        to:    new Date(`${fimISO}T23:59:59.999${TZ_OFFSET}`),
        label: `${fmtDataCompleta(dias[0])} a ${fmtDataCompleta(fimISO)}`,
        tag:   `${ano}-${pad(mes0 + 1)}`,
        nome,
        nomeCurto: `${MESES_CURTO[mes0]}/${ano}`,
        descricao: nome,
        semanas,
        anterior,
    };
}

// Textos que mudam entre o relatório semanal e o mensal. Ficam aqui para o
// PDF, o Excel e o e-mail usarem exatamente as mesmas palavras.
function textos(periodo) {
    if (periodo && periodo.tipo === 'mensal') return {
        tipo:          'mensal',
        titulo:        'Relatório Mensal de Telemetria',
        tituloInfo:    `Relatorio Mensal ${periodo.tag}`,
        abaResumo:     'Resumo Mensal',
        eventos:       'Eventos operacionais do mês',
        eventosTitulo: 'Eventos Operacionais do Mês',
        emCurso:       'Mês em curso: os dias marcados com "—" ainda não ocorreram.',
        arquivo:       'Relatorio_Mensal',
        doPeriodo:     'do mês',
    };
    return {
        tipo:          'semanal',
        titulo:        'Relatório Semanal de Telemetria',
        tituloInfo:    `Relatorio Semanal ${periodo ? periodo.tag : ''}`.trim(),
        abaResumo:     'Resumo Semanal',
        eventos:       'Eventos operacionais da semana',
        eventosTitulo: 'Eventos Operacionais da Semana',
        emCurso:       'Semana em curso: os dias marcados com "—" ainda não ocorreram.',
        arquivo:       'Relatorio_Semanal',
        doPeriodo:     'da semana',
    };
}

// Variação percentual entre dois totais. Sem base (anterior zerado) não há
// percentual que faça sentido: devolve null e os renderizadores mostram "—".
function variacaoPct(atual, anterior) {
    const a = parseFloat(atual) || 0, b = parseFloat(anterior) || 0;
    if (b <= 0) return null;
    return ((a - b) / b) * 100;
}

// "+12,3%" / "-4,0%" / "—"
function fmtVariacao(pct) {
    if (pct === null || pct === undefined || isNaN(pct)) return '—';
    const sinal = pct > 0 ? '+' : (pct < 0 ? '-' : '');
    return `${sinal}${fmtNum(Math.abs(pct), 1)}%`;
}

// ── Extração de eventos ──────────────────────────────────────────────────────
// Porta fiel da lógica de /api/reports/events (server.js), para que o relatório
// semanal mostre exatamente os mesmos eventos que a tela.

const TEMP_ALERTA_C = 80;
const FREQ_COV_HZ   = 2.0;
const TEMP_MIN      = -20;
const TEMP_MAX      = 150;

function construirEventos(linhas, isCFW, { maxFaultCode }) {
    const eventos = [];
    let lastFreq = null, lastSetpoint = null, lastStatus = null;
    let lastFault = null, lastFaultH1 = null, lastAlarm = null;
    let tempAlerta = false;

    const codigo = (v, prefixo = 'F') => {
        const n = parseInt(v);
        if (!n) return null;
        return isCFW ? `${prefixo}${String(n).padStart(4, '0')}` : `E${String(n).padStart(3, '0')}`;
    };

    linhas.forEach(row => {
        const d  = row.data || {};
        const ts = row.created_at;

        const corrompido = d._corrupted ||
            (!isNaN(parseFloat(d.setpoint_hz)) && parseFloat(d.setpoint_hz) > 500) ||
            (parseFloat(d.freq_hz ?? d.freq ?? 0) > 500);

        const freq     = parseFloat(d.freq_hz ?? d.freq ?? 0);
        const setpoint = parseFloat(d.setpoint_hz ?? NaN);
        const status   = parseInt(d.status ?? 0);

        const tempBruta = isCFW
            ? (d.heatsink_temp_c !== undefined ? parseFloat(d.heatsink_temp_c) : null)
            : (d.temperature_c   !== undefined ? parseFloat(d.temperature_c)   : null);
        const temp = (tempBruta !== null && tempBruta >= TEMP_MIN && tempBruta <= TEMP_MAX)
            ? tempBruta : null;

        const fh1Bruto   = parseInt(isCFW ? (d.fault_h1 ?? 0) : (d.error_1 ?? 0));
        const faultH1    = (fh1Bruto > 0 && fh1Bruto <= maxFaultCode) ? fh1Bruto : 0;
        const faBruto    = parseInt(isCFW ? (d.fault_code ?? 0) : (d.current_error ?? 0));
        const faultAtivo = (faBruto > 0 && faBruto <= maxFaultCode) ? faBruto : 0;
        const alBruto    = parseInt(isCFW ? (d.alarm_code ?? 0) : 0);
        const alarmAtivo = (alBruto > 0 && alBruto <= maxFaultCode) ? alBruto : 0;

        if (lastStatus === null) {
            lastFreq     = freq;
            lastSetpoint = isNaN(setpoint) ? null : setpoint;
            lastStatus   = status;
            lastFault    = faultAtivo;
            lastFaultH1  = faultH1;
            lastAlarm    = alarmAtivo;
            return;
        }

        // ── Falhas: processadas mesmo em registros corrompidos ───────────────
        if (faultH1 !== lastFaultH1 && faultH1 > 0) {
            const curBruta = isCFW ? parseFloat(d.last_fault_current_a) : parseFloat(d.current_a);
            const ccBruta  = isCFW ? parseInt(d.last_fault_dc_v) : null;
            const snapshotOk = !(
                (curBruta !== null && !isNaN(curBruta) && curBruta > 2000) ||
                (ccBruta  !== null && !isNaN(ccBruta)  && ccBruta  > 1000)
            );
            const detalhe = snapshotOk ? (isCFW ? {
                current_a: d.last_fault_current_a !== undefined ? parseFloat(d.last_fault_current_a) : null,
                dc_v:      d.last_fault_dc_v      !== undefined ? parseInt(d.last_fault_dc_v)        : null,
                freq_hz:   d.last_fault_freq_hz   !== undefined ? parseFloat(d.last_fault_freq_hz)   : null,
                temp_c:    d.last_fault_temp_c    !== undefined ? parseInt(d.last_fault_temp_c)      : null,
            } : {
                current_a: d.current_a !== undefined ? parseFloat(d.current_a) : null,
                temp_c:    temp,
            }) : {};
            eventos.push({ time: ts, type: 'fault', val: codigo(faultH1) || `Falha ${faultH1}`, detail: detalhe });
            lastFaultH1 = faultH1;
        }

        if (faultAtivo > 0 && lastFault === 0) {
            if (faultH1 === lastFaultH1 || faultH1 === 0) {
                eventos.push({ time: ts, type: 'fault_active', val: codigo(faultAtivo) || 'Falha Ativa', detail: {} });
            }
        }
        if (lastFault > 0 && faultAtivo === 0) {
            eventos.push({ time: ts, type: 'fault_clear', val: 'Falha Resolvida', detail: {} });
        }
        lastFault = faultAtivo;

        if (alarmAtivo > 0 && lastAlarm === 0) {
            eventos.push({ time: ts, type: 'alarm_active', val: codigo(alarmAtivo, 'A') || 'Alarme Ativo', detail: {} });
        }
        if (lastAlarm > 0 && alarmAtivo === 0) {
            eventos.push({ time: ts, type: 'alarm_clear', val: 'Alarme Resolvido', detail: {} });
        }
        lastAlarm = alarmAtivo;

        // Registros corrompidos não geram eventos de status/velocidade/temperatura
        if (corrompido) return;

        if (status !== lastStatus) {
            if (status >= 1 && lastStatus === 0) {
                eventos.push({ time: ts, type: 'start', val: 'Operando', detail: { freq_hz: freq, current_a: d.current_a } });
            } else if (status === 0 && lastStatus >= 1) {
                eventos.push({ time: ts, type: 'stop', val: 'Parou', detail: { freq_hz: lastFreq, current_a: d.current_a } });
            } else if (status === 4) {
                eventos.push({ time: ts, type: 'fault_active', val: 'Falha Ativa', detail: {} });
            }
            lastStatus = status;
        }

        if (isCFW && !isNaN(setpoint) && lastSetpoint !== null) {
            if (Math.abs(setpoint - lastSetpoint) >= FREQ_COV_HZ && lastSetpoint > 0 && setpoint > 0) {
                eventos.push({ time: ts, type: 'speed',
                    val: `${lastSetpoint.toFixed(1)} → ${setpoint.toFixed(1)} Hz`,
                    detail: { from_hz: lastSetpoint, to_hz: setpoint, current_a: d.current_a } });
            }
            lastSetpoint = setpoint;
        } else if (!isCFW && Math.abs(freq - lastFreq) >= FREQ_COV_HZ) {
            eventos.push({ time: ts, type: 'speed',
                val: `${lastFreq.toFixed(1)} → ${freq.toFixed(1)} Hz`,
                detail: { from_hz: lastFreq, to_hz: freq, current_a: d.current_a } });
            lastFreq = freq;
        }
        if (isCFW) lastFreq = freq;

        if (temp !== null) {
            if (!tempAlerta && temp >= TEMP_ALERTA_C) {
                eventos.push({ time: ts, type: 'temp', val: `Temperatura Alta: ${temp}°C`, detail: { temp_c: temp } });
                tempAlerta = true;
            } else if (tempAlerta && temp < TEMP_ALERTA_C - 5) {
                tempAlerta = false;
            }
        }
    });

    return eventos;
}

// ── Coleta e agregação dos dados do período (semana ou mês) ──────────────────

/**
 * @param {object}  opts
 * @param {object}  opts.pool       pool do pg
 * @param {object}  opts.periodo    retorno de semanaDe() ou mesDe()
 * @param {object}  opts.semana     nome antigo de `periodo` (ainda aceito)
 * @param {?string} opts.empresa    null = todas (super-admin); '' ou nome = filtra
 * @param {object}  opts.dicts      { CFW500_FAULTS, CFW500_ALARMS, SSW07_ERRORS }
 * @param {object}  opts.limites    { CFW_MAX_FAULT_CODE, SSW_MAX_FAULT_CODE }
 * @param {boolean} opts.comEventos false pula a leitura de telemetry (mais rápido)
 */
async function coletarPeriodo({ pool, periodo, semana: semanaAntiga, empresa, dicts, limites, comEventos = true }) {
    const semana = periodo || semanaAntiga;
    if (!semana) throw new Error('Período do relatório não informado');
    const params = [];
    let filtro = '';
    if (empresa !== null && empresa !== undefined) {
        params.push(empresa);
        filtro = `AND empresa = $${params.length}`;
    }

    const maqRes = await pool.query(
        `SELECT id, name, device_type, sector, grupo, empresa, custo_kwh
           FROM machines
          WHERE active = TRUE ${filtro}
          ORDER BY COALESCE(grupo,'') ASC, COALESCE(sector,'') ASC, name ASC`,
        params
    );

    const equipamentos = maqRes.rows.map(m => ({
        id:          m.id,
        name:        m.name || `Equipamento ${m.id}`,
        device_type: m.device_type || 'CFW500',
        sector:      m.sector  || '',
        grupo:       m.grupo   || '',
        empresa:     m.empresa || '',
        custo_kwh:   parseFloat(m.custo_kwh || 0.75),
        porDia:      {},
        totKwh: 0, totCusto: 0, totRuntime: 0,
        eventos: [], nFalhas: 0, nAlarmes: 0,
        isCFW: (m.device_type || 'CFW500').toUpperCase().startsWith('CFW'),
    }));

    const porId = new Map(equipamentos.map(e => [e.id, e]));

    // ── Consumo diário (daily_stats) — uma query para todos ──────────────────
    if (equipamentos.length) {
        const ids = equipamentos.map(e => e.id);
        const dsRes = await pool.query(
            `SELECT ds.machine_id,
                    to_char(ds.data_ref, 'YYYY-MM-DD')  AS dia,
                    SUM(ds.runtime_seconds)             AS runtime,
                    SUM(ds.kwh_total)                   AS kwh,
                    SUM(ds.kwh_total * m.custo_kwh)     AS custo
               FROM daily_stats ds
               JOIN machines m ON m.id = ds.machine_id
              WHERE ds.machine_id = ANY($1::int[])
                AND ds.data_ref >= $2::DATE AND ds.data_ref <= $3::DATE
              GROUP BY ds.machine_id, ds.data_ref
              ORDER BY ds.data_ref ASC`,
            [ids, semana.inicioISO, semana.fimISO]
        );

        dsRes.rows.forEach(r => {
            const eq = porId.get(r.machine_id);
            if (!eq) return;
            const kwh     = parseFloat(r.kwh || 0);
            const custo   = parseFloat(r.custo || 0);
            const runtime = parseInt(r.runtime || 0);
            eq.porDia[r.dia] = { kwh, custo, runtime };
            eq.totKwh     += kwh;
            eq.totCusto   += custo;
            eq.totRuntime += runtime;
        });
    }

    // ── Eventos por equipamento (telemetry) ─────────────────────────────────
    // Sequencial de propósito: com muitos equipamentos, disparar todas as
    // consultas juntas esgota o pool (max 10) e concorre com o polling Modbus.
    if (comEventos) {
        for (const eq of equipamentos) {
            const telRes = await pool.query(
                `SELECT data, created_at FROM telemetry
                  WHERE machine_id = $1 AND created_at BETWEEN $2 AND $3
                  ORDER BY created_at ASC`,
                [eq.id, semana.from, semana.to]
            );
            eq.eventos = construirEventos(telRes.rows, eq.isCFW, {
                maxFaultCode: eq.isCFW ? limites.CFW_MAX_FAULT_CODE : limites.SSW_MAX_FAULT_CODE,
            });
            eq.nFalhas  = eq.eventos.filter(e => e.type === 'fault' || e.type === 'fault_active').length;
            eq.nAlarmes = eq.eventos.filter(e => e.type === 'alarm_active').length;
        }
    }

    // ── Totais por dia e gerais ─────────────────────────────────────────────
    const totaisDia = {};
    semana.dias.forEach(dia => {
        totaisDia[dia] = { kwh: 0, custo: 0, runtime: 0 };
        equipamentos.forEach(eq => {
            const v = eq.porDia[dia];
            if (!v) return;
            totaisDia[dia].kwh     += v.kwh;
            totaisDia[dia].custo   += v.custo;
            totaisDia[dia].runtime += v.runtime;
        });
    });

    const totais = equipamentos.reduce((acc, eq) => ({
        kwh:      acc.kwh      + eq.totKwh,
        custo:    acc.custo    + eq.totCusto,
        runtime:  acc.runtime  + eq.totRuntime,
        nFalhas:  acc.nFalhas  + eq.nFalhas,
        nAlarmes: acc.nAlarmes + eq.nAlarmes,
        nEventos: acc.nEventos + eq.eventos.length,
    }), { kwh: 0, custo: 0, runtime: 0, nFalhas: 0, nAlarmes: 0, nEventos: 0 });

    // Rótulo de empresa para o subtítulo do relatório
    const distintas = [...new Set(equipamentos.map(e => e.empresa).filter(Boolean))];
    const empresaLabel = empresa
        ? empresa
        : (distintas.length === 1 ? distintas[0] : 'Todas as empresas');

    // ── Só no mensal: resumo por semana e comparativo com o mês anterior ────
    let semanas = null, comparativo = null;
    if (semana.tipo === 'mensal') {
        semanas = semana.semanas.map(s => {
            const soma = { kwh: 0, custo: 0, runtime: 0 };
            s.dias.forEach(dia => {
                const t = totaisDia[dia];
                if (!t) return;
                soma.kwh += t.kwh; soma.custo += t.custo; soma.runtime += t.runtime;
            });
            return { ...s, nDias: s.dias.length, ...soma };
        });

        const ant = semana.anterior;
        equipamentos.forEach(eq => { eq.ant = { kwh: 0, custo: 0, runtime: 0 }; });

        if (equipamentos.length) {
            const antRes = await pool.query(
                `SELECT ds.machine_id,
                        SUM(ds.runtime_seconds)          AS runtime,
                        SUM(ds.kwh_total)                AS kwh,
                        SUM(ds.kwh_total * m.custo_kwh)  AS custo
                   FROM daily_stats ds
                   JOIN machines m ON m.id = ds.machine_id
                  WHERE ds.machine_id = ANY($1::int[])
                    AND ds.data_ref >= $2::DATE AND ds.data_ref <= $3::DATE
                  GROUP BY ds.machine_id`,
                [equipamentos.map(e => e.id), ant.inicioISO, ant.fimISO]
            );
            antRes.rows.forEach(r => {
                const eq = porId.get(r.machine_id);
                if (!eq) return;
                eq.ant = {
                    kwh:     parseFloat(r.kwh   || 0),
                    custo:   parseFloat(r.custo || 0),
                    runtime: parseInt(r.runtime || 0),
                };
            });
        }

        const totAnt = equipamentos.reduce((acc, eq) => ({
            kwh:     acc.kwh     + eq.ant.kwh,
            custo:   acc.custo   + eq.ant.custo,
            runtime: acc.runtime + eq.ant.runtime,
        }), { kwh: 0, custo: 0, runtime: 0 });

        // Média diária sobre os dias que de fato decorreram: num mês em curso
        // dividir por 30 ou 31 puxaria a média para baixo sem motivo.
        const nDiasAtual = Math.max(semana.nDiasDecorridos, 0);
        comparativo = {
            anterior:   ant,
            nDiasAtual,
            totaisAnt:  totAnt,
            // Sem nenhum registro no mês anterior não há o que comparar
            temBase:    totAnt.kwh > 0 || totAnt.runtime > 0,
            mediaDia:    nDiasAtual ? totais.kwh / nDiasAtual : 0,
            mediaDiaAnt: ant.nDias  ? totAnt.kwh / ant.nDias  : 0,
            nota: ant.parcial
                ? `Mês em curso: a comparação usa o mesmo intervalo de ${ant.nome} (${ant.label}).`
                : `Comparação com ${ant.nome} (${ant.label}).`,
        };
    }

    // `semana` continua no retorno com o nome antigo; `periodo` é o mesmo objeto.
    return { periodo: semana, semana, equipamentos, totaisDia, totais, empresaLabel, dicts, semanas, comparativo };
}

// Nome antigo, mantido para quem ainda chama assim
const coletarSemana = coletarPeriodo;

// Descrição textual de um código F/A/E, para anexar ao lado do código
function descricaoDoCodigo(val, dicts) {
    const m = /^([FAE])0*(\d+)$/.exec(String(val || ''));
    if (!m) return null;
    const n = parseInt(m[2]);
    if (m[1] === 'F') return dicts.CFW500_FAULTS[n] || null;
    if (m[1] === 'A') return dicts.CFW500_ALARMS[n] || null;
    if (m[1] === 'E') return dicts.SSW07_ERRORS[n]  || null;
    return null;
}

// Nome de arquivo seguro (sem acento, espaço ou caractere especial)
function nomeSeguro(s) {
    return String(s || 'Relatorio')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-zA-Z0-9 _-]/g, '')
        .trim().replace(/\s+/g, '_') || 'Relatorio';
}

// ── Logo ─────────────────────────────────────────────────────────────────────

function carregarLogo() {
    const candidatos = [
        { file: path.join(__dirname, 'frontend', 'logo.jpg'), ext: 'jpeg' },
        { file: path.join(__dirname, 'frontend', 'logo.png'), ext: 'png'  },
        { file: path.join(__dirname, 'frontend', 'public', 'logo.jpg'), ext: 'jpeg' },
        { file: path.join(__dirname, 'frontend', 'public', 'logo.png'), ext: 'png'  },
    ];
    const achado = candidatos.find(c => { try { return fs.existsSync(c.file); } catch { return false; } });
    if (!achado) return { buf: null, ext: 'jpeg' };
    try { return { buf: fs.readFileSync(achado.file), ext: achado.ext }; }
    catch { return { buf: null, ext: 'jpeg' }; }
}

module.exports = {
    NAVY, BRANCO, AZ_CLARO, BORDA, TIPO_COR, TIPO_LABEL,
    semanaDe, mesDe, textos, construirEventos, coletarPeriodo, coletarSemana,
    variacaoPct, fmtVariacao,
    descricaoDoCodigo, carregarLogo, nomeSeguro,
    fmtDataISO, fmtDataCompleta, fmtDataHora, fmtHoras, fmtHHMM, fmtNum, diaDaSemana, pdfSafe,
    excelDuracao, EXCEL_DURACAO_FMT,
};
