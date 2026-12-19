'use strict';

/**
 * Mapa de registradores por tipo de equipamento WEG.
 * Cada bloco = uma chamada FC3 (readHoldingRegisters).
 * IMPORTANTE: blocos com count > 2 causam truncamento em alguns firmwares WEG.
 * Manter count <= 2 por bloco para compatibilidade máxima.
 */

// ── Limites de sanidade para validação de dados ───────────────────────────────
// Valores fora destes limites são fisicamente impossíveis e indicam dados corrompidos
// (ex: sentinelas de firmware 0xFFxx, buffer Modbus desalinhado, drive desligado)
const LIMITS = {
    MAX_FREQ_HZ:    500,   // CFW500 opera até ~400 Hz em alta frequência
    MAX_CURRENT_A:  2000,  // máximo razoável para estes drives
    MAX_DC_LINK_V:  1000,  // 380V rede → ~540V DC; 500V rede → ~700V DC
    MIN_TEMP_C:     -20,   // impossível para dissipador em operação
    MAX_TEMP_C:     150,   // acima de 150°C = dado corrompido
    MAX_FAULT_CODE: 999,   // códigos WEG documentados vão até ~789
};

// Verifica se valor está dentro dos limites; retorna undefined se fora
function clamp(val, min, max) {
    if (val === undefined || val === null) return undefined;
    if (typeof val !== 'number' || isNaN(val)) return undefined;
    return (val >= min && val <= max) ? val : undefined;
}

// ── SSW07 ─────────────────────────────────────────────────────────────────────
const SSW07 = {
    blocks: [
        {
            address: 3, count: 1,
            fields: [
                { name: 'current_a', scale: 0.1, unit: 'A' },   // P003 Corrente do Motor
            ],
        },
        {
            address: 6, count: 1,
            fields: [
                { name: 'p006_status', scale: 1 },               // P006 Estado
            ],
        },
        {
            address: 11, count: 1, optional: true,
            fields: [
                { name: 'apparent_kva', scale: 0.1, unit: 'kVA' }, // P011 Potência Aparente Saída
            ],
        },
        // P014-P017: histórico de erros — slowPoll (latched, só muda após novo erro)
        {
            address: 14, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'error_1', scale: 1 }],             // P014 Último erro
        },
        {
            address: 15, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'error_2', scale: 1 }],             // P015 2º erro
        },
        {
            address: 16, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'error_3', scale: 1 }],             // P016 3º erro
        },
        {
            address: 17, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'error_4', scale: 1 }],             // P017 4º erro
        },
        {
            address: 20, count: 1, optional: true,
            fields: [
                { name: 'current_error', scale: 1 },             // P020 Erro atual — fast (alerta Telegram)
            ],
        },
        // P030-P032: correntes de fase — slowPoll (informativo, baixa prioridade)
        {
            address: 30, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'current_r', scale: 0.1, unit: 'A' }], // P030 Corrente R
        },
        {
            address: 31, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'current_s', scale: 0.1, unit: 'A' }], // P031 Corrente S
        },
        {
            address: 32, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'current_t', scale: 0.1, unit: 'A' }], // P032 Corrente T
        },
        {
            address: 81, count: 1, optional: true,
            fields: [
                { name: 'temperature_c', scale: 0.1, unit: '°C' }, // P081 Temperatura (0.1°C/bit)
            ],
        },
    ],

    decode(raw) {
        const out = { ...raw };

        // ── Validação de limites SSW07 ────────────────────────────────────────
        out.current_a = clamp(out.current_a, 0, LIMITS.MAX_CURRENT_A);
        out.current_r = clamp(out.current_r, 0, LIMITS.MAX_CURRENT_A);
        out.current_s = clamp(out.current_s, 0, LIMITS.MAX_CURRENT_A);
        out.current_t = clamp(out.current_t, 0, LIMITS.MAX_CURRENT_A);
        out.temperature_c = clamp(out.temperature_c, LIMITS.MIN_TEMP_C, LIMITS.MAX_TEMP_C);

        // Filtrar códigos de erro sentinela (0xFFxx)
        if (out.error_1 > LIMITS.MAX_FAULT_CODE) out.error_1 = 0;
        if (out.error_2 > LIMITS.MAX_FAULT_CODE) out.error_2 = 0;
        if (out.error_3 > LIMITS.MAX_FAULT_CODE) out.error_3 = 0;
        if (out.error_4 > LIMITS.MAX_FAULT_CODE) out.error_4 = 0;
        if (out.current_error > LIMITS.MAX_FAULT_CODE) out.current_error = 0;

        // P006 — tabela completa de estados WEG SSW07
        const P006 = {
            0:  { status: 0, label: 'Ready'       },
            2:  { status: 4, label: 'Erro'         },
            3:  { status: 2, label: 'Aceleração'   },
            5:  { status: 1, label: 'By-pass'      },
            7:  { status: 3, label: 'Desaceleração'},
            8:  { status: 3, label: 'Frenagem'     },
            9:  { status: 1, label: 'FWD/REV'      },
            10: { status: 1, label: 'Jog'          },
            11: { status: 0, label: 'Delay'        },
            12: { status: 0, label: 'G. Disable'   },
        };

        if (raw.p006_status !== undefined) {
            const s = P006[raw.p006_status];
            out.status      = s ? s.status : 0;
            out.p006_label  = s ? s.label  : `Estado ${raw.p006_status}`;
        } else {
            out.status     = 0;
            out.p006_label = 'Sem leitura';
        }

        // Segurança: corrente > 0 mas status parado → forçar "em operação"
        if (out.status === 0 && out.current_a > 0) out.status = 1;

        // Erro atual (P020) prevalece sobre qualquer outra leitura
        if (out.current_error > 0) {
            out.status = 4;
            out.p006_label = `Erro E${String(out.current_error).padStart(3, '0')}`;
        }

        // ── Detecção de corrupção total SSW07 ─────────────────────────────────
        // Se corrente e temperatura são ambas inválidas, leitura inteira é suspeita
        let invalidCount = 0;
        if (out.current_a === undefined) invalidCount++;
        if (out.temperature_c === undefined) invalidCount++;
        // p006_status fora da tabela conhecida (0-12)
        if (raw.p006_status !== undefined && raw.p006_status > 20) invalidCount++;
        if (invalidCount >= 2) out._corrupted = true;

        return out;
    },
};

