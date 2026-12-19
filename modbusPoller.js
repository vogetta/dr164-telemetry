'use strict';

const registerMap = require('./registerMap');
const mqtt        = require('./mqttClient');

const MQTT_BASE  = () => (process.env.MQTT_BASE_TOPIC || 'dr164/telemetry');

function safeTopic(s) {
    return (s || 'slave')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .toLowerCase();
}

const POLL_INTERVAL_MS = () => parseInt(process.env.POLL_INTERVAL_MS || '2000');
const MODBUS_TIMEOUT   = () => parseInt(process.env.MODBUS_TIMEOUT_MS || '2000');
const INTER_SLAVE_MS   = () => parseInt(process.env.INTER_SLAVE_MS   || '1000');
const INTER_BLOCK_MS   = () => parseInt(process.env.INTER_BLOCK_MS   || '80');

// Máximo de leituras corrompidas consecutivas antes de resetar a conexão TCP
const MAX_CORRUPT_CONSECUTIVE = () => parseInt(process.env.MAX_CORRUPT_CONSECUTIVE || '3');

// CORREÇÃO PRINCIPAL DO TRAVAMENTO: máximo de erros/timeouts consecutivos
// (contando todos os slaves) antes de forçar reset da conexão TCP.
// Sem isto, quando o lado serial do DR164 ou o NAT da operadora trava
// silenciosamente, a conexão TCP continua "viva" e o servidor fica dando
// timeout para sempre — o gateway nunca reconecta e o sistema fica travado
// até reinício manual. Com o reset forçado, o DR164 reconecta sozinho.
const MAX_ERROR_CONSECUTIVE = () => parseInt(process.env.MAX_ERROR_CONSECUTIVE || '10');

// Intervalo para atualizar a lista de equipamentos do banco (antes era a cada
// ciclo = 1 consulta ao banco a cada ~2s por gateway, sobrecarga desnecessária)
const SLAVES_REFRESH_MS = () => parseInt(process.env.SLAVES_REFRESH_MS || '30000');

// Blocos marcados com slowPoll:true no registerMap são lidos somente 1 a cada
// SLOW_POLL_EVERY ciclos — evita leituras redundantes de histórico de falhas
// e correntes de fase que raramente mudam, reduzindo CPU e consumo de dados.
const SLOW_POLL_EVERY = () => parseInt(process.env.SLOW_POLL_EVERY || '15');

// Log hexadecimal de cada frame Modbus. Ficou ligado desde a investigacao do
// "silencio total" do gateway, mas com varios equipamentos gera milhares de
// linhas por minuto e estoura o buffer circular de 500 entradas - a tela de
// Logs passa a mostrar so alguns segundos de historico. Ligue com
// MODBUS_DEBUG_FRAMES=1 quando precisar diagnosticar de novo.
const DEBUG_FRAMES = () => process.env.MODBUS_DEBUG_FRAMES === '1';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── Modbus TCP (usa socket já aberto pelo DR164) ──────────────────────────────

let _tid = 0;

function buildFC3(slaveId, startAddr, count) {
    const tid = (_tid = (_tid + 1) & 0xFFFF);
    const buf  = Buffer.alloc(12);
    buf.writeUInt16BE(tid,      0);
    buf.writeUInt16BE(0,        2);
    buf.writeUInt16BE(6,        4);
    buf[6] = slaveId;
    buf[7] = 0x03;
    buf.writeUInt16BE(startAddr, 8);
    buf.writeUInt16BE(count,    10);
    return { buf, tid };
}

function parseFC3Response(frame) {
    if (frame.length < 9) throw new Error(`Frame incompleto (${frame.length} bytes)`);
    const fc = frame[7];
    if (fc >= 0x80) {
        const ex = new Error(`Exceção Modbus código ${frame[8]}`);
        ex.modbusCode = frame[8];
        throw ex;
    }
    const byteCount = frame[8];
    const values    = [];
    for (let i = 0; i < byteCount; i += 2) values.push(frame.readUInt16BE(9 + i));
    return values;
}

// Tamanho máximo de um frame Modbus TCP válido (MBAP header 7 + até 253 PDU)
const MAX_MODBUS_FRAME_LEN = 260;

