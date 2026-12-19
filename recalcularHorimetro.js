'use strict';

/**
 * Recalcula daily_stats.runtime_seconds a partir da tabela telemetry.
 *
 * Por que existe: até a correção do acumulador, daily_stats.runtime_seconds
 * recebia o tempo de POLLING em vez do tempo de operação — todo equipamento
 * conectado marcava ~24h/dia. Este script reconstrói o valor correto.
 *
 * Como funciona: processarTelemetria grava uma linha em telemetry sempre que o
 * status muda (cov = true), então toda transição liga/desliga está registrada.
 * Percorrendo as linhas em ordem e somando o intervalo entre cada par
 * consecutivo em que o equipamento estava operando, chega-se ao tempo real.
 *
 * Limites honestos:
 *   • só cobre o período ainda presente em telemetry (TELEMETRY_RETENTION_DAYS,
 *     padrão 180 dias). Dias mais antigos não têm como ser reconstruídos.
 *   • intervalos maiores que MAX_GAP (padrão 900s) são ignorados: é gateway
 *     offline, não máquina ligada. O valor precisa ser folgado em relação aos
 *     300s do save periódico da telemetria (INTERVALO_SAVE_MS em server.js),
 *     que na prática chega em 300–310s por causa do ciclo de polling — com
 *     teto de 300s o recálculo descartaria quase todos os intervalos.
 *
 * NÃO toca em kwh_total — esse valor sempre esteve correto.
 *
 * Uso:
 *   node recalcularHorimetro.js                 # simulação, não grava nada
 *   node recalcularHorimetro.js --aplicar       # grava
 *   node recalcularHorimetro.js --dias 30       # limita a janela
 *   node recalcularHorimetro.js --maquina 7     # uma máquina só
 */

require('dotenv').config();
const { Pool } = require('pg');

const TZ_OFFSET = '-03:00';   // Brasil sem horário de verão desde 2019
const MAX_GAP_S = parseInt(process.env.RECALC_MAX_GAP_S || '900');

// ── Argumentos ───────────────────────────────────────────────────────────────
const argv     = process.argv.slice(2);
const aplicar  = argv.includes('--aplicar');
const valorDe  = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };
const diasArg  = valorDe('--dias')    ? parseInt(valorDe('--dias'))    : null;
const maqArg   = valorDe('--maquina') ? parseInt(valorDe('--maquina')) : null;

if (argv.includes('--help') || argv.includes('-h')) {
    console.log(require('fs').readFileSync(__filename, 'utf8').split('*/')[0].replace(/^'use strict';\s*\/\*\*/, ''));
    process.exit(0);
}

const DB_URL = process.env.DATABASE_URL;
if (!DB_URL) { console.error('DATABASE_URL não definido.'); process.exit(1); }

const pool = new Pool({
    connectionString: DB_URL,
    max: 4,
    ssl: DB_URL.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
    options: '-c timezone=America/Sao_Paulo',
});

// ── Helpers ──────────────────────────────────────────────────────────────────