// ── CFW500 / CFW300 / PUSR ────────────────────────────────────────────────────
// NOTA: Blocos divididos em máx 2 registros — alguns firmwares WEG truncam
// respostas com mais de 2 registros por requisição FC03.
const CFW500 = {
    blocks: [
        // P001: setpoint (individual — alguns firmwares truncam blocos >1 para estes endereços)
        {
            address: 1, count: 1,
            fields: [
                { name: 'setpoint_hz', scale: 0.1, unit: 'Hz' },  // P001
            ],
        },
        // P002: frequência real
        {
            address: 2, count: 1,
            fields: [
                { name: 'freq_hz', scale: 0.1, unit: 'Hz' },      // P002
            ],
        },
        // P003: corrente do motor (individual — alguns dispositivos truncam após P002)
        {
            address: 3, count: 1, optional: true,
            fields: [
                { name: 'current_a', scale: 0.1, unit: 'A' },     // P003
            ],
        },
        // P004: tensão link DC
        {
            address: 4, count: 1, optional: true,
            fields: [
                { name: 'dc_link_v', scale: 1, unit: 'V' },       // P004
            ],
        },
        // P006: status word (P005 reservado, não lido)
        {
            address: 6, count: 1, optional: true,
            fields: [
                { name: 'status_word', scale: 1 },                 // P006
            ],
        },
        // P009: torque (individual, opcional — alguns drives não expõem este registrador)
        {
            address: 9, count: 1, optional: true,
            fields: [
                { name: 'torque_pct', scale: 0.1, signed: true, unit: '%' },  // P009
            ],
        },
        // P010: potência
        {
            address: 10, count: 1, optional: true,
            fields: [
                { name: 'power_kw', scale: 0.1, unit: 'kW' },                 // P010
            ],
        },
        // P030: temperatura do dissipador (signed — 0xFFxx = sentinela inválido)
        {
            address: 30, count: 1, optional: true,
            fields: [
                { name: 'heatsink_temp_c', scale: 1, signed: true, unit: '°C' },  // P030
            ],
        },
        // P048: alarme ativo
        {
            address: 48, count: 1, optional: true,
            fields: [{ name: 'alarm_code', scale: 1 }],           // P048
        },
        // P049: falha ativa
        {
            address: 49, count: 1, optional: true,
            fields: [{ name: 'fault_code', scale: 1 }],           // P049
        },
        // P050: Última Falha — código lido a cada ciclo (dispara alerta Telegram)
        {
            address: 50, count: 1, optional: true,
            fields: [{ name: 'fault_h1', scale: 1 }],             // P050 Última Falha
        },
        // P051-P054: snapshot da Última Falha — dados estáticos, lidos a cada SLOW_POLL_EVERY ciclos
        {
            address: 51, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'last_fault_current_a', scale: 0.1, unit: 'A' }],   // P051 Corrente Últ. Falha
        },
        {
            address: 52, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'last_fault_dc_v', scale: 1, unit: 'V' }],          // P052 Link DC Últ. Falha
        },
        {
            address: 53, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'last_fault_freq_hz', scale: 0.1, unit: 'Hz' }],    // P053 Frequência Últ. Falha
        },
        {
            address: 54, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'last_fault_temp_c', scale: 1, signed: true, unit: '°C' }], // P054 Temp. Últ. Falha
        },
        // P060-P064: Segunda Falha — histórico, slowPoll
        {
            address: 60, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault_h2', scale: 1 }],             // P060 Segunda Falha
        },
        {
            address: 61, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault2_current_a', scale: 0.1, unit: 'A' }],       // P061 Corrente 2ª Falha
        },
        {
            address: 62, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault2_dc_v', scale: 1, unit: 'V' }],              // P062 Link DC 2ª Falha
        },
        {
            address: 63, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault2_freq_hz', scale: 0.1, unit: 'Hz' }],        // P063 Frequência 2ª Falha
        },
        {
            address: 64, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault2_temp_c', scale: 1, signed: true, unit: '°C' }],     // P064 Temp. 2ª Falha
        },
        // P070-P074: Terceira Falha — histórico, slowPoll
        {
            address: 70, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault_h3', scale: 1 }],             // P070 Terceira Falha
        },
        {
            address: 71, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault3_current_a', scale: 0.1, unit: 'A' }],       // P071 Corrente 3ª Falha
        },
        {
            address: 72, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault3_dc_v', scale: 1, unit: 'V' }],              // P072 Link DC 3ª Falha
        },
        {
            address: 73, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault3_freq_hz', scale: 0.1, unit: 'Hz' }],        // P073 Frequência 3ª Falha
        },
        {
            address: 74, count: 1, optional: true, slowPoll: true,
            fields: [{ name: 'fault3_temp_c', scale: 1, signed: true, unit: '°C' }],     // P074 Temp. 3ª Falha
        },
    ],

    decode(raw) {
        const out = { ...raw };

        // ── Validação de limites CFW500 ───────────────────────────────────────
        // Campos operacionais: valores fora dos limites → undefined
        out.setpoint_hz = clamp(out.setpoint_hz, 0, LIMITS.MAX_FREQ_HZ);
        out.freq_hz     = clamp(out.freq_hz,     0, LIMITS.MAX_FREQ_HZ);
        out.current_a   = clamp(out.current_a,   0, LIMITS.MAX_CURRENT_A);
        out.dc_link_v   = clamp(out.dc_link_v,   0, LIMITS.MAX_DC_LINK_V);
        out.power_kw    = clamp(out.power_kw,    0, LIMITS.MAX_CURRENT_A); // potência razoável

        // Temperatura do dissipador: filtrar valores impossíveis
        out.heatsink_temp_c = clamp(out.heatsink_temp_c, LIMITS.MIN_TEMP_C, LIMITS.MAX_TEMP_C);

        // Códigos de falha/alarme: filtrar sentinelas do firmware (0xFFxx)
        if (out.alarm_code > LIMITS.MAX_FAULT_CODE) out.alarm_code = 0;
        if (out.fault_code > LIMITS.MAX_FAULT_CODE) out.fault_code = 0;
        if (out.fault_h1   > LIMITS.MAX_FAULT_CODE) out.fault_h1 = 0;
        if (out.fault_h2   > LIMITS.MAX_FAULT_CODE) out.fault_h2 = 0;
        if (out.fault_h3   > LIMITS.MAX_FAULT_CODE) out.fault_h3 = 0;

        // Snapshots de falha: mesmos limites
        out.last_fault_current_a = clamp(out.last_fault_current_a, 0, LIMITS.MAX_CURRENT_A);
        out.last_fault_dc_v      = clamp(out.last_fault_dc_v,      0, LIMITS.MAX_DC_LINK_V);
        out.last_fault_freq_hz   = clamp(out.last_fault_freq_hz,   0, LIMITS.MAX_FREQ_HZ);
        out.last_fault_temp_c    = clamp(out.last_fault_temp_c,    LIMITS.MIN_TEMP_C, LIMITS.MAX_TEMP_C);

        out.fault2_current_a = clamp(out.fault2_current_a, 0, LIMITS.MAX_CURRENT_A);
        out.fault2_dc_v      = clamp(out.fault2_dc_v,      0, LIMITS.MAX_DC_LINK_V);
        out.fault2_freq_hz   = clamp(out.fault2_freq_hz,   0, LIMITS.MAX_FREQ_HZ);
        out.fault2_temp_c    = clamp(out.fault2_temp_c,    LIMITS.MIN_TEMP_C, LIMITS.MAX_TEMP_C);

        out.fault3_current_a = clamp(out.fault3_current_a, 0, LIMITS.MAX_CURRENT_A);
        out.fault3_dc_v      = clamp(out.fault3_dc_v,      0, LIMITS.MAX_DC_LINK_V);
        out.fault3_freq_hz   = clamp(out.fault3_freq_hz,   0, LIMITS.MAX_FREQ_HZ);
        out.fault3_temp_c    = clamp(out.fault3_temp_c,    LIMITS.MIN_TEMP_C, LIMITS.MAX_TEMP_C);

        // ── Detecção de corrupção total CFW500 ────────────────────────────────
        // Se 3+ campos operacionais são inválidos, a leitura inteira está comprometida
        let invalidCount = 0;
        if (out.setpoint_hz     === undefined) invalidCount++;
        if (out.freq_hz         === undefined) invalidCount++;
        if (out.dc_link_v       === undefined) invalidCount++;
        if (out.heatsink_temp_c === undefined) invalidCount++;
        if (out.current_a       === undefined) invalidCount++;
        if (invalidCount >= 3) out._corrupted = true;

        // Tensão CA estimada a partir do link DC (fator para rede 380V trifásica)
        if (out.dc_link_v != null) {
            out.ac_input_v = +(out.dc_link_v / 1.35).toFixed(1);
        }

        // Decodifica status_word (P006) para status numérico
        // Bits WEG CFW500: 0x0001=pronto 0x0002=rodando 0x0008=falha 0x0010=sobrecarga
        if (raw.status_word !== undefined) {
            const sw = raw.status_word;
            if      (sw & 0x0008) out.status = 4;   // falha
            else if (sw & 0x0002) out.status = 1;   // rodando
            else if (sw & 0x0001) out.status = 0;   // pronto/parado
            else                  out.status = 0;
        }

        // Heurística: frequência ou corrente > 0 mas status diz parado → está rodando
        if ((!out.status || out.status === 0) && (out.freq_hz > 0.5 || out.current_a > 0.1)) {
            out.status = 1;
        }

        return out;
    },
};

module.exports = {
    SSW07,
    CFW500,
    PUSR:   CFW500,   // alias — tipo usado no banco de dados
    CFW300: CFW500,   // alias — mesmos registradores
};