// ── ModbusSession ─────────────────────────────────────────────────────────────

class ModbusSession {
    constructor({ socket, sn, timeoutMs }) {
        this._socket    = socket;
        this._sn        = sn;
        this._timeoutMs = timeoutMs;
        this._rxBuf     = Buffer.alloc(0);
        this._pending   = null;
        // BUG CORRIGIDO: se o socket já foi destruído antes da sessão ser criada
        // (ex: o mesmo gateway reconectou enquanto buscávamos os slaves no banco),
        // a sessão nascia como "viva" e tentava escrever num socket morto.
        this._alive     = !socket.destroyed;

        // Contadores de saúde
        this._stats = { requests: 0, timeouts: 0, tidMismatches: 0, frameFaults: 0 };

        socket.on('data', chunk => {
            // Com MODBUS_DEBUG_FRAMES=1: se nada aparecer aqui, o gateway
            // nao esta devolvendo NENHUM byte.
            if (DEBUG_FRAMES()) log('INFO', this._sn, `RX ${chunk.length}B: ${hex(chunk)}`);
            this._rxBuf = Buffer.concat([this._rxBuf, chunk]);
            this._tryResolve();
        });

        const onDead = (err) => {
            if (!this._alive) return;
            this._alive = false;
            this._failPending(err || new Error('Conexão encerrada pelo DR164'));
        };
        socket.on('close', () => onDead(null));
        socket.on('error', err => onDead(err));
    }

    get isAlive() { return this._alive; }
    get stats()   { return { ...this._stats }; }

    _tryResolve() {
        if (!this._pending || this._rxBuf.length < 6) return;

        const frameLen = this._rxBuf.readUInt16BE(4);
        const total    = 6 + frameLen;

        // Validação de sanidade do frameLen — valores impossíveis indicam buffer desalinhado
        if (frameLen < 2 || frameLen > MAX_MODBUS_FRAME_LEN) {
            this._stats.frameFaults++;
            const discarded = this._rxBuf.length;
            log('WARN', this._sn, `Frame inválido (frameLen=${frameLen}, buf=${discarded} bytes) — descartando buffer e rejeitando requisição`);
            this._rxBuf = Buffer.alloc(0);
            const { reject, timer } = this._pending;
            this._pending = null;
            clearTimeout(timer);
            reject(new Error(`Frame Modbus inválido (frameLen=${frameLen}) — possível desalinhamento`));
            return;
        }

        if (this._rxBuf.length < total) return;

        const frame = this._rxBuf.slice(0, total);
        this._rxBuf = this._rxBuf.slice(total);

        // Validar Protocol ID (bytes 2-3 devem ser 0x0000 para Modbus TCP)
        const protocolId = frame.readUInt16BE(2);
        if (protocolId !== 0) {
            this._stats.frameFaults++;
            log('WARN', this._sn, `Protocol ID inválido: ${protocolId} (esperado 0) — descartando frame`);
            // Tenta resolver o próximo frame no buffer (pode haver dados válidos depois)
            this._tryResolve();
            return;
        }

        // Validar Transaction ID — deve corresponder ao TID da requisição pendente
        const responseTid = frame.readUInt16BE(0);
        const expectedTid = this._pending.expectedTid;
        if (expectedTid !== undefined && responseTid !== expectedTid) {
            this._stats.tidMismatches++;
            // CORREÇÃO: antes, um TID errado limpava o buffer INTEIRO e rejeitava
            // a requisição atual. Isso criava um efeito cascata: 1 resposta
            // atrasada (após timeout) derrubava a requisição seguinte, cuja
            // resposta atrasada derrubava a próxima, e assim por diante — vários
            // ciclos de leitura perdidos por um único engasgo do RS485.
            // Agora descartamos apenas o frame atrasado e continuamos aguardando
            // o frame correto (o timeout da requisição protege a espera).
            log('WARN', this._sn, `TID mismatch: recebido=${responseTid} esperado=${expectedTid} — descartando frame atrasado`);
            this._tryResolve();
            return;
        }

        // Validar Unit ID (slave) — resposta deve vir do slave que perguntamos.
        // Protege contra respostas cruzadas em barramentos RS485 com eco/ruído.
        const responseUnit = frame[6];
        const expectedUnit = this._pending.expectedUnit;
        if (expectedUnit !== undefined && responseUnit !== expectedUnit) {
            this._stats.frameFaults++;
            log('WARN', this._sn, `Unit ID inesperado: recebido=${responseUnit} esperado=${expectedUnit} — descartando frame`);
            this._tryResolve();
            return;
        }

        const { resolve, reject, timer } = this._pending;
        this._pending = null;
        clearTimeout(timer);
        try { resolve(parseFC3Response(frame)); } catch (e) { reject(e); }
    }

