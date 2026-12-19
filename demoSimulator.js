'use strict';

/**
 * demoSimulator.js — Ambiente de demonstração para clientes
 *
 * Cria (uma única vez) uma empresa fictícia com um gateway DR164 "virtual" e um
 * conjunto de equipamentos WEG (CFW500 e SSW07), e passa a gerar leituras
 * realistas em tempo real pelo MESMO caminho das leituras reais
 * (processarTelemetria). Assim dashboard, gráficos, relatórios, horímetro,
 * kWh e alertas funcionam sem nenhuma alteração no frontend.
 *
 * Variáveis de ambiente:
 *   DEMO_ENABLED   = true|false  (padrão: true)
 *   DEMO_USERNAME  = demo
 *   DEMO_PASSWORD  = demo2026    (troque em produção se quiser)
 *   DEMO_EMPRESA   = "Fábrica Modelo (Demonstração)"
 *   DEMO_POLL_MS   = 5000        (intervalo entre leituras simuladas)
 *
 * Nada aqui toca em dados de clientes reais: tudo fica isolado pela empresa
 * DEMO_EMPRESA e pelo gateway de serial DEMO_SERIAL.
 */

const DEMO_SERIAL = '00000000000000000001'; // 20 dígitos — passa na validação de serial do /api/gateways/register

function cfg() {
    return {
        enabled:  (process.env.DEMO_ENABLED || 'true').toLowerCase() !== 'false',
        username: process.env.DEMO_USERNAME || 'demo',
        password: process.env.DEMO_PASSWORD || 'demo2026',
        empresa:  process.env.DEMO_EMPRESA  || 'Fábrica Modelo (Demonstração)',
        pollMs:   parseInt(process.env.DEMO_POLL_MS || '5000'),
    };
}

// ── Equipamentos simulados ────────────────────────────────────────────────────
// Cada máquina tem um "perfil" que descreve como ela se comporta ao longo do dia.
//   nominalHz / nominalA / nominalKw: ponto de operação típico
//   duty: probabilidade de estar rodando dentro do turno
//   shift: [horaInicio, horaFim] do turno (horário de Brasília)
//   faultEvery/faultLen (min): a cada ~N minutos entra em falha por M minutos
const MACHINES = [
    { lora_id: 'DEMO-BD01', slave: 1, type: 'CFW500', name: 'Bomba Dosadora 01',   sector: 'Dosagem',    grupo: 'Skid de Dosagem 01', operator: 'Turno A',
      profile: { nominalHz: 48, nominalA: 4.2,  nominalKw: 2.1,  duty: 0.92, shift: [6, 22],  setpointSteps: [35, 42, 48, 55] } },
    { lora_id: 'DEMO-BD02', slave: 2, type: 'CFW500', name: 'Bomba Dosadora 02',   sector: 'Dosagem',    grupo: 'Skid de Dosagem 01', operator: 'Turno A',
      profile: { nominalHz: 40, nominalA: 3.6,  nominalKw: 1.6,  duty: 0.80, shift: [6, 22],  setpointSteps: [30, 40, 45] } },
    { lora_id: 'DEMO-AG01', slave: 3, type: 'CFW500', name: 'Agitador Tanque 01',  sector: 'Preparo',    grupo: 'Preparo de Produto', operator: 'Turno A',
      profile: { nominalHz: 60, nominalA: 9.8,  nominalKw: 5.5,  duty: 0.97, shift: [0, 24],  setpointSteps: [60] } },
    { lora_id: 'DEMO-CP01', slave: 4, type: 'CFW500', name: 'Compressor de Ar 01', sector: 'Utilidades', grupo: 'Utilidades',         operator: 'Manutenção',
      profile: { nominalHz: 60, nominalA: 28.5, nominalKw: 15.0, duty: 0.70, shift: [5, 23],  setpointSteps: [60], faultEvery: 150, faultLen: 8, faultCode: 21 } },
    { lora_id: 'DEMO-BT01', slave: 5, type: 'SSW07',  name: 'Bomba de Transferência', sector: 'Utilidades', grupo: 'Utilidades',     operator: 'Turno A',
      profile: { nominalA: 18.0, nominalKva: 11.0, duty: 0.55, shift: [6, 20] } },
    { lora_id: 'DEMO-EX01', slave: 6, type: 'SSW07',  name: 'Exaustor Linha 2',    sector: 'Produção',   grupo: 'Linha 2',            operator: 'Turno B',
      profile: { nominalA: 12.5, nominalKva: 7.5,  duty: 0.95, shift: [0, 24], faultEvery: 400, faultLen: 5, faultCode: 5 } },
];

