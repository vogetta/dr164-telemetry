'use strict';

const net = require('net');

const REG_TIMEOUT_MS  = 2000;
const PENDING_HOLD_MS = 10 * 60 * 1000;
const SLAVE_CHECK_MS  = 10_000;  // intervalo de verificação de equipamentos

// ── Sessões ativas por SN ─────────────────────────────────────────────────────
const _sessions = new Map(); // sn → { socket, abort }

function sessionRegister(sn, socket, abort) {
    const prev = _sessions.get(sn);
    if (prev) {
        log('WARN', `SN="${sn}": nova conexão recebida — encerrando sessão anterior`);
        try { prev.abort(); } catch (_) {}
    }
    const entry = { socket, abort };
    _sessions.set(sn, entry);
    socket.once('close', () => {
        if (_sessions.get(sn) === entry) _sessions.delete(sn);
    });
}

// Encerra todas as sessões ativas (para graceful shutdown)
function shutdownAll() {
    log('INFO', `Encerrando ${_sessions.size} sessão(ões) TCP ativa(s)`);
    for (const { abort } of _sessions.values()) {
        try { abort(); } catch (_) {}
    }
    _sessions.clear();
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function cleanIp(raw) {
    if (!raw) return '';
    return raw.replace(/^::ffff:/i, '');
}

function makeGetSlaves(sn, pool) {
    return async () => {
        try {
            const maq = await pool.query(
                `SELECT lora_id, slave_id, name, device_type FROM machines
                 WHERE gateway_id = $1 AND active = TRUE ORDER BY slave_id ASC`,
                [sn]
            );
            return maq.rows.map(m => ({
                slaveId: m.slave_id || 1,
                type:    m.device_type || 'PUSR',
                name:    m.name,
                lora_id: m.lora_id,
            }));
        } catch (err) {
            log('ERROR', `SN="${sn}": erro ao buscar slaves: ${err.message}`);
            return [];
        }
    };
}

// ── Extrai SN/MAC do registration packet ─────────────────────────────────────

function parseRegistrationText(text) {
    const macFull = text.match(/([0-9A-Fa-f]{2}[:\-]){5}[0-9A-Fa-f]{2}/);
    if (macFull) {
        const sn = macFull[0].replace(/[:\-]/g, '').toUpperCase();
        return { sn, mac: sn };
    }

    const macPlain = text.match(/(?<![0-9A-Fa-f])[0-9A-Fa-f]{12}(?![0-9A-Fa-f])/);
    if (macPlain) {
        const sn = macPlain[0].toUpperCase();
        return { sn, mac: sn };
    }

    const snMatch = text.match(/[A-Za-z0-9][A-Za-z0-9\-_]{3,63}/);
    if (snMatch) return { sn: snMatch[0], mac: '' };

    const raw = text.replace(/[^\w\-]/g, '').slice(0, 64);
    return raw ? { sn: raw, mac: '' } : null;
}

async function readRegistrationPacket(socket) {
    return new Promise(resolve => {
        const timer = setTimeout(() => {
            socket.removeListener('data', onData);
            resolve(null);
        }, REG_TIMEOUT_MS);

        function onData(chunk) {
            clearTimeout(timer);
            socket.pause();
            const isPrintable = chunk.every(b =>
                (b >= 0x20 && b <= 0x7E) || b === 0x0D || b === 0x0A
            );
            if (!isPrintable) {
                socket.unshift(chunk);
                return resolve(null);
            }
            const text = chunk.toString('ascii', 0, Math.min(chunk.length, 256)).trim();
            resolve(text ? parseRegistrationText(text) : null);
        }

        socket.once('data', onData);
        socket.resume();
    });
}

// ── Mantém conexão ativa enquanto espera equipamentos serem cadastrados ────────
// Funciona como monitorActivation mas para gateway já aprovado sem slaves.

function monitorSlaves(socket, sn, getSlaves, pool, estadoGlobal, processarTelemetria,
    startPolling, deviceLabel, remote, isAborted) {

    const check = async () => {
        if (isAborted() || socket.destroyed) return;

        let slaves = [];
        try { slaves = await getSlaves(); } catch (_) {}

        if (!slaves.length) {
            if (!isAborted() && !socket.destroyed) setTimeout(check, SLAVE_CHECK_MS);
            return;
        }

        if (isAborted() || socket.destroyed) return;

        log('INFO', `${remote}: SN="${sn}" — ${slaves.length} equipamento(s) detectado(s), iniciando polling`);

        // TCP keepalive e noDelay para conexões ativas
        socket.setKeepAlive(true, 30000);
        socket.setNoDelay(true);
        // BUG CORRIGIDO: o timeout de inatividade de 10 min (setado enquanto
        // aguardava equipamentos) não era desligado ao iniciar o polling —
        // monitorActivation faz socket.setTimeout(0), mas aqui faltava.
        socket.setTimeout(0);

        const keepalive = setInterval(() => {
            if (socket.destroyed) return clearInterval(keepalive);
            pool.query(
                `UPDATE gateways_registry SET last_seen=NOW(), status='online' WHERE serial_number=$1`, [sn]
            ).catch(() => {});
        }, 60_000);
        socket.once('close', () => clearInterval(keepalive));

        socket.resume();
        await startPolling({
            socket, sn, deviceName: deviceLabel,
            initialSlaves: slaves, getSlaves,
            estadoGlobal, processarTelemetria, remote,
        });

        await pool.query(
            `UPDATE gateways_registry SET status='offline' WHERE serial_number=$1`, [sn]
        ).catch(() => {});
        log('INFO', `${remote}: SN="${sn}" desconectou — marcado offline`);
    };

    setTimeout(check, SLAVE_CHECK_MS);
}

// ── Cria o servidor TCP ───────────────────────────────────────────────────────

function createTcpServer({ port, pool, estadoGlobal, processarTelemetria, carregarMemoria }) {
    const { startPolling } = require('./modbusPoller');

    const server = net.createServer(socket => {
        socket.pause();
        handleConnection(socket, { pool, estadoGlobal, processarTelemetria, carregarMemoria, startPolling })
            .catch(err => {
                log('ERROR', `Erro ao tratar conexão: ${err.message}`);
                socket.destroy();
            });
    });

    server.listen(port, '0.0.0.0', () => {
        log('INFO', `Servidor TCP na porta ${port} aguardando gateways`);
    });

    server.on('error', err => log('ERROR', `Servidor TCP: ${err.message}`));
    return server;
}

async function handleConnection(socket, { pool, estadoGlobal, processarTelemetria, carregarMemoria, startPolling }) {
    // BUG CORRIGIDO: sem um handler de 'error' registrado desde o início,
    // um erro de rede na janela entre a conexão e o início do polling
    // (ex: gateway derruba a conexão durante a consulta ao banco) gerava
    // uma exceção não tratada no processo inteiro. Handlers adicionais
    // registrados depois continuam funcionando normalmente.
    socket.on('error', () => {});

    const clientIp = cleanIp(socket.remoteAddress);
    const remote   = `${clientIp}:${socket.remotePort}`;

    const reg = await readRegistrationPacket(socket);

    if (!reg) {
        log('WARN', `${remote}: registration packet ausente ou binário. Aguardando Modbus direto.`);
        socket.destroy();
        return;
    }

    const { sn, mac } = reg;
    log('INFO', `${remote}: SN="${sn}" conectou`);

    let device;
    try {
        const r = await pool.query(
            `INSERT INTO gateways_registry (serial_number, mac_address, last_ip, last_seen, connected_at, status)
             VALUES ($1,$2,$3,NOW(),NOW(),'online')
             ON CONFLICT (serial_number) DO UPDATE SET
                 mac_address  = CASE WHEN $2 <> '' THEN $2 ELSE gateways_registry.mac_address END,
                 last_ip      = $3,
                 last_seen    = NOW(),
                 connected_at = NOW(),
                 status       = 'online'
             RETURNING id, serial_number, active, slave_config, label`,
            [sn, mac || '', clientIp]
        );
        device = r.rows[0];
    } catch (err) {
        log('ERROR', `${remote}: SN="${sn}" — erro no banco: ${err.message}`);
        socket.destroy();
        return;
    }

    // ── Pendente de aprovação ─────────────────────────────────────────────────
    if (!device.active) {
        log('INFO', `${remote}: SN="${sn}" aguardando aprovação no painel admin`);
        let aborted = false;
        const abort = () => { aborted = true; socket.destroy(); };
        sessionRegister(sn, socket, abort);

        socket.setKeepAlive(true, 15000);
        socket.setTimeout(PENDING_HOLD_MS);
        socket.once('timeout', () => socket.destroy());
        socket.on('error', () => {});

        monitorActivation(socket, sn, pool, estadoGlobal, processarTelemetria,
            startPolling, remote, () => aborted);
        return;
    }

    // ── Gateway ativo ─────────────────────────────────────────────────────────
    const getSlaves = makeGetSlaves(sn, pool);

    let aborted = false;
    const abort = () => { aborted = true; socket.destroy(); };
    sessionRegister(sn, socket, abort);

    const slaves = await getSlaves();

    // BUG CORRIGIDO: se o mesmo gateway reconectou enquanto buscávamos os
    // slaves no banco, este socket já foi abortado — não iniciar polling nele.
    if (aborted || socket.destroyed) {
        log('WARN', `${remote}: SN="${sn}" — conexão substituída durante inicialização, encerrando`);
        return;
    }

    if (!slaves.length) {
        // Aprovado mas sem equipamentos: mantém conexão e aguarda cadastro
        log('WARN', `${remote}: SN="${sn}" sem equipamentos cadastrados — aguardando`);
        socket.setKeepAlive(true, 15000);
        socket.setTimeout(PENDING_HOLD_MS);
        socket.once('timeout', () => socket.destroy());
        socket.on('error', () => {});
        monitorSlaves(socket, sn, getSlaves, pool, estadoGlobal, processarTelemetria,
            startPolling, device.label || sn, remote, () => aborted);
        return;
    }

    // Mantém last_seen e status='online' frescos a cada 60s
    const keepalive = setInterval(() => {
        if (socket.destroyed) return clearInterval(keepalive);
        pool.query(
            `UPDATE gateways_registry SET last_seen=NOW(), status='online' WHERE serial_number=$1`, [sn]
        ).catch(() => {});
    }, 60_000);
    socket.once('close', () => clearInterval(keepalive));

    // TCP keepalive e noDelay para conexões ativas — evita morte silenciosa
    // e coalescimento de frames Modbus pelo algoritmo de Nagle
    socket.setKeepAlive(true, 30000);
    socket.setNoDelay(true);

    socket.resume();
    log('INFO', `${remote}: SN="${sn}" (${device.label || sn}) — iniciando polling de ${slaves.length} slave(s): ${slaves.map(s => s.name).join(', ')}`);

    await startPolling({
        socket,
        sn,
        deviceName: device.label || sn,
        initialSlaves: slaves,
        getSlaves,
        estadoGlobal,
        processarTelemetria,
        remote,
    });

    await pool.query(
        `UPDATE gateways_registry SET status='offline' WHERE serial_number=$1`, [sn]
    ).catch(() => {});
    log('INFO', `${remote}: SN="${sn}" desconectou — marcado offline`);
}

// ── Monitora ativação de gateway pendente ─────────────────────────────────────

function monitorActivation(socket, sn, pool, estadoGlobal, processarTelemetria,
    startPolling, remote, isAborted) {

    const getSlaves = makeGetSlaves(sn, pool);

    const check = async () => {
        if (isAborted()) return;
        try {
            const r = await pool.query(
                `SELECT active, slave_config, label FROM gateways_registry WHERE serial_number=$1`, [sn]
            );
            const d = r.rows[0];

            if (!d || !d.active) {
                if (!isAborted()) setTimeout(check, 30_000);
                return;
            }

            if (isAborted()) return;

            const slaves = await getSlaves();

            if (!slaves.length) {
                log('WARN', `SN="${sn}" aprovado mas sem equipamentos — aguardando cadastro`);
                if (!isAborted()) setTimeout(check, 30_000);
                return;
            }

            if (isAborted() || socket.destroyed) return;

            socket.resume();
            socket.setTimeout(0);
            log('INFO', `${remote}: SN="${sn}" aprovado — iniciando polling`);

            const keepalive = setInterval(() => {
                if (socket.destroyed) return clearInterval(keepalive);
                pool.query(
                    `UPDATE gateways_registry SET last_seen=NOW(), status='online' WHERE serial_number=$1`, [sn]
                ).catch(() => {});
            }, 60_000);
            socket.once('close', () => clearInterval(keepalive));

            await startPolling({
                socket, sn,
                deviceName: d.label || sn,
                initialSlaves: slaves,
                getSlaves,
                estadoGlobal,
                processarTelemetria,
                remote,
            });
            await pool.query(
                `UPDATE gateways_registry SET status='offline' WHERE serial_number=$1`, [sn]
            ).catch(() => {});

        } catch (e) {
            if (!isAborted()) setTimeout(check, 30_000);
        }
    };

    setTimeout(check, 30_000);
}

function log(level, msg) {
    const ts = new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
    const fn = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log;
    fn(`${ts} ${level.padEnd(5)} [TCPServer] ${msg}`);
}

module.exports = { createTcpServer, shutdownAll };