    _failPending(err) {
        if (!this._pending) return;
        const { reject, timer } = this._pending;
        this._pending = null;
        clearTimeout(timer);
        reject(err || new Error('Sessão encerrada'));
    }

    _send(slaveId, addr, count) {
        return new Promise((resolve, reject) => {
            if (!this._alive) return reject(new Error('Sessão encerrada'));
            if (this._pending) return reject(new Error('Requisição anterior pendente'));

            // Limpar dados residuais no buffer RX antes de nova requisição
            // Se houver dados, é sinal de resposta atrasada ou lixo
            if (this._rxBuf.length > 0) {
                log('WARN', this._sn, `Buffer RX com ${this._rxBuf.length} bytes residuais antes de nova requisição (ID${slaveId} addr=${addr}) — descartando`);
                this._rxBuf = Buffer.alloc(0);
            }

            this._stats.requests++;

            const { buf, tid } = buildFC3(slaveId, addr, count);

            const timer = setTimeout(() => {
                this._stats.timeouts++;
                this._pending = null;
                // CORREÇÃO CRÍTICA: limpar buffer no timeout para evitar desalinhamento
                if (this._rxBuf.length > 0) {
                    log('WARN', this._sn, `Timeout — descartando ${this._rxBuf.length} bytes residuais do buffer RX`);
                }
                this._rxBuf = Buffer.alloc(0);
                reject(new Error(`Timeout ${this._timeoutMs}ms — SN="${this._sn}" ID${slaveId} addr ${addr}`));
            }, this._timeoutMs);

            this._pending = { resolve, reject, timer, expectedTid: tid, expectedUnit: slaveId };

            // Frame transmitido (Modbus TCP: 12 bytes, comeca com o TID, sem CRC)
            if (DEBUG_FRAMES()) log('INFO', this._sn, `TX TID=${tid} ID${slaveId} addr=${addr} count=${count}: ${hex(buf)}`);

            // BUG CORRIGIDO: se socket.write() lançasse erro (socket destruído
            // no meio do caminho), a requisição ficava pendente para sempre e
            // todas as próximas falhavam com "Requisição anterior pendente".
            try {
                this._socket.write(buf);
            } catch (e) {
                clearTimeout(timer);
                this._pending = null;
                reject(e);
            }
        });
    }

    async readBlock(slaveId, address, count, fallbackCounts = []) {
        const counts = [count, ...fallbackCounts];
        for (let i = 0; i < counts.length; i++) {
            const n = counts[i];
            try {
                const values = await this._send(slaveId, address, n);
                if (values.length < n) {
                    log('WARN', this._sn, `ID${slaveId} addr=${address}: dispositivo retornou ${values.length}/${n} registros`);
                }
                return { values, actualCount: values.length };
            } catch (err) {
                if (err.modbusCode === 2 && i < counts.length - 1) {
                    log('WARN', this._sn, `ID${slaveId} addr=${address} count=${n}: exc.2 → tentando count=${counts[i + 1]}`);
                    continue;
                }
                throw err;
            }
        }
        const err = new Error(`Todos os counts falharam — SN="${this._sn}" ID${slaveId} addr ${address}`);
        err.modbusCode = 2;
        throw err;
    }
}

// ── Leitura de um equipamento ─────────────────────────────────────────────────