// ── utilidades ────────────────────────────────────────────────────────────────
const rnd   = (a, b) => a + Math.random() * (b - a);
const round = (v, d = 1) => parseFloat(v.toFixed(d));
const clampN = (v, a, b) => Math.min(b, Math.max(a, v));

function horaBrasilia(d = new Date()) {
    const s = d.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour12: false, hour: '2-digit', minute: '2-digit' });
    const [h, m] = s.split(':').map(Number);
    return h + m / 60;
}

// ── Estado em memória de cada máquina simulada ────────────────────────────────
// Guarda setpoint atual, frequência (com rampa), temperatura e falha ativa.
const sim = {};

function initSim(m) {
    sim[m.lora_id] = {
        running:   false,
        setpoint:  m.profile.nominalHz || 0,
        freq:      0,
        temp:      38 + rnd(-2, 2),
        faultUntil: 0,
        nextFaultAt: Date.now() + (m.profile.faultEvery ? rnd(0.5, 1) * m.profile.faultEvery * 60000 : Infinity),
        nextDecisionAt: 0,
        nextSetpointAt: 0,
    };
}

// Decide (a cada ~2–6 min) se a máquina deve estar rodando, respeitando turno e duty
function decidirEstado(m, s, now) {
    if (now < s.nextDecisionAt) return;
    s.nextDecisionAt = now + rnd(2, 6) * 60000;
    const h = horaBrasilia();
    const [ini, fim] = m.profile.shift;
    const dentroTurno = h >= ini && h < fim;
    const deveRodar = dentroTurno ? Math.random() < m.profile.duty : Math.random() < 0.05;
    s.running = deveRodar;
}

// Ocasionalmente o operador muda o setpoint (só CFW500 com mais de um degrau)
function decidirSetpoint(m, s, now) {
    const steps = m.profile.setpointSteps || [];
    if (steps.length < 2 || now < s.nextSetpointAt) return;
    s.nextSetpointAt = now + rnd(8, 25) * 60000;
    s.setpoint = steps[Math.floor(Math.random() * steps.length)];
}

// Falhas simuladas (raras) para demonstrar alertas e histórico de eventos
function decidirFalha(m, s, now) {
    if (!m.profile.faultEvery) return false;
    if (now < s.faultUntil) return true;
    if (now >= s.nextFaultAt) {
        s.faultUntil  = now + m.profile.faultLen * 60000;
        s.nextFaultAt = s.faultUntil + rnd(0.7, 1.3) * m.profile.faultEvery * 60000;
        return true;
    }
    return false;
}