// Dia civil 'YYYY-MM-DD' em São Paulo
function diaSP(d) {
    return new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

// Instante 00:00 (SP) do dia seguinte ao de `d`
function proximaMeiaNoite(d) {
    const dia = diaSP(d);
    const meiaNoite = new Date(`${dia}T00:00:00.000${TZ_OFFSET}`);
    return new Date(meiaNoite.getTime() + 24 * 3600 * 1000);
}

/**
 * Distribui os segundos entre `inicio` e `fim` nos dias civis que eles cobrem.
 * Um turno que atravessa a meia-noite é repartido entre os dois dias.
 */
function acumularPorDia(acc, inicio, fim) {
    let t = new Date(inicio);
    const limite = new Date(fim);
    // Teto de segurança: nunca mais que ~2 dias por intervalo
    let voltas = 0;
    while (t < limite && voltas++ < 4) {
        const corte = proximaMeiaNoite(t);
        const ate   = corte < limite ? corte : limite;
        const dia   = diaSP(t);
        acc[dia] = (acc[dia] || 0) + (ate - t) / 1000;
        t = ate;
    }
}

// Réplica exata do critério de "operando" usado em processarTelemetria
function estaOperando(tipo, data) {
    if (!data || data._corrupted) return false;
    const status = parseInt(data.status ?? data.p006 ?? 0);
    if (tipo === 'SSW07') return status === 1 || status === 2;
    const freq = parseFloat(data.freq ?? data.freq_hz ?? 0);
    return status === 1 && freq > 0;
}

function fmtH(seg) {
    seg = Math.round(seg) || 0;
    return `${String(Math.floor(seg / 3600)).padStart(4)}h ${String(Math.floor((seg % 3600) / 60)).padStart(2, '0')}m`;
}

// ── Execução ─────────────────────────────────────────────────────────────────

(async () => {
    console.log(aplicar
        ? '### MODO APLICAR — daily_stats.runtime_seconds será reescrito ###\n'
        : '### SIMULAÇÃO — nada será gravado. Use --aplicar para valer. ###\n');

    const pMaq = [];
    let filtro = '';
    if (maqArg) { pMaq.push(maqArg); filtro = `WHERE id = $${pMaq.length}`; }

    const maquinas = (await pool.query(
        `SELECT id, name, device_type FROM machines ${filtro} ORDER BY id`, pMaq
    )).rows;

    if (!maquinas.length) { console.log('Nenhuma máquina encontrada.'); await pool.end(); return; }

    // Janela coberta pela telemetria que ainda existe
    const janela = (await pool.query(
        `SELECT MIN(created_at) AS ini, MAX(created_at) AS fim FROM telemetry`
    )).rows[0];
    if (!janela.ini) { console.log('Tabela telemetry vazia — nada a recalcular.'); await pool.end(); return; }

    let desde = new Date(janela.ini);
    if (diasArg) {
        const limite = new Date(Date.now() - diasArg * 24 * 3600 * 1000);
        if (limite > desde) desde = limite;
    }
    console.log(`Telemetria disponível: ${diaSP(janela.ini)} → ${diaSP(janela.fim)}`);
    console.log(`Janela a recalcular:   ${diaSP(desde)} → ${diaSP(janela.fim)}`);
    console.log(`Intervalo máximo entre leituras aceito como operação: ${MAX_GAP_S}s\n`);

    const totais = { linhasLidas: 0, diasAlterados: 0, antes: 0, depois: 0, semLinha: 0 };
    const atualizacoes = [];

    for (const maq of maquinas) {
        const tipo = (maq.device_type || 'CFW500').toUpperCase();

        const tel = (await pool.query(
            `SELECT created_at, data FROM telemetry
              WHERE machine_id = $1 AND created_at >= $2
              ORDER BY created_at ASC`,
            [maq.id, desde]
        )).rows;

        totais.linhasLidas += tel.length;

        // Soma os intervalos em que o equipamento estava operando
        const calculado = {};
        let ignoradosPorGap = 0, segundosPerdidosNoGap = 0;
        // Diagnóstico: o que os dados dizem sobre esta máquina
        const histStatus = {}, histStatusWord = {};
        let nOperando = 0;
        for (let i = 0; i < tel.length; i++) {
            const d = tel[i].data || {};
            const st = d.status ?? d.p006 ?? '?';
            histStatus[st] = (histStatus[st] || 0) + 1;
            if (d.status_word !== undefined) histStatusWord[d.status_word] = (histStatusWord[d.status_word] || 0) + 1;
            if (estaOperando(tipo, d)) nOperando++;
        }
        for (let i = 0; i < tel.length - 1; i++) {
            const gap = (new Date(tel[i + 1].created_at) - new Date(tel[i].created_at)) / 1000;
            if (gap <= 0) continue;
            if (gap > MAX_GAP_S) { ignoradosPorGap++; segundosPerdidosNoGap += gap; continue; }
            if (!estaOperando(tipo, tel[i].data)) continue;
            acumularPorDia(calculado, tel[i].created_at, tel[i + 1].created_at);
        }

        // Valores atuais no banco, na mesma janela
        const atuais = {};
        (await pool.query(
            `SELECT to_char(data_ref,'YYYY-MM-DD') AS dia, runtime_seconds
               FROM daily_stats
              WHERE machine_id = $1 AND data_ref >= $2::DATE AND data_ref <= $3::DATE`,
            [maq.id, diaSP(desde), diaSP(janela.fim)]
        )).rows.forEach(r => { atuais[r.dia] = parseInt(r.runtime_seconds || 0); });

        const dias = [...new Set([...Object.keys(atuais), ...Object.keys(calculado)])].sort();
        let mudouAqui = 0, somaAntes = 0, somaDepois = 0;

        for (const dia of dias) {
            const antes  = atuais[dia];
            const depois = Math.round(calculado[dia] || 0);

            if (antes === undefined) {
                // Dia com operação calculada mas sem linha em daily_stats.
                // Não inventamos linha: kwh_total dela seria desconhecido.
                if (depois > 0) totais.semLinha++;
                continue;
            }
            somaAntes  += antes;
            somaDepois += depois;
            if (antes === depois) continue;
            mudouAqui++;
            atualizacoes.push({ machine_id: maq.id, dia, depois });
        }

        totais.antes  += somaAntes;
        totais.depois += somaDepois;
        totais.diasAlterados += mudouAqui;

        const seta = somaDepois < somaAntes ? '↓' : (somaDepois > somaAntes ? '↑' : '=');
        console.log(
            `#${String(maq.id).padStart(3)} ${String(maq.name || '').slice(0, 26).padEnd(26)} ` +
            `${String(tipo).padEnd(7)} ${String(tel.length).padStart(6)} leituras  ` +
            `antes ${fmtH(somaAntes)}  ${seta} depois ${fmtH(somaDepois)}  ` +
            `(${mudouAqui} dia(s) a corrigir${ignoradosPorGap ? `, ${ignoradosPorGap} intervalo(s) > ${MAX_GAP_S}s ignorado(s) = ${fmtH(segundosPerdidosNoGap).trim()} fora`: ''})`
        );
        // Linha de diagnóstico: se "operando" está perto de 100% com a máquina
        // parada, o problema é o decode do status, não o acumulador.
        if (tel.length) {
            const pct = (100 * nOperando / tel.length).toFixed(0);
            const fmtHist = h => Object.entries(h).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' ');
            console.log(
                `      operando em ${pct}% das leituras | status {${fmtHist(histStatus)}}` +
                (Object.keys(histStatusWord).length ? ` | P006 bruto {${fmtHist(histStatusWord)}}` : '')
            );
        }
    }

    console.log('\n' + '─'.repeat(100));
    console.log(`Leituras de telemetria analisadas : ${totais.linhasLidas}`);
    console.log(`Dias a corrigir                   : ${totais.diasAlterados}`);
    console.log(`Tempo ligado — antes              : ${fmtH(totais.antes)}`);
    console.log(`Tempo ligado — depois             : ${fmtH(totais.depois)}`);
    if (totais.semLinha) {
        console.log(`Dias com operação mas sem linha em daily_stats (ignorados): ${totais.semLinha}`);
    }

    if (!aplicar) {
        console.log('\nNada foi gravado. Rode com --aplicar para efetivar.');
        await pool.end();
        return;
    }

    if (!atualizacoes.length) {
        console.log('\nNada a atualizar.');
        await pool.end();
        return;
    }

    // Tudo ou nada: uma transação só
    const cli = await pool.connect();
    try {
        await cli.query('BEGIN');
        for (const u of atualizacoes) {
            await cli.query(
                `UPDATE daily_stats SET runtime_seconds = $1
                  WHERE machine_id = $2 AND data_ref = $3::DATE`,
                [u.depois, u.machine_id, u.dia]
            );
        }
        await cli.query('COMMIT');
        console.log(`\n${atualizacoes.length} linha(s) de daily_stats atualizada(s). kwh_total não foi tocado.`);
    } catch (e) {
        await cli.query('ROLLBACK').catch(() => {});
        console.error('\nFalhou, rollback aplicado:', e.message);
        process.exitCode = 1;
    } finally {
        cli.release();
        await pool.end();
    }
})().catch(e => { console.error('Erro:', e.message); process.exit(1); });