async function readDevice(session, slaveId, map, skipSlowPoll = false) {
    const raw = {};
    let firstBlock = true;

    for (const block of map.blocks) {
        if (block.slowPoll && skipSlowPoll) continue;

        if (!firstBlock) await sleep(INTER_BLOCK_MS());
        firstBlock = false;

        const { address, count, fallbackCounts = [], optional = false, fields } = block;

        let values, actualCount;
        try {
            ({ values, actualCount } = await session.readBlock(slaveId, address, count, fallbackCounts));
        } catch (err) {
            if (optional) continue;
            throw err;
        }

        fields.slice(0, actualCount).forEach((field, i) => {
            if (field.name.startsWith('_')) return;
            let val = values[i];
            if (field.signed && val > 32767) val -= 65536;
            raw[field.name] = (field.scale && field.scale !== 1)
                ? +(val * field.scale).toFixed(1)
                : val;
        });
    }

    return map.decode ? map.decode(raw) : raw;
}

// ── Loop de polling por conexão ───────────────────────────────────────────────

async function startPolling({ socket, sn, deviceName, initialSlaves, getSlaves, estadoGlobal, processarTelemetria, remote }) {
    const session = new ModbusSession({
        socket,
        sn,
        timeoutMs: MODBUS_TIMEOUT(),
    });

    let slaves = initialSlaves;
    let names = slaves.map(s => s.name || `ID${s.slaveId}`).join(', ');
    log('INFO', sn, `Polling iniciado (${remote}) — ${slaves.length} slave(s): ${names}`);

    // Cache de dados por slave: preserva valores dos blocos slowPoll entre ciclos rápidos
    const lastSlaveData = {};

    // Contadores de corrupção por slave (loraId → count consecutivo)
    const corruptCount = {};
    let cycleCount = 0;
    const maxCorrupt = MAX_CORRUPT_CONSECUTIVE();

    // CORREÇÃO PRINCIPAL: contador de erros/timeouts consecutivos da sessão.
    // Quando o DR164 "trava" silenciosamente (serial ou NAT), a conexão TCP
    // permanece viva mas nenhuma leitura responde. Após N falhas seguidas,
    // destruímos o socket — o DR164 detecta a queda e reconecta sozinho,
    // recuperando o sistema sem intervenção manual.
    let consecErrors = 0;
    const maxErrors  = MAX_ERROR_CONSECUTIVE();

    // Atualiza lista de slaves no máximo a cada SLAVES_REFRESH_MS (não a cada ciclo)
    let lastSlaveRefresh = Date.now();

    while (session.isAlive) {
        const cycleStart = Date.now();
        cycleCount++;

        // Atualiza a lista de slaves dinamicamente (com intervalo mínimo —
        // antes era 1 consulta ao banco a cada ciclo de ~2s por gateway)
        if (getSlaves && (Date.now() - lastSlaveRefresh) >= SLAVES_REFRESH_MS()) {
            lastSlaveRefresh = Date.now();
            const newSlaves = await getSlaves();
            if (newSlaves && newSlaves.length > 0) {
                if (newSlaves.length !== slaves.length || JSON.stringify(newSlaves) !== JSON.stringify(slaves)) {
                    slaves = newSlaves;
                    names = slaves.map(s => s.name || `ID${s.slaveId}`).join(', ');
                    log('INFO', sn, `Lista de equipamentos atualizada dinamicamente — ${slaves.length} slave(s): ${names}`);
                }
            }
        }

        for (const slave of slaves) {
            if (!session.isAlive) break;

            const { slaveId, type, name, lora_id } = slave;
            const map = registerMap[type];

            if (!map) {
                log('WARN', sn, `Tipo desconhecido: "${type}" (${name}) — ignorando`);
                continue;
            }

            const loraId = lora_id || `${sn}:${slaveId}`;

            try {
                // Ciclo 1 sempre lê tudo (inicializa o cache; sem isso fault_h1 chegaria como
                // undefined e geraria falso alerta Telegram no 1º ciclo lento subsequente)
                const skipSlow = ((cycleCount - 1) % SLOW_POLL_EVERY() !== 0);
                const fresh    = await readDevice(session, slaveId, map, skipSlow);

                // Merge: campos slowPoll mantêm último valor conhecido até o próximo ciclo lento
                const prev = lastSlaveData[loraId] || {};
                const data = { ...prev };
                for (const [k, v] of Object.entries(fresh)) { if (v !== undefined) data[k] = v; }
                lastSlaveData[loraId] = data;

                const payload = { online: true, slaveId, type, ...data };

                // ── Detecção de corrupção e reset de conexão ──────────────────
                if (data._corrupted) {
                    corruptCount[loraId] = (corruptCount[loraId] || 0) + 1;
                    const cnt = corruptCount[loraId];
                    log('WARN', sn, `${name} (ID${slaveId} ${type}) DADOS CORROMPIDOS (${cnt}/${maxCorrupt}) → ${preview(data)}`);

                    if (cnt >= maxCorrupt) {
                        log('ERROR', sn, `${name} (ID${slaveId} ${type}) — ${maxCorrupt} leituras corrompidas consecutivas → REINICIANDO CONEXÃO TCP`);
                        socket.destroy();
                        // O loop vai sair porque session.isAlive será false
                        break;
                    }

                    // Não processa dados corrompidos — mantém última telemetria boa
                    continue;
                }

                // Leitura OK — reseta contadores de corrupção e de erro
                corruptCount[loraId] = 0;
                consecErrors = 0;

                await processarTelemetria(loraId, type, payload);
                mqtt.publish(
                    `${MQTT_BASE()}/${sn}/${safeTopic(name || loraId)}/status`,
                    { online: true, slaveId, type, ...data, ts: new Date().toISOString() }
                );
                log('INFO', sn, `${name} (ID${slaveId} ${type}) → ${preview(data)}`);
            } catch (err) {
                log('ERROR', sn, `${name} (ID${slaveId} ${type}) ERRO: ${err.message}`);
                const payload = { online: false, slaveId, type, error: err.message };
                if (estadoGlobal[loraId]) {
                    estadoGlobal[loraId].telemetria_atual = {
                        ...estadoGlobal[loraId].telemetria_atual,
                        ...payload,
                    };
                }

                // CORREÇÃO PRINCIPAL: se TODAS as leituras estão falhando em
                // sequência, a conexão está travada — força reset do TCP para
                // que o DR164 reconecte automaticamente.
                consecErrors++;
                if (consecErrors >= maxErrors && session.isAlive) {
                    log('ERROR', sn, `${consecErrors} erros consecutivos de leitura → REINICIANDO CONEXÃO TCP para forçar reconexão do gateway`);
                    socket.destroy();
                    break;
                }
            }

            if (session.isAlive) await sleep(INTER_SLAVE_MS());
        }

        // Log de saúde periódico (a cada 100 ciclos ≈ cada ~5 minutos com 3 slaves)
        if (cycleCount % 100 === 0 && session.isAlive) {
            const s = session.stats;
            log('INFO', sn, `[HEALTH] ciclo=${cycleCount} | requests=${s.requests} | timeouts=${s.timeouts} | tidMismatch=${s.tidMismatches} | frameFaults=${s.frameFaults}`);
        }

        const wait = Math.max(0, POLL_INTERVAL_MS() - (Date.now() - cycleStart));
        if (wait > 0 && session.isAlive) await sleep(wait);
    }

    for (const { name: n, lora_id: lid } of slaves) {
        mqtt.publish(`${MQTT_BASE()}/${sn}/${safeTopic(n || lid)}/status`,
            { online: false, ts: new Date().toISOString() });
    }
    log('INFO', sn, `Polling encerrado — DR164 desconectou (${remote})`);
}

// [DIAGNÓSTICO] converte buffer em hexadecimal legível (limita a 64 bytes)
function hex(buf) {
    const n = Math.min(buf.length, 64);
    let s = '';
    for (let i = 0; i < n; i++) s += buf[i].toString(16).padStart(2, '0') + ' ';
    return s.trim() + (buf.length > 64 ? ` … (+${buf.length - 64}B)` : '');
}

function preview(data) {
    return Object.entries(data)
        .filter(([k]) => !k.startsWith('_') && k !== 'status_word')
        .map(([k, v]) => `${k}:${v}`)
        .join(' | ');
}

function log(level, sn, msg) {
    const ts = new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
    const fn = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log;
    fn(`${ts} ${level.padEnd(5)} [${sn}] ${msg}`);
}

module.exports = { startPolling };