// ── Geração de leitura CFW500 (mesmos campos que registerMap.CFW500.decode) ──
function leituraCFW500(m, s, dtSeg) {
    const p = m.profile;
    const emFalha = decidirFalha(m, s, Date.now());
    const alvo = (s.running && !emFalha) ? s.setpoint : 0;

    // Rampa de aceleração/desaceleração: ~10 Hz/s
    const passo = 10 * dtSeg;
    if (s.freq < alvo) s.freq = Math.min(alvo, s.freq + passo);
    else if (s.freq > alvo) s.freq = Math.max(alvo, s.freq - passo);

    const carga   = s.freq > 0 ? (s.freq / (p.nominalHz || 60)) : 0;    // 0..1
    const ruido   = rnd(0.96, 1.04);
    const current = s.freq > 0 ? p.nominalA * (0.35 + 0.65 * carga) * ruido : 0;
    const powerKw = s.freq > 0 ? p.nominalKw * Math.pow(carga, 1.8) * ruido : 0;
    const torque  = s.freq > 0 ? clampN(55 + 35 * carga + rnd(-5, 5), 0, 110) : 0;

    // Temperatura do dissipador segue a carga lentamente
    const tempAlvo = 36 + 22 * carga;
    s.temp += (tempAlvo - s.temp) * 0.02 * dtSeg + rnd(-0.15, 0.15);

    const dc = 530 + rnd(-6, 6) - (s.freq > 0 ? 8 * carga : 0);
    let status_word = 0x0001;              // pronto
    let status = 0;
    if (emFalha) { status_word = 0x0008; status = 4; }
    else if (s.freq > 0.5) { status_word = 0x0003; status = 1; }

    const faultCode = emFalha ? (p.faultCode || 21) : 0;

    return {
        online: true, slaveId: m.slave, type: 'CFW500',
        setpoint_hz:     round(s.setpoint),
        freq_hz:         round(s.freq),
        current_a:       round(current),
        dc_link_v:       Math.round(dc),
        ac_input_v:      round(dc / 1.35),
        status_word, status,
        torque_pct:      round(torque),
        power_kw:        round(powerKw),
        out_power_kw:    round(powerKw),
        heatsink_temp_c: Math.round(s.temp),
        alarm_code: 0,
        fault_code: faultCode,
        fault_h1:   faultCode,
        fault_h2: 0, fault_h3: 0,
    };
}

// ── Geração de leitura SSW07 (mesmos campos que registerMap.SSW07.decode) ────
function leituraSSW07(m, s) {
    const p = m.profile;
    const now = Date.now();
    const emFalha = decidirFalha(m, s, now);
    const rodando = s.running && !emFalha;
    const ruido = rnd(0.95, 1.05);
    const current = rodando ? p.nominalA * ruido : 0;

    const tempAlvo = rodando ? 48 : 32;
    s.temp += (tempAlvo - s.temp) * 0.03 + rnd(-0.2, 0.2);

    let p006_status, p006_label, status;
    if (emFalha)      { p006_status = 7;  p006_label = `Erro E${String(p.faultCode).padStart(3, '0')}`; status = 4; }
    else if (rodando) { p006_status = 4;  p006_label = 'Rodando';  status = 1; }
    else              { p006_status = 1;  p006_label = 'Pronto';   status = 0; }

    return {
        online: true, slaveId: m.slave, type: 'SSW07',
        current_a:    round(current),
        current_r:    round(current * rnd(0.98, 1.02)),
        current_s:    round(current * rnd(0.98, 1.02)),
        current_t:    round(current * rnd(0.98, 1.02)),
        apparent_kva: round(rodando ? p.nominalKva * ruido : 0),
        tensao_entrada: 380,
        temperature_c: round(s.temp),
        p006_status, p006_label, status,
        current_error: emFalha ? p.faultCode : 0,
        error_1: emFalha ? p.faultCode : 0, error_2: 0, error_3: 0, error_4: 0,
    };
}

// ── Cadastro inicial (idempotente) ───────────────────────────────────────────
async function garantirCadastro(pool, bcrypt) {
    const c = cfg();

    // Usuário demo (role operador → enxerga apenas a própria empresa)
    const hash = await bcrypt.hash(c.password, 12);
    await pool.query(
        `INSERT INTO users (name, username, password, role, empresa, recebe_relatorio, recebe_relatorio_mensal)
         VALUES ($1,$2,$3,'operador',$4,FALSE,FALSE)
         ON CONFLICT (username) DO UPDATE SET password=$3, empresa=$4, role='operador',
             recebe_relatorio=FALSE, recebe_relatorio_mensal=FALSE`,
        ['Visitante (Demonstração)', c.username, hash, c.empresa]
    );

    // Gateway virtual
    await pool.query(
        `INSERT INTO gateways_registry (serial_number, mac_address, model, label, last_ip, last_seen, connected_at, status, active, empresa)
         VALUES ($1,'DE:MO:00:00:00:01','USR-DR164 (simulado)','Gateway Demo — Painel Principal','127.0.0.1',NOW(),NOW(),'online',TRUE,$2)
         ON CONFLICT (serial_number) DO UPDATE SET status='online', active=TRUE, empresa=$2, last_seen=NOW()`,
        [DEMO_SERIAL, c.empresa]
    );

    // Máquinas
    for (const m of MACHINES) {
        await pool.query(
            `INSERT INTO machines (lora_id, name, sector, operator, device_type, gateway_id, slave_id, active, grupo, empresa, custo_kwh, last_seen)
             VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8,$9,0.75,NOW())
             ON CONFLICT (lora_id) DO UPDATE SET name=$2, sector=$3, operator=$4, device_type=$5, gateway_id=$6, slave_id=$7, active=TRUE, grupo=$8, empresa=$9`,
            [m.lora_id, m.name, m.sector, m.operator, m.type, DEMO_SERIAL, m.slave, m.grupo, c.empresa]
        );
    }

    // slave_config do gateway (o que a tela de Gateways mostra)
    const sc = MACHINES.map(m => ({ slaveId: m.slave, type: m.type, name: m.name, lora_id: m.lora_id }));
    await pool.query(`UPDATE gateways_registry SET slave_config=$1 WHERE serial_number=$2`, [JSON.stringify(sc), DEMO_SERIAL]);
}

// ── Histórico inicial (só na primeira vez) ───────────────────────────────────
// Gera 30 dias de daily_stats + 7 dias de telemetria a cada 15 min, para que
// relatórios, gráficos de energia e histórico tenham conteúdo logo no 1º acesso.
async function semearHistorico(pool) {
    const ids = await pool.query(`SELECT id, lora_id, device_type FROM machines WHERE lora_id = ANY($1)`, [MACHINES.map(m => m.lora_id)]);
    const jaTem = await pool.query(`SELECT COUNT(*)::int AS n FROM daily_stats WHERE machine_id = ANY($1)`, [ids.rows.map(r => r.id)]);
    if (jaTem.rows[0].n > 0) return false;

    console.log('[Demo] Gerando histórico inicial (30 dias de estatísticas + 7 dias de telemetria)...');
    const hoje = new Date();
    for (const row of ids.rows) {
        const m = MACHINES.find(x => x.lora_id === row.lora_id);
        const p = m.profile;
        const horasTurno = (p.shift[1] - p.shift[0]);
        const kwNom = p.nominalKw || (p.nominalKva ? p.nominalKva * 0.85 : 5);

        let runtimeTotal = 0, kwhTotal = 0;
        for (let d = 30; d >= 1; d--) {
            const dia = new Date(hoje); dia.setDate(hoje.getDate() - d);
            const dow = dia.getDay();                       // 0=dom
            const fator = dow === 0 ? 0.15 : dow === 6 ? 0.6 : rnd(0.85, 1.05);
            const horas = clampN(horasTurno * p.duty * fator, 0, 24);
            const runtime = Math.round(horas * 3600);
            const kwh = round(horas * kwNom * rnd(0.75, 0.95), 3);
            runtimeTotal += runtime; kwhTotal += kwh;
            const ref = dia.toISOString().slice(0, 10);
            await pool.query(
                `INSERT INTO daily_stats (machine_id, data_ref, runtime_seconds, kwh_total) VALUES ($1,$2,$3,$4)
                 ON CONFLICT (machine_id, data_ref) DO NOTHING`,
                [row.id, ref, runtime, kwh]
            );
        }

        // Horímetro/kWh acumulados "de vida" (valores plausíveis para um equipamento com alguns anos)
        const runtimeVida = runtimeTotal * rnd(18, 30);
        const kwhVida     = kwhTotal * rnd(18, 30);
        await pool.query(`UPDATE machines SET runtime_seconds=$1, kwh_acumulado=$2 WHERE id=$3`,
            [Math.round(runtimeVida), round(kwhVida, 3), row.id]);

        // Telemetria dos últimos 7 dias a cada 15 min
        const s = { running: false, setpoint: p.nominalHz || 0, freq: 0, temp: 40, faultUntil: 0, nextFaultAt: Infinity, nextDecisionAt: 0, nextSetpointAt: 0 };
        const inicio = Date.now() - 7 * 86400000;
        const valores = [];
        for (let t = inicio; t < Date.now() - 60000; t += 15 * 60000) {
            const h = horaBrasilia(new Date(t));
            const dentro = h >= p.shift[0] && h < p.shift[1];
            s.running = dentro ? Math.random() < p.duty : Math.random() < 0.05;
            if (m.type === 'SSW07') {
                const r = leituraSSW07(m, s);
                valores.push([row.id, JSON.stringify(r), new Date(t)]);
            } else {
                s.freq = s.running ? s.setpoint : 0; // sem rampa no histórico
                const r = leituraCFW500(m, s, 0);
                valores.push([row.id, JSON.stringify(r), new Date(t)]);
            }
        }
        // insert em lotes
        for (let i = 0; i < valores.length; i += 200) {
            const lote = valores.slice(i, i + 200);
            const ph = lote.map((_, k) => `($${k*3+1},$${k*3+2},$${k*3+3})`).join(',');
            await pool.query(`INSERT INTO telemetry (machine_id, data, created_at) VALUES ${ph}`, lote.flat());
        }
    }
    console.log('[Demo] Histórico inicial gerado.');
    return true;
}

// ── Loop em tempo real ───────────────────────────────────────────────────────
let timer = null;

function iniciarLoop({ pool, estadoGlobal, processarTelemetria }) {
    const c = cfg();
    MACHINES.forEach(initSim);
    let ultimo = Date.now();

    const tick = async () => {
        const now = Date.now();
        const dtSeg = clampN((now - ultimo) / 1000, 0, 60);
        ultimo = now;
        for (const m of MACHINES) {
            if (!estadoGlobal[m.lora_id]) continue;   // ainda não carregado na memória
            const s = sim[m.lora_id];
            decidirEstado(m, s, now);
            decidirSetpoint(m, s, now);
            const leitura = m.type === 'SSW07' ? leituraSSW07(m, s) : leituraCFW500(m, s, dtSeg);
            try { await processarTelemetria(m.lora_id, m.type, leitura); }
            catch (e) { console.warn('[Demo]', m.name, e.message); }
        }
    };

    timer = setInterval(tick, c.pollMs);
    tick();

    // Mantém o gateway virtual "online" na tela de Gateways
    setInterval(() => {
        pool.query(`UPDATE gateways_registry SET status='online', last_seen=NOW() WHERE serial_number=$1`, [DEMO_SERIAL]).catch(() => {});
    }, 60000);
}

async function start({ pool, bcrypt, estadoGlobal, processarTelemetria, carregarMemoria }) {
    const c = cfg();
    if (!c.enabled) { console.log('[Demo] Desativado (DEMO_ENABLED=false)'); return; }
    try {
        await garantirCadastro(pool, bcrypt);
        const semeado = await semearHistorico(pool);
        await carregarMemoria();                 // carrega as máquinas demo no estadoGlobal
        iniciarLoop({ pool, estadoGlobal, processarTelemetria });
        console.log(`[Demo] Ambiente de demonstração ativo — usuário "${c.username}", empresa "${c.empresa}", ${MACHINES.length} equipamentos${semeado ? ' (histórico semeado)' : ''}`);
    } catch (e) {
        console.error('[Demo] Falha ao iniciar ambiente de demonstração:', e.message);
    }
}

function stop() { if (timer) clearInterval(timer); }

module.exports = { start, stop, cfg, DEMO_SERIAL, MACHINES };
