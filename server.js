'use strict';

require('dotenv').config();

const express    = require('express');
const { Pool }   = require('pg');
const bcrypt     = require('bcryptjs');
const path       = require('path');
const net        = require('net');
const https      = require('https');
const crypto     = require('crypto');
const ExcelJS    = require('exceljs');
const fs         = require('fs');
const nodemailer = require('nodemailer');
const mqtt       = require('./mqttClient');
const RB         = require('./reportBuilder');
const { gerarXlsxRelatorio } = require('./reportXlsx');
const { gerarPdfRelatorio }  = require('./reportPdf');
const RE         = require('./reportEmail');

// ── EMAIL (SMTP via env vars) ────────────────────────────────────────────────
// Configure no .env: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, BASE_URL
const BASE_URL = (process.env.BASE_URL || 'http://localhost:3001').replace(/\/$/, '');

function createMailTransport() {
    if (!process.env.SMTP_HOST) return null;
    return nodemailer.createTransport({
        host:   process.env.SMTP_HOST,
        port:   parseInt(process.env.SMTP_PORT || '587'),
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
        },
        tls: { rejectUnauthorized: false },
    });
}

async function sendInviteEmail({ to, token, empresa, role }) {
    const transport = createMailTransport();
    if (!transport) {
        console.warn('[Email] SMTP não configurado. Defina SMTP_HOST no .env');
        return false;
    }
    const link = `${BASE_URL}/convite/${token}`;
    const from = process.env.SMTP_FROM || process.env.SMTP_USER;
    const roleLabel = { admin: 'Administrador', tecnico: 'Técnico', operador: 'Operador', visualizador: 'Visualizador' }[role] || role;

    const empresaTexto = empresa
        ? `Sua conta foi criada na empresa <strong style="color:#0d1117;">${empresa}</strong> com o perfil de <strong style="color:#0d1117;">${roleLabel}</strong>.`
        : `Sua conta foi criada com o perfil de <strong style="color:#0d1117;">${roleLabel}</strong>.`;

    const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Convite de Acesso — EletroVOG Telemetria</title>
</head>
<body style="margin:0;padding:0;background:#f0f2f5;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;background:#f0f2f5;">
    <tr><td align="center">
      <table width="580" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.12),0 4px 20px rgba(0,0,0,.06);">

        <!-- Cabeçalho escuro com logo -->
        <tr>
          <td style="background:#001529;padding:20px 32px;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td style="vertical-align:middle;width:1%;">
                  <img src="${BASE_URL}/logo.jpg" alt="EletroVOG" height="88" style="display:block;height:88px;border:0;" />
                </td>
                <td style="vertical-align:middle;padding-left:16px;border-left:1px solid rgba(255,255,255,.12);">
                  <p style="margin:0 0 2px;font-size:15px;font-weight:600;color:#ffffff;letter-spacing:-.2px;">EletroVOG</p>
                  <p style="margin:0;font-size:11px;color:rgba(255,255,255,.45);letter-spacing:.5px;text-transform:uppercase;">Sistema de Telemetria Industrial</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Barra de acento azul -->
        <tr><td style="background:#1677ff;height:3px;font-size:0;line-height:0;">&zwj;</td></tr>

        <!-- Corpo -->
        <tr>
          <td style="padding:36px 32px 28px;">
            <h2 style="margin:0 0 6px;font-size:20px;font-weight:600;color:#0d1117;letter-spacing:-.3px;">Convite de acesso recebido</h2>
            <p style="margin:0 0 24px;font-size:13px;color:#8c8c8c;">Enviado pela EletroVOG Engenharia e Automação Industrial</p>

            <hr style="border:none;border-top:1px solid #f0f0f0;margin:0 0 24px;" />

            <p style="margin:0 0 12px;font-size:14px;color:#374151;line-height:1.65;">${empresaTexto}</p>
            <p style="margin:0 0 28px;font-size:14px;color:#374151;line-height:1.65;">
              Clique no botão abaixo para definir sua senha e ativar seu acesso ao painel de monitoramento.
              O link é de uso único e expira em <strong style="color:#0d1117;">48 horas</strong>.
            </p>

            <!-- Botão CTA -->
            <table cellpadding="0" cellspacing="0" style="margin:0 0 28px;">
              <tr>
                <td style="background:#1677ff;border-radius:6px;box-shadow:0 2px 8px rgba(22,119,255,.35);">
                  <a href="${link}" style="display:inline-block;padding:12px 28px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;letter-spacing:.2px;">
                    Ativar meu acesso &rarr;
                  </a>
                </td>
              </tr>
            </table>

            <!-- Card de perfil -->
            <table cellpadding="0" cellspacing="0" width="100%" style="background:#f6f8ff;border:1px solid #d6e4ff;border-radius:6px;margin:0 0 24px;">
              <tr>
                <td style="padding:12px 16px;">
                  <p style="margin:0 0 3px;font-size:11px;font-weight:600;color:#8c8c8c;text-transform:uppercase;letter-spacing:.6px;">Perfil de acesso</p>
                  <p style="margin:0;font-size:14px;color:#1677ff;font-weight:600;">${roleLabel}</p>
                </td>
              </tr>
            </table>

            <p style="margin:0;font-size:12px;color:#bfbfbf;line-height:1.5;">
              Ou copie o endereço abaixo e cole no navegador:<br>
              <span style="color:#1677ff;word-break:break-all;font-size:11px;">${link}</span>
            </p>
          </td>
        </tr>

        <!-- Rodapé -->
        <tr>
          <td style="background:#fafafa;padding:14px 32px;border-top:1px solid #f0f0f0;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <p style="margin:0;font-size:11px;color:#bfbfbf;line-height:1.5;">
                    Se você não solicitou este acesso, ignore este e-mail com segurança.
                  </p>
                </td>
                <td align="right" style="padding-left:16px;white-space:nowrap;">
                  <p style="margin:0;font-size:11px;color:#d9d9d9;">VOG INDUSTRIA E COMERCIO DE EQUIPAMENTOS LTDA</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>

      </table>

      <p style="margin:16px 0 0;font-size:11px;color:#bfbfbf;">© ${new Date().getFullYear()} VOG INDUSTRIA E COMERCIO DE EQUIPAMENTOS LTDA &mdash; Sistema de Telemetria Industrial</p>
    </td></tr>
  </table>
</body>
</html>`;

    await transport.sendMail({
        from,
        to,
        subject: `Convite de acesso — EletroVOG Telemetria Industrial${empresa ? ` · ${empresa}` : ''}`,
        html,
    });
    return true;
}

// ── DICIONÁRIOS DE CÓDIGOS DE FALHA/ALARME ───────────────────────────────────

const SSW07_ERRORS = {
    3:'Falta de Fase ou Subcorrente', 4:'Sobretemperatura na potência',
    5:'Sobrecarga no motor', 6:'Erro externo (DI)', 10:'Erro na função copy',
    19:'Curto-circuito na SSW', 24:'Erro de programação',
    28:'Erro de timeout na recepção de telegramas', 31:'Falha na conexão da HMI',
    62:'Excesso de tempo de limitação de corrente durante a partida', 63:'Rotor bloqueado',
    66:'Sobrecorrente', 67:'Sequência de fase invertida',
    70:'Subtensão na alimentação da eletrônica', 71:'Contato do By-pass aberto',
    72:'Sobrecorrente antes do By-pass', 74:'Desbalanceamento de corrente',
    75:'Frequência da rede de alimentação fora da faixa permitida',
    76:'Subcorrente antes do fechamento do By-pass',
    77:'Contato de By-pass fechado ou SCRs em curto-circuito',
};
const CFW500_FAULTS = {
    1:'Sobrecorrente', 2:'Sobretensão no link CC', 3:'Subtensão no link CC',
    4:'Sobretemperatura do módulo de potência', 5:'Defeito externo',
    6:'Desequilíbrio / Falta de Fase na Rede',
    7:'Sobretemperatura no motor (PTC/NTC)', 8:'Sobrecarga do inversor',
    9:'Sobrecarga da fonte interna', 10:'Defeito de configuração', 11:'Defeito de CPU',
    14:'Sobretemperatura interna do inversor',
    21:'Subtensão no Link DC', 22:'Sobretensão no Link DC',
    23:'Sobrecorrente na pré-carga', 24:'Corrente de fuga para terra',
    28:'Erro na função copy', 29:'Parâmetro inválido',
    31:'Falha de Comunicação com Módulo Plug-in', 33:'Falha no Autoajuste',
    35:'Sobrecarga na frenagem regenerativa', 44:'Encoder sem sinal',
    48:'Sobrecarga nos IGBTs', 51:'Sobretemperatura nos IGBTs',
    52:'Motor subcarregado', 53:'Erro na referência do PID de processo',
    54:'Defeito PTC/NTC', 55:'Correia partida / Bomba seca',
    70:'Sobrecorrente / Curto-circuito', 71:'STO — canal A aberto',
    72:'Sobrecarga no Motor', 73:'Sobrecorrente / Curto-circuito HSRM',
    74:'Falta à Terra', 76:'Erro de Conexão no Motor',
    78:'Sobretemperatura no Motor (PTC)', 79:'Falha nos Sinais do Encoder',
    80:'Falha na CPU (Watchdog)', 81:'Atualização de Firmware',
    83:'Falha de Identificação do Hardware',
    84:'Falha de Identificação do Hardware de Potência',
    85:'Módulo Plug-in não Inicializa', 86:'Falha de Identificação do Módulo',
    87:'Falha no Offset de Corrente Iu', 88:'Falha no Offset de Corrente Iv',
    89:'Falha no Offset de Corrente Iw', 91:'Falha Externa',
    100:'Falha na EEPROM', 101:'Falha na DataFlash',
    150:'Sobrevelocidade no Motor', 153:'Sobretemperatura Interna',
    158:'Versão de Firmware Incompatível',
    160:'Módulo de Segurança em Estado de Falha',
    161:'Falha de Comunicação com Módulo de Segurança',
    162:'Hardware Incompatível (STO/600V)',
    169:'Erro de Velocidade muito Alto', 178:'Defeito de usuário 1',
    179:'Baixa Velocidade do Ventilador', 182:'Falha na Realimentação de Pulsos',
    228:'Timeout na Recepção de Telegramas (serial)',
    233:'Sem Alimentação na Interface CAN', 234:'Bus Off (CAN)',
    235:'Node Guarding/Heartbeat (CANopen)', 236:'Mestre em Idle (DeviceNet)',
    237:'Timeout na Conexão DeviceNet', 238:'Interface Profibus DP em Modo Clear',
    239:'Interface Profibus DP Offline', 240:'Falha de Acesso ao Módulo Profibus DP',
    247:'EtherNet/IP Offline', 248:'Erro de Acesso à Interface EtherNet',
    249:'Ethernet Offline',
    700:'Falha na Comunicação com HMI Remota',
    709:'Aplicativo SoftPLC Parado', 710:'Tamanho do Aplicativo SoftPLC Excedido',
    711:'Falha no Aplicativo SoftPLC', 712:'Download Ilegal SoftPLC',
    761:'Nível Baixo na Variável de Processo PID Interno',
    763:'Nível Alto na Variável de Processo PID Interno',
    767:'Bomba Seca Detectada', 769:'Correia Partida Detectada', 771:'Troca de Filtro',
    787:'Nível Baixo na Variável de Processo PID Externo',
    789:'Nível Alto na Variável de Processo PID Externo',
};
const CFW500_ALARMS = {
    1:'Advertência de sobrecorrente', 2:'Advertência de sobretensão',
    3:'Advertência de subtensão', 4:'Advertência de sobretemperatura do módulo',
    5:'Advertência de defeito externo', 7:'Advertência de sobretemperatura no motor',
    8:'Advertência de sobrecarga do inversor', 9:'Advertência de sobrecarga da fonte interna',
    10:'Autotuning com defeito', 14:'Advertência de sobretemperatura interna',
    20:'Pré-carga ativa', 21:'Advertência de falta de fase na entrada',
    31:'Advertência de sobrecarga do motor (I²t)', 32:'Regulador de fluxo ativo',
    33:'Advertência de sobrevelocidade', 35:'Advertência de sobrecarga na frenagem',
    44:'Advertência de encoder sem sinal',
    46:'Carga Alta no Motor', 47:'Carga Alta nos IGBTs',
    50:'Temperatura Elevada no Módulo de Potência',
    51:'Advertência de rotor travado', 52:'Advertência de motor subcarregado',
    53:'Advertência da referência do PID', 54:'Advertência PTC/NTC',
    55:'Advertência de correia partida', 70:'STO ativo',
    78:'Advertência de timeout de comunicação',
    90:'Alarme Externo', 98:'Interrupção do Autoajuste',
    101:'Advertência de placa de expansão',
    128:'Timeout na Recepção de Telegramas',
    133:'Sem Alimentação na Interface CAN', 134:'Bus Off (CAN)',
    135:'Node Guarding/Heartbeat (CANopen)', 136:'Mestre em Idle (DeviceNet)',
    137:'Timeout na Conexão DeviceNet', 138:'Interface Profibus DP em Modo Clear',
    139:'Interface Profibus DP Offline', 140:'Erro de Acesso ao Módulo Profibus DP',
    146:'Perda de referência analógica (AI1 < 4 mA)',
    147:'EtherNet/IP Offline', 148:'Erro de Acesso à Interface Ethernet',
    149:'Ethernet Offline', 152:'Alta Temperatura Interna',
    160:'Estado Seguro Ativo (STO)', 161:'Temporização SS1-t Ativa',
    162:'Módulo de Segurança em Modo de Programação',
    163:'Falha no Sinal AIx 4..20 mA',
    168:'Erro de Velocidade muito Alto', 181:'Valor de Relógio Inválido',
    211:'Inversor em Fire Mode',
    700:'Falta na Comunicação com HMI Remota',
    702:'Inversor Desabilitado (SoftPLC)', 704:'Dois Movimentos Habilitados (SoftPLC)',
    706:'Referência não Programada para SoftPLC', 708:'Aplicativo SoftPLC Parado',
    750:'Programar AIx para Variável PID Interno',
    752:'Programar DIx para Seleção Aut./Man. PID Interno',
    754:'Programar Referência LOCAL para SoftPLC',
    756:'Programar Referência REMOTO para SoftPLC',
    758:'Programar Unidade de Engenharia para Hz ou rpm',
    760:'Nível Baixo na Variável de Processo PID Interno',
    762:'Nível Alto na Variável de Processo PID Interno',
    764:'Inversor em Modo Dormir', 766:'Bomba Seca Detectada',
    768:'Correia Partida Detectada', 770:'Troca de Filtro',
    780:'Programar AIx para Variável PID Externo',
    782:'Programar DIx para Seleção Aut./Man. PID Externo',
    784:'Programar AOx para Saída PID Externo',
    786:'Nível Baixo na Variável de Processo PID Externo',
    788:'Nível Alto na Variável de Processo PID Externo',
};

function descCode(num, dict) { return dict[parseInt(num)] || ''; }

// Escapa caracteres especiais HTML para uso em mensagens Telegram com parse_mode:'HTML'
function escHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Momento em que o servidor iniciou — usado para histerese de startup
const SERVER_START_MS = Date.now();
const STARTUP_GRACE_MS = () => parseInt(process.env.STARTUP_GRACE_MS || '60000');

// Códigos de falha válidos: CFW500 vai até 789 (max documentado); SSW07 vai até 77
// Valores acima destes limites são sentinelas do firmware Modbus (ex: 0xFFD4 = 65492)
const CFW_MAX_FAULT_CODE = 1000;
const SSW_MAX_FAULT_CODE = 200;

// ── LOG BUFFER (circular, 500 entradas) ──────────────────────────────────────
const MAX_LOG = 500;
const logBuf  = [];
function logPush(level, msg) {
    logBuf.push({ ts: new Date().toISOString(), level, msg });
    if (logBuf.length > MAX_LOG) logBuf.shift();
}
const _log  = console.log.bind(console);
const _warn = console.warn.bind(console);
const _err  = console.error.bind(console);
console.log   = (...a) => { _log(...a);  logPush('INFO',  a.join(' ')); };
console.warn  = (...a) => { _warn(...a); logPush('WARN',  a.join(' ')); };
console.error = (...a) => { _err(...a);  logPush('ERROR', a.join(' ')); };

// ── CONFIG ───────────────────────────────────────────────────────────────────
const HTTP_PORT = parseInt(process.env.HTTP_PORT  || process.env.PORT || '3001');
const TCP_PORT  = parseInt(process.env.TCP_PORT   || '5020');
const DB_URL    = process.env.DATABASE_URL;

if (!DB_URL) { console.error('[Config] DATABASE_URL não definido.'); process.exit(1); }

// ── POSTGRESQL ───────────────────────────────────────────────────────────────
const pool = new Pool({
    connectionString: DB_URL,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    ssl: DB_URL.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
    // Fuso horário aplicado a TODAS as conexões do pool, direto no handshake
    // com o PostgreSQL (sem query extra — corrige o DeprecationWarning do pg
    // que aparecia com a abordagem anterior de query no evento 'connect')
    options: '-c timezone=America/Sao_Paulo',
});

pool.on('error', e => console.error('[DB] Erro em conexão ociosa do pool:', e.message));

// ── ESTADO EM MEMÓRIA ─────────────────────────────────────────────────────────
// Keyed por machines.lora_id
const estadoGlobal = {};

// ── INICIALIZAÇÃO DO BANCO ────────────────────────────────────────────────────
async function inicializarBanco() {
    // Timezone já é configurado por conexão no hook pool.on('connect')

    const tables = [
        `CREATE TABLE IF NOT EXISTS machines (
            id SERIAL PRIMARY KEY,
            lora_id VARCHAR(100) UNIQUE,
            name VARCHAR(100),
            sector VARCHAR(100) DEFAULT 'Geral',
            operator VARCHAR(100),
            device_type VARCHAR(20) DEFAULT 'PUSR',
            gateway_id VARCHAR(100),
            slave_id INTEGER DEFAULT 1,
            last_seen TIMESTAMPTZ,
            kwh_acumulado DOUBLE PRECISION DEFAULT 0,
            runtime_seconds BIGINT DEFAULT 0,
            custo_kwh DOUBLE PRECISION DEFAULT 0.75,
            active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )`,
        `CREATE TABLE IF NOT EXISTS telemetry (
            id SERIAL PRIMARY KEY,
            machine_id INTEGER REFERENCES machines(id) ON DELETE CASCADE,
            data JSONB,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )`,
        `CREATE TABLE IF NOT EXISTS daily_stats (
            id SERIAL PRIMARY KEY,
            machine_id INTEGER REFERENCES machines(id) ON DELETE CASCADE,
            data_ref DATE,
            runtime_seconds INTEGER DEFAULT 0,
            kwh_total DOUBLE PRECISION DEFAULT 0,
            UNIQUE(machine_id, data_ref)
        )`,
        `CREATE TABLE IF NOT EXISTS gateways_registry (
            id SERIAL PRIMARY KEY,
            serial_number VARCHAR(100) UNIQUE NOT NULL,
            mac_address VARCHAR(50) DEFAULT '',
            model VARCHAR(50) DEFAULT 'USR-DR164',
            label VARCHAR(100),
            last_ip VARCHAR(50) DEFAULT '',
            last_seen TIMESTAMPTZ,
            connected_at TIMESTAMPTZ,
            status VARCHAR(20) DEFAULT 'offline',
            active BOOLEAN DEFAULT FALSE,
            slave_config JSONB DEFAULT '[]',
            empresa VARCHAR(150) DEFAULT '',
            created_at TIMESTAMPTZ DEFAULT NOW()
        )`,
        `CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            username VARCHAR(50) UNIQUE NOT NULL,
            password VARCHAR(255) NOT NULL,
            role VARCHAR(20) DEFAULT 'operador',
            empresa VARCHAR(150) DEFAULT '',
            created_at TIMESTAMP DEFAULT NOW()
        )`,
        `CREATE TABLE IF NOT EXISTS telegram_chats (
            id SERIAL PRIMARY KEY,
            empresa VARCHAR(150) NOT NULL,
            chat_id VARCHAR(100) NOT NULL,
            active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT NOW()
        )`,
        `CREATE TABLE IF NOT EXISTS user_invitations (
            id SERIAL PRIMARY KEY,
            token VARCHAR(64) UNIQUE NOT NULL,
            email VARCHAR(150) NOT NULL,
            empresa VARCHAR(150) DEFAULT '',
            role VARCHAR(20) DEFAULT 'operador',
            invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            used_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT NOW()
        )`,
        `CREATE TABLE IF NOT EXISTS weekly_report_log (
            id SERIAL PRIMARY KEY,
            semana_tag VARCHAR(10) NOT NULL,
            empresa VARCHAR(150) NOT NULL,
            destinatarios TEXT DEFAULT '',
            enviados INTEGER DEFAULT 0,
            erro TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(semana_tag, empresa)
        )`,
    ];

    for (const q of tables) await pool.query(q);

    const alters = [
        // Alteração de fuso horário — converte TIMESTAMP sem fuso para TIMESTAMPTZ mantendo o horário local
        `ALTER TABLE machines ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'America/Sao_Paulo'`,
        `ALTER TABLE machines ALTER COLUMN last_seen TYPE TIMESTAMPTZ USING last_seen AT TIME ZONE 'America/Sao_Paulo'`,
        `ALTER TABLE telemetry ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'America/Sao_Paulo'`,
        `ALTER TABLE gateways_registry ALTER COLUMN last_seen TYPE TIMESTAMPTZ USING last_seen AT TIME ZONE 'America/Sao_Paulo'`,
        `ALTER TABLE gateways_registry ALTER COLUMN connected_at TYPE TIMESTAMPTZ USING connected_at AT TIME ZONE 'America/Sao_Paulo'`,
        `ALTER TABLE users ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'America/Sao_Paulo'`,
        `ALTER TABLE telegram_chats ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'America/Sao_Paulo'`,
        // Outros alters
        `ALTER TABLE machines ADD COLUMN IF NOT EXISTS slave_id INTEGER DEFAULT 1`,
        `ALTER TABLE machines ADD COLUMN IF NOT EXISTS active BOOLEAN DEFAULT TRUE`,
        `ALTER TABLE machines ADD COLUMN IF NOT EXISTS grupo VARCHAR(100) DEFAULT ''`,
        `ALTER TABLE machines ADD COLUMN IF NOT EXISTS em_manutencao BOOLEAN DEFAULT FALSE`,
        `ALTER TABLE machines ADD COLUMN IF NOT EXISTS empresa VARCHAR(150) DEFAULT ''`,
        `ALTER TABLE gateways_registry ADD COLUMN IF NOT EXISTS active BOOLEAN DEFAULT FALSE`,
        `ALTER TABLE gateways_registry ADD COLUMN IF NOT EXISTS slave_config JSONB DEFAULT '[]'`,
        `ALTER TABLE daily_stats ADD COLUMN IF NOT EXISTS kwh_total DOUBLE PRECISION DEFAULT 0`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS empresa VARCHAR(150) DEFAULT ''`,
        `ALTER TABLE gateways_registry ADD COLUMN IF NOT EXISTS empresa VARCHAR(150) DEFAULT ''`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(150) DEFAULT ''`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS cpf VARCHAR(14) DEFAULT ''`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS setor VARCHAR(100) DEFAULT ''`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS ip_mode VARCHAR(20) DEFAULT 'none'`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS allowed_ip VARCHAR(500) DEFAULT ''`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_ip VARCHAR(50) DEFAULT ''`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ`,
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS recebe_relatorio BOOLEAN DEFAULT TRUE`,
    ];
    for (const q of alters) { try { await pool.query(q); } catch(_) {} }

    // Chave do relatório MENSAL por e-mail, separada da do semanal. Só na
    // criação da coluna ela herda a escolha que o usuário já tinha para o
    // semanal: quem recebia continua recebendo os dois, quem tinha desligado
    // não passa a receber e-mail novo. Depois disso as duas são independentes.
    try {
        const jaExiste = await pool.query(
            `SELECT 1 FROM information_schema.columns
              WHERE table_name = 'users' AND column_name = 'recebe_relatorio_mensal'`
        );
        if (!jaExiste.rows.length) {
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS recebe_relatorio_mensal BOOLEAN DEFAULT TRUE`);
            await pool.query(`UPDATE users SET recebe_relatorio_mensal = COALESCE(recebe_relatorio, TRUE)`);
            console.log('[DB] Coluna users.recebe_relatorio_mensal criada (herdou a chave do relatório semanal)');
        }
    } catch(e) { console.warn('[DB] recebe_relatorio_mensal:', e.message); }

    // ── Índices de desempenho ─────────────────────────────────────────────
    // A tabela telemetry cresce milhares de linhas/dia por máquina. Sem estes
    // índices, gráficos, relatórios e a limpeza automática ficam cada vez
    // mais lentos até travar. IF NOT EXISTS = seguro rodar em todo restart.
    const indexes = [
        `CREATE INDEX IF NOT EXISTS idx_telemetry_machine_created
             ON telemetry (machine_id, created_at)`,
        `CREATE INDEX IF NOT EXISTS idx_telemetry_created
             ON telemetry (created_at)`,
        `CREATE INDEX IF NOT EXISTS idx_daily_stats_machine_ref
             ON daily_stats (machine_id, data_ref)`,
    ];
    for (const q of indexes) { try { await pool.query(q); } catch(e) { console.warn('[DB] Índice:', e.message); } }

    // Usuários antigos foram criados com o e-mail no LOGIN e o campo email
    // vazio — o relatório semanal (e o tag na tela) não os enxergavam. Copia o
    // login para email quando ele tem formato de e-mail. Só toca em quem está
    // vazio, então é seguro rodar a cada boot.
    try {
        const bf = await pool.query(
            `UPDATE users SET email = username
              WHERE COALESCE(email, '') = ''
                AND username LIKE '%@%.%'
                AND username NOT LIKE '% %'
                AND username NOT LIKE '%@%@%'`
        );
        if (bf.rowCount > 0) console.log(`[DB] ${bf.rowCount} usuário(s) com login em formato de e-mail: campo email preenchido`);
    } catch (e) { console.warn('[DB] backfill de e-mail:', e.message); }

    // Admin padrão se não existir
    const cnt = await pool.query('SELECT COUNT(*) FROM users');
    if (parseInt(cnt.rows[0].count) === 0) {
        const hashed = await bcrypt.hash('admin123', 12);
        await pool.query(
            "INSERT INTO users (name, username, password, role) VALUES ($1,$2,$3,$4)",
            ['Administrador', 'admin', hashed, 'admin']
        );
        console.log('[ADMIN] Usuário admin criado (senha: admin123)');
    }
}

// ── CARREGAR MEMÓRIA ─────────────────────────────────────────────────────────
async function carregarMemoria() {
    // Carrega máquinas + última telemetria de cada uma em uma query só
    const res = await pool.query(
        `SELECT DISTINCT ON (m.id)
             m.id, m.lora_id, m.name, m.device_type, m.empresa,
             m.last_seen, m.kwh_acumulado, m.runtime_seconds, m.custo_kwh,
             t.data AS last_data
         FROM machines m
         LEFT JOIN telemetry t ON t.machine_id = m.id
         WHERE m.active = TRUE
         ORDER BY m.id, t.created_at DESC`
    );
    res.rows.forEach(row => {
        if (!estadoGlobal[row.lora_id]) {
            estadoGlobal[row.lora_id] = {};
        }

        // Restaura last_notified_fault da última telemetria para evitar
        // reenvio de notificação Telegram após restart do serviço
        const lastData  = row.last_data || {};
        const isCFW     = (row.device_type || '').startsWith('CFW');
        // SSW07: usa current_error (ativo) em vez de error_1 (latched — mantém último código mesmo após reset)
        const lastFault = parseInt(isCFW ? (lastData.fault_h1 ?? 0) : (lastData.current_error ?? lastData.error_1 ?? 0)) || 0;

        Object.assign(estadoGlobal[row.lora_id], {
            dbId:               row.id,
            name:               row.name,
            device_type:        row.device_type,
            empresa:            row.empresa || '',
            last_seen:          row.last_seen || new Date(),
            kwh_acumulado:      parseFloat(row.kwh_acumulado || 0),
            runtime_seconds:    parseInt(row.runtime_seconds || 0),
            custo_kwh:          parseFloat(row.custo_kwh || 0.75),
            last_calc_time:     Date.now(),
            last_telemetry_save:  0,
            last_saved_freq:     -999,
            last_saved_setpoint: -999,
            last_saved_status:   -999,
            last_saved_fault:    -999,
            last_saved_alarm:         parseInt(lastData.alarm_code ?? 0) || 0,
            // Preserva valor em memória se já existe (reload de config); usa DB no restart
            last_notified_fault:      estadoGlobal[row.lora_id]?.last_notified_fault      ?? lastFault,
            // Alarmes: preserva do DB no restart (igual a faults) para não renotificar no deploy
            last_notified_alarm_code: estadoGlobal[row.lora_id]?.last_notified_alarm_code ?? (parseInt(lastData.alarm_code ?? 0) || 0),
            telemetria_atual:         estadoGlobal[row.lora_id]?.telemetria_atual          || {},
        });

        // Seta cooldown para a falha/alarme já ativo, impedindo reenvio imediato após restart
        if (lastFault > 0) {
            telegramCooldown[`${row.lora_id}:fault:${lastFault}`] = Date.now();
        }
        const lastAlarm = parseInt(lastData.alarm_code ?? 0) || 0;
        if (lastAlarm > 0) {
            telegramCooldown[`${row.lora_id}:alarm:${lastAlarm}`] = Date.now();
        }
    });

    // BUG CORRIGIDO: máquinas excluídas ou desativadas permaneciam na memória
    // para sempre e continuavam aparecendo em /api/status. Agora removemos
    // qualquer entrada que não esteja mais na lista de máquinas ativas.
    const idsAtivos = new Set(res.rows.map(r => r.lora_id));
    for (const loraId of Object.keys(estadoGlobal)) {
        if (!idsAtivos.has(loraId)) delete estadoGlobal[loraId];
    }

    console.log(`[Memória] ${res.rows.length} máquinas carregadas`);
}

// ── TELEGRAM WATCHDOG ────────────────────────────────────────────────────────
const telegramChatsCache = new Map();   // empresa → chat_id
const telegramCooldown   = {};          // `${loraId}:${tag}` → timestamp última notif
const TELEGRAM_COOLDOWN_MS = 10 * 60 * 1000;  // 10 min entre alertas do mesmo tipo

async function loadTelegramChats() {
    try {
        const r = await pool.query('SELECT empresa, chat_id FROM telegram_chats WHERE active = TRUE');
        telegramChatsCache.clear();
        r.rows.forEach(row => telegramChatsCache.set(row.empresa, row.chat_id));
        console.log(`[Telegram] ${r.rows.length} configuração(ões) carregada(s)`);
    } catch(e) { console.error('[Telegram] Erro ao carregar chats:', e.message); }
}

function sendTelegramAlert(chatId, text) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token || !chatId) return Promise.resolve();
    const body = JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' });
    return new Promise(resolve => {
        const req = https.request({
            hostname: 'api.telegram.org',
            path:     `/bot${token}/sendMessage`,
            method:   'POST',
            headers:  { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        }, res => {
            let d = '';
            res.on('data', c => d += c);
            res.on('end', () => {
                try { const p = JSON.parse(d); if (!p.ok) console.warn('[Telegram]', p.description); } catch {}
                resolve();
            });
        });
        req.on('error', e => { console.error('[Telegram] Erro:', e.message); resolve(); });
        req.write(body); req.end();
    });
}

function telegramNotify(loraId, tag, maquina, text) {
    const empresa = maquina.empresa || '';
    const chatId  = empresa ? telegramChatsCache.get(empresa) : null;
    if (!chatId) {
        console.warn(`[Telegram] SEM chatId para loraId="${loraId}" empresa="${empresa}" tag="${tag}" — verifique telegram_chats`);
        return;
    }
    const key = `${loraId}:${tag}`;
    if ((Date.now() - (telegramCooldown[key] || 0)) < TELEGRAM_COOLDOWN_MS) return;
    telegramCooldown[key] = Date.now();
    sendTelegramAlert(chatId, text)
        .then(() => console.log(`[Telegram] Alerta "${tag}" enviado → empresa="${empresa}" chat=${chatId}`))
        .catch(() => {});
}

// ── PROCESSAMENTO DE TELEMETRIA ───────────────────────────────────────────────
// Equivalente ao processarPacote() do projeto antigo, adaptado para Modbus
async function processarTelemetria(loraId, type, data) {
    try {
        const maquina = estadoGlobal[loraId];
        if (!maquina) return;

        // Dados corrompidos — não processar, manter última telemetria boa
        if (data._corrupted) {
            console.warn(`[Telemetria] ${loraId}: dados corrompidos — ignorando leitura`);
            // Atualiza last_seen para não marcar como offline, mas não processa valores
            maquina.last_seen = new Date();
            return;
        }

        const tempoAtual  = Date.now();
        let deltaSegundos = (tempoAtual - maquina.last_calc_time) / 1000.0;
        if (deltaSegundos < 0 || deltaSegundos > 300) deltaSegundos = 0;

        maquina.last_calc_time = tempoAtual;
        maquina.last_seen      = new Date(tempoAtual);

        let deltaKwh = 0;
        // BUG CORRIGIDO: daily_stats.runtime_seconds recebia deltaSegundos
        // incondicionalmente, ou seja, contava o tempo de POLLING e não o de
        // operação. Um equipamento conectado e parado a semana toda aparecia
        // com ~24h/dia "ligado" e 0 kWh. O horímetro em machines sempre esteve
        // correto (só soma com isRunning); agora daily_stats acompanha.
        let deltaRuntime = 0;

        if (type === 'SSW07') {
            const status   = parseInt(data.status ?? 0);
            const isRunning = status === 1 || status === 2;
            const corrente  = parseFloat(data.curr ?? data.current_a ?? 0);
            const tensao    = parseInt(data.tensao_entrada ?? data.tensao_saida ?? 380);
            const fp        = 0.85;
            const potencia_w = (tensao > 0 && corrente > 0)
                ? (tensao * corrente * 1.732 * fp) : 0;

            data.potencia_total_w     = potencia_w;
            data.potencia_estimada_kw = parseFloat((potencia_w / 1000).toFixed(2));

            if (isRunning && deltaSegundos > 0) {
                deltaKwh     = (potencia_w / 1000.0) * (deltaSegundos / 3600.0);
                deltaRuntime = deltaSegundos;
                maquina.runtime_seconds += deltaSegundos;
                maquina.kwh_acumulado   += deltaKwh;
            }

        } else {
            // PUSR / CFW500
            const freq     = parseFloat(data.freq ?? data.freq_hz ?? 0);
            const status   = parseInt(data.status ?? data.p006 ?? 0);
            const isRunning = status === 1 && freq > 0;
            const corrente  = parseFloat(data.curr ?? data.current_a ?? 0);

            let potencia_w = 0;
            if (data.out_power_kw > 0) {
                potencia_w = parseFloat(data.out_power_kw) * 1000;
            } else if (data.potencia_estimada_w > 0) {
                potencia_w = parseFloat(data.potencia_estimada_w);
            } else {
                const tensao = parseFloat(data.ac_input ?? data.ac_input_v ?? 380);
                potencia_w = (tensao > 0 && corrente > 0) ? (tensao * corrente * 1.732 * 0.90) : 0;
            }

            data.potencia_total_w    = potencia_w;
            data.potencia_estimada_w = potencia_w;
            data.potencia_estimada_kw = parseFloat((potencia_w / 1000).toFixed(2));

            if (isRunning && deltaSegundos > 0) {
                deltaKwh     = (potencia_w / 1000.0) * (deltaSegundos / 3600.0);
                deltaRuntime = deltaSegundos;
                maquina.runtime_seconds += deltaSegundos;
                maquina.kwh_acumulado   += deltaKwh;
            }
        }

        data.kwh_acumulado     = parseFloat(maquina.kwh_acumulado.toFixed(4));
        data.custo_reais       = parseFloat((maquina.kwh_acumulado * maquina.custo_kwh).toFixed(2));
        data.horimetro_horas   = Math.floor(maquina.runtime_seconds / 3600);
        data.horimetro_minutos = Math.floor((maquina.runtime_seconds % 3600) / 60);

        maquina.telemetria_atual = data;

        // Persiste no banco
        await pool.query(
            `UPDATE machines SET last_seen=$1, kwh_acumulado=$2, runtime_seconds=$3 WHERE id=$4`,
            [new Date(tempoAtual), maquina.kwh_acumulado, Math.round(maquina.runtime_seconds), maquina.dbId]
        );

        if (deltaRuntime > 0 || deltaKwh > 0) {
            const agora     = new Date(tempoAtual);
            const dataLocal = new Date(agora.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
            const dataRef   = `${dataLocal.getFullYear()}-${String(dataLocal.getMonth()+1).padStart(2,'0')}-${String(dataLocal.getDate()).padStart(2,'0')}`;
            await pool.query(
                `INSERT INTO daily_stats (machine_id, data_ref, runtime_seconds, kwh_total)
                 VALUES ($1,$2,$3,$4)
                 ON CONFLICT (machine_id, data_ref)
                 DO UPDATE SET
                    runtime_seconds = daily_stats.runtime_seconds + $3,
                    kwh_total       = daily_stats.kwh_total + $4`,
                [maquina.dbId, dataRef, Math.round(deltaRuntime), deltaKwh]
            );
        }

        // Salva telemetria a cada 5 minutos ou se houver mudança significativa (1 Hz, Status, Falha)
        const INTERVALO_SAVE_MS = 300_000;
        let cov = false;

        const currentFreq   = parseFloat(data.freq ?? data.freq_hz ?? 0);
        const currentStatus = parseInt(data.status ?? data.p006 ?? 0);
        const currentFault  = parseInt(data.fault_code ?? data.p039 ?? 0);
        const currentAlarm  = parseInt(data.alarm_code ?? 0);  // P048 CFW500 — A-type alarms

        const currentSetpoint = parseFloat(data.setpoint_hz ?? NaN);

        if (Math.abs(currentFreq - maquina.last_saved_freq) >= 1.0) cov = true;
        if (currentStatus !== maquina.last_saved_status) cov = true;
        if (currentFault !== maquina.last_saved_fault) cov = true;
        if (currentAlarm !== (maquina.last_saved_alarm ?? -999)) cov = true;
        // Setpoint (P001) muda instantaneamente quando operador altera velocidade
        if (!isNaN(currentSetpoint) && Math.abs(currentSetpoint - (maquina.last_saved_setpoint ?? -999)) >= 1.0) cov = true;

        if (cov || (tempoAtual - maquina.last_telemetry_save) >= INTERVALO_SAVE_MS) {
            await pool.query(
                `INSERT INTO telemetry (machine_id, data) VALUES ($1,$2)`,
                [maquina.dbId, JSON.stringify(data)]
            );
            maquina.last_telemetry_save  = tempoAtual;
            maquina.last_saved_freq      = currentFreq;
            maquina.last_saved_status    = currentStatus;
            maquina.last_saved_fault     = currentFault;
            maquina.last_saved_alarm     = currentAlarm;
            if (!isNaN(currentSetpoint)) maquina.last_saved_setpoint = currentSetpoint;
        }

        // ── Watchdog Telegram ─────────────────────────────────────────────────
        const isCFWType = type !== 'SSW07';
        const now = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

        // Falha nova via P050/current_error — CFW500: fault_h1 (P050 Última Falha); SSW07: current_error (ativo)
        // SSW07 usa current_error em vez de error_1 porque error_1 é latched (mantém último código após reset)
        const maxValidFault = isCFWType ? CFW_MAX_FAULT_CODE : SSW_MAX_FAULT_CODE;
        const rawFaultH1 = parseInt(isCFWType ? (data.fault_h1 ?? 0) : (data.current_error ?? data.error_1 ?? 0));
        // Filtra códigos sentinela Modbus (ex: 0xFFD4 = 65492) que são leituras inválidas do firmware
        const newFaultH1 = (rawFaultH1 > 0 && rawFaultH1 <= maxValidFault) ? rawFaultH1 : 0;

        const inStartupGrace = (Date.now() - SERVER_START_MS) < STARTUP_GRACE_MS();
        const faultH1Changed = newFaultH1 > 0 && newFaultH1 !== (maquina.last_notified_fault || 0);
        if (faultH1Changed) {
            // Durante histerese de startup: registra o código atual mas não notifica,
            // evitando alertas de falhas transientes ao iniciar o container/inversor
            maquina.last_notified_fault = newFaultH1;
            if (!inStartupGrace) {
                const code = isCFWType
                    ? `F${String(newFaultH1).padStart(4,'0')}`
                    : `E${String(newFaultH1).padStart(3,'0')}`;
                const desc = isCFWType ? descCode(newFaultH1, CFW500_FAULTS) : descCode(newFaultH1, SSW07_ERRORS);
                const msg = `⚠️ <b>FALHA DETECTADA</b>\n\n` +
                    `🏭 <b>${escHtml(maquina.name || '')}</b> (${type})\n` +
                    `🔢 Código: <code>${code}</code>\n` +
                    (desc ? `📋 ${escHtml(desc)}\n` : '') +
                    `⏰ ${now()}`;
                telegramNotify(loraId, `fault:${newFaultH1}`, maquina, msg);
            }
        }
        // Reset para permitir re-notificação se a mesma falha voltar após ser resolvida
        if (newFaultH1 === 0 && (maquina.last_notified_fault || 0) > 0) {
            delete telegramCooldown[`${loraId}:fault:${maquina.last_notified_fault}`];
            maquina.last_notified_fault = 0;
        }

        // Alarme ativo via P048 (alarm_code) — A codes que NÃO tripam o drive (apenas CFW500)
        // P048 é o registrador de alarme ativo — separado de P049 (fault ativo) e P040 (histórico)
        if (isCFWType && !faultH1Changed) {
            const activeCode = parseInt(data.alarm_code ?? 0);
            if (activeCode > 0 && activeCode !== (maquina.last_notified_alarm_code || 0)) {
                if (!inStartupGrace) {
                    // Só atualiza o estado quando de fato notifica — durante grace não "consome"
                    // o slot para que, após grace, o alarme ainda ativo dispare normalmente
                    maquina.last_notified_alarm_code = activeCode;
                    const code = `A${String(activeCode).padStart(4,'0')}`;
                    const desc = descCode(activeCode, CFW500_ALARMS);
                    const msg = `⚠️ <b>ALARME ATIVO</b>\n\n` +
                        `🏭 <b>${escHtml(maquina.name || '')}</b> (${type})\n` +
                        `🔢 Código: <code>${code}</code>\n` +
                        (desc ? `📋 ${escHtml(desc)}\n` : '') +
                        `⏰ ${now()}`;
                    telegramNotify(loraId, `alarm:${activeCode}`, maquina, msg);
                }
            } else if (activeCode === 0 && (maquina.last_notified_alarm_code || 0) > 0) {
                delete telegramCooldown[`${loraId}:alarm:${maquina.last_notified_alarm_code}`];
                maquina.last_notified_alarm_code = 0;
            }
        }

        // Temperatura alta (≥80°C, válida ≤150°C)
        const tempVal = isCFWType
            ? parseFloat(data.heatsink_temp_c ?? NaN)
            : parseFloat(data.temperature_c   ?? NaN);
        if (!isNaN(tempVal) && tempVal >= 80 && tempVal <= 150) {
            const msg = `🌡️ <b>TEMPERATURA ALTA</b>\n\n` +
                `🏭 <b>${escHtml(maquina.name || '')}</b>\n` +
                `🌡️ Temperatura: <b>${tempVal}°C</b>\n` +
                `⏰ ${now()}`;
            telegramNotify(loraId, 'temp_high', maquina, msg);
        } else if (!isNaN(tempVal) && tempVal < 70) {
            // Reseta cooldown de temp quando volta ao normal
            delete telegramCooldown[`${loraId}:temp_high`];
        }

    } catch (e) {
        console.error(`[Telemetria] Erro processando ${loraId}:`, e.message);
    }
}

// ── TCP SERVER PARA DR164 ─────────────────────────────────────────────────────
const { createTcpServer, shutdownAll } = require('./tcpServer');
const demo = require('./demoSimulator');

// ── AUTH TOKEN (HMAC simples, sem dependências extras) ───────────────────────
// Sem TOKEN_SECRET no .env, gera um segredo aleatório a cada inicialização
// (os logins expiram quando o serviço reinicia). Nunca há segredo fixo no código.
const TOKEN_SECRET = process.env.TOKEN_SECRET || crypto.randomBytes(48).toString('base64url');
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias

if (!process.env.TOKEN_SECRET) {
    console.warn('[SEGURANÇA] TOKEN_SECRET não definido no .env — usando segredo aleatório temporário. Os logins expiram a cada reinício; defina um valor fixo em produção.');
}

// Extrai o IP real do cliente, respeitando proxy reverso (EasyPanel/nginx)
function getClientIp(req) {
    const fwd = req.headers['x-forwarded-for'];
    const ip  = fwd ? fwd.split(',')[0].trim() : (req.socket?.remoteAddress || '');
    return ip.replace(/^::ffff:/i, ''); // normaliza IPv6-mapped IPv4
}

// Verifica se o IP do cliente é permitido para o usuário (mode='fixed')
// allowed_ip pode ser uma lista separada por vírgula: "1.2.3.4, 5.6.7.8"
function ipPermitido(clientIp, allowedIp) {
    if (!allowedIp) return false;
    return allowedIp.split(',').map(s => s.trim()).includes(clientIp);
}

function signToken(user) {
    const payload = Buffer.from(JSON.stringify({
        id:         user.id,
        role:       user.role,
        empresa:    user.empresa    || '',
        ip_mode:    user.ip_mode    || 'none',
        allowed_ip: user.allowed_ip || '',
        exp:        Date.now() + TOKEN_TTL_MS,
    })).toString('base64url');
    const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
}

function verifyToken(token) {
    if (!token) return null;
    const [payload, sig] = (token || '').split('.');
    if (!payload || !sig) return null;
    const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
    try {
        if (!crypto.timingSafeEqual(Buffer.from(sig, 'base64url'), Buffer.from(expected, 'base64url'))) return null;
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
        return Date.now() < data.exp ? data : null;
    } catch { return null; }
}

function authMiddleware(req, res, next) {
    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) return res.status(401).json({ error: 'Não autenticado' });
    const user = verifyToken(auth.slice(7));
    if (!user) return res.status(401).json({ error: 'Sessão expirada — faça login novamente' });

    // Restrição de IP fixo — bloqueia qualquer requisição fora do IP autorizado
    if (user.ip_mode === 'fixed') {
        const clientIp = getClientIp(req);
        if (!ipPermitido(clientIp, user.allowed_ip)) {
            return res.status(403).json({ error: `Acesso bloqueado: seu IP (${clientIp}) não está autorizado para esta conta.` });
        }
    }

    req.user = user;
    next();
}

// Restringe rota a administradores (usar SEMPRE depois de authMiddleware)
function adminOnly(req, res, next) {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Acesso negado' });
    next();
}

// Verifica se o usuário pode acessar dados de uma máquina (admin vê tudo;
// cliente só vê máquinas da própria empresa)
async function podeAcessarMaquina(req, machineId) {
    if (req.user.role === 'admin') return true;
    const chk = await pool.query('SELECT empresa FROM machines WHERE id=$1', [machineId]);
    return chk.rows.length > 0 && chk.rows[0].empresa === req.user.empresa;
}

// ── LIMPEZA AUTOMÁTICA DE DADOS ANTIGOS ──────────────────────────────────────
// Estratégia de retenção:
//   • telemetry (dado bruto, pesado)    → TELEMETRY_RETENTION_DAYS   (padrão 180 dias / 6 meses)
//   • daily_stats (resumo diário, leve) → DAILY_STATS_RETENTION_DAYS (padrão 365 dias / 12 meses)
// daily_stats guarda 1 linha por máquina por dia — 12 máquinas ≈ 4.400 linhas
// por ano, alguns poucos MB. A retenção aqui é política de dados, não
// necessidade de espaço; 0 desativa e mantém o histórico para sempre.
// Atenção: com exatamente 365 dias, um relatório de setembro do ano anterior já
// perde os primeiros dias do mês. Use 400 (≈13 meses) se quiser comparar o
// mesmo mês de um ano para o outro.
const TELEMETRY_RETENTION_DAYS   = () => parseInt(process.env.TELEMETRY_RETENTION_DAYS   || '180');
const DAILY_STATS_RETENTION_DAYS = () => parseInt(process.env.DAILY_STATS_RETENTION_DAYS || '365');
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // roda 1x por dia

async function limpezaAutomatica() {
    await limparTelemetriaBruta();
    await limparResumosDiarios();
}

// Resumos diários (daily_stats) — DELETE único, a tabela é pequena
async function limparResumosDiarios() {
    try {
        const dias = DAILY_STATS_RETENTION_DAYS();
        if (dias <= 0) return; // 0 ou negativo mantém o histórico para sempre
        const r = await pool.query(
            `DELETE FROM daily_stats WHERE data_ref < CURRENT_DATE - $1::int`, [dias]
        );
        if (r.rowCount > 0) {
            console.log(`[Limpeza] ${r.rowCount} resumo(s) diário(s) com mais de ${dias} dias removidos`);
        }
    } catch(e) {
        console.error('[Limpeza] Erro ao limpar resumos diários:', e.message);
    }
}

async function limparTelemetriaBruta() {
    try {
        const dias = TELEMETRY_RETENTION_DAYS();
        if (dias <= 0) return; // 0 ou negativo no .env desativa a limpeza

        // Apaga em lotes de 50.000 para não travar o banco com um DELETE gigante
        let totalApagado = 0;
        for (let i = 0; i < 40; i++) { // teto de segurança: 2 milhões de linhas por execução
            const r = await pool.query(
                `DELETE FROM telemetry WHERE id IN (
                     SELECT id FROM telemetry
                     WHERE created_at < NOW() - ($1 * INTERVAL '1 day')
                     LIMIT 50000
                 )`, [dias]
            );
            totalApagado += r.rowCount;
            if (r.rowCount < 50000) break; // acabou o que havia para apagar
        }
        if (totalApagado > 0) {
            console.log(`[Limpeza] ${totalApagado} registro(s) de telemetria bruta com mais de ${dias} dias removidos`);
        }
    } catch(e) {
        console.error('[Limpeza] Erro na limpeza automática:', e.message);
    }
}

// ── EXPRESS ───────────────────────────────────────────────────────────────────
const app = express();
app.use(express.json());

// Arquivos estáticos do React — deve vir ANTES das rotas de API para servir
// assets com hash (JS/CSS) diretamente; index.html é tratado pelo SPA fallback no final.
const NO_CACHE = { 'Cache-Control': 'no-store, no-cache, must-revalidate', Pragma: 'no-cache' };
// Logo acessível por URL para o email de convite
app.get('/logo.jpg', (req, res) => res.sendFile(path.join(__dirname, 'frontend', 'logo.jpg')));

app.use(express.static(path.join(__dirname, 'frontend', 'dist'), {
    maxAge: '1y',
    etag:   false,
    index:  false,   // não servir index.html automaticamente — deixa para o SPA fallback
    setHeaders(res, filePath) {
        if (filePath.endsWith('index.html')) {
            res.set(NO_CACHE);
        }
    },
}));

// ── PROTEÇÃO CONTRA FORÇA BRUTA NO LOGIN ─────────────────────────────────────
// Após MAX tentativas erradas, o IP+usuário fica bloqueado por BLOCK_MS.
// Em memória (zera no restart) — suficiente para barrar robôs de força bruta.
const LOGIN_MAX_ATTEMPTS = () => parseInt(process.env.LOGIN_MAX_ATTEMPTS || '5');
const LOGIN_BLOCK_MS     = () => parseInt(process.env.LOGIN_BLOCK_MS || String(15 * 60 * 1000)); // 15 min
const loginAttempts = new Map(); // `${ip}|${username}` → { count, blockedUntil }

function loginLimiterKey(req, username) {
    // Atrás de proxy (EasyPanel/Traefik), o IP real vem no x-forwarded-for
    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
        || req.socket.remoteAddress || 'desconhecido';
    return `${ip}|${(username || '').toLowerCase()}`;
}

function loginBloqueado(key) {
    const e = loginAttempts.get(key);
    if (!e) return 0;
    if (e.blockedUntil && Date.now() < e.blockedUntil) {
        return Math.ceil((e.blockedUntil - Date.now()) / 60000); // minutos restantes
    }
    return 0;
}

function registrarFalhaLogin(key) {
    const e = loginAttempts.get(key) || { count: 0, blockedUntil: 0 };
    e.count++;
    if (e.count >= LOGIN_MAX_ATTEMPTS()) {
        e.blockedUntil = Date.now() + LOGIN_BLOCK_MS();
        e.count = 0;
        console.warn(`[Login] Bloqueio por força bruta ativado para ${key}`);
    }
    loginAttempts.set(key, e);
}

// Faxina periódica do mapa para não crescer indefinidamente
setInterval(() => {
    const agora = Date.now();
    for (const [k, e] of loginAttempts) {
        if ((!e.blockedUntil || agora > e.blockedUntil) && e.count === 0) loginAttempts.delete(k);
    }
}, 30 * 60 * 1000);

// ── AUTH ─────────────────────────────────────────────────────────────────────
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body || {};
        if (!username || !password)
            return res.status(400).json({ error: 'Usuário e senha obrigatórios' });

        const key = loginLimiterKey(req, username);
        const minRestantes = loginBloqueado(key);
        if (minRestantes > 0)
            return res.status(429).json({ error: `Muitas tentativas. Tente novamente em ${minRestantes} minuto(s).` });

        const r = await pool.query('SELECT * FROM users WHERE username=$1', [username]);
        if (!r.rows.length) {
            registrarFalhaLogin(key);
            return res.status(401).json({ error: 'Usuário ou senha inválidos' });
        }

        const valid = await bcrypt.compare(password, r.rows[0].password);
        if (!valid) {
            registrarFalhaLogin(key);
            return res.status(401).json({ error: 'Usuário ou senha inválidos' });
        }

        // Login OK — zera o contador de falhas
        loginAttempts.delete(key);

        const u = r.rows[0];
        const clientIp = getClientIp(req);

        // Restrição de IP fixo — bloqueia antes de emitir o token
        if (u.ip_mode === 'fixed') {
            if (!ipPermitido(clientIp, u.allowed_ip || '')) {
                registrarFalhaLogin(key); // penaliza brute-force mesmo com IP errado
                return res.status(403).json({
                    error: `Acesso bloqueado: seu IP (${clientIp}) não está autorizado para esta conta.`,
                });
            }
        }

        // Modo dinâmico — registra o IP do login para auditoria (sem bloquear)
        if (u.ip_mode === 'dynamic' || u.ip_mode === 'none') {
            pool.query('UPDATE users SET last_login_ip=$1, last_login_at=NOW() WHERE id=$2', [clientIp, u.id]).catch(() => {});
        } else {
            pool.query('UPDATE users SET last_login_ip=$1, last_login_at=NOW() WHERE id=$2', [clientIp, u.id]).catch(() => {});
        }

        const user = {
            id: u.id, name: u.name, username: u.username,
            role: u.role, empresa: u.empresa || '',
            ip_mode: u.ip_mode || 'none', allowed_ip: u.allowed_ip || '',
        };
        res.json({ status: 'ok', user, token: signToken(user) });
    } catch(e) { res.status(500).json({ error: 'Erro no servidor' }); }
});

// ── DEMONSTRAÇÃO ─────────────────────────────────────────────────────────────
// Informa ao frontend se o ambiente de demonstração está ativo (sem expor senha)
app.get('/api/demo', (_req, res) => {
    const c = demo.cfg();
    res.json({ enabled: c.enabled, username: c.username, empresa: c.empresa });
});

// Login direto no usuário de demonstração — o botão "Acessar demonstração" da
// tela de login usa esta rota, assim a senha nunca aparece no navegador.
app.post('/api/login/demo', async (req, res) => {
    try {
        const c = demo.cfg();
        if (!c.enabled) return res.status(404).json({ error: 'Demonstração desativada' });
        const r = await pool.query('SELECT * FROM users WHERE username=$1', [c.username]);
        if (!r.rows.length) return res.status(404).json({ error: 'Usuário de demonstração não encontrado' });
        const u = r.rows[0];
        pool.query('UPDATE users SET last_login_ip=$1, last_login_at=NOW() WHERE id=$2', [getClientIp(req), u.id]).catch(() => {});
        const user = {
            id: u.id, name: u.name, username: u.username,
            role: u.role, empresa: u.empresa || '',
            ip_mode: 'none', allowed_ip: '',
            demo: true,   // frontend oculta telas que não fazem sentido na demonstração
        };
        res.json({ status: 'ok', user, token: signToken(user), demo: true });
    } catch(e) { res.status(500).json({ error: 'Erro no servidor' }); }
});

// ── MACHINES ─────────────────────────────────────────────────────────────────
app.get('/api/machines/list', authMiddleware, async (req, res) => {
    try {
        const isAdmin = req.user.role === 'admin';
        // Admin pode filtrar por empresa via ?empresa=; clientes veem só a própria
        const empresaFilter = isAdmin ? (req.query.empresa || null) : (req.user.empresa || '');

        const params = [];
        let where = '';
        if (empresaFilter !== null) {
            params.push(empresaFilter);
            where = `WHERE empresa = $1`;
        }

        const r = await pool.query(
            `SELECT id, lora_id, name, sector, operator, device_type, gateway_id, slave_id,
                    last_seen, kwh_acumulado, custo_kwh, active, grupo, em_manutencao, empresa
             FROM machines ${where} ORDER BY COALESCE(grupo,'') ASC, name ASC`,
            params
        );
        // Injeta telemetria em tempo real se disponível
        const rows = r.rows.map(m => {
            const mem = estadoGlobal[m.lora_id];
            return { ...m, last_seen: mem?.last_seen || m.last_seen, kwh_acumulado: mem?.kwh_acumulado ?? m.kwh_acumulado };
        });
        res.json(rows);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Sincroniza slave_config do gateway com a lista de máquinas cadastradas
async function sincronizarSlaveConfig(gatewayId) {
    if (!gatewayId) return;
    try {
        const maq = await pool.query(
            `SELECT lora_id, slave_id, name, device_type FROM machines
             WHERE gateway_id=$1 AND active=TRUE ORDER BY slave_id ASC`,
            [gatewayId]
        );
        const sc = maq.rows.map(m => ({
            slaveId: m.slave_id || 1,
            type:    m.device_type || 'PUSR',
            name:    m.name,
            lora_id: m.lora_id,
        }));
        await pool.query(
            `UPDATE gateways_registry SET slave_config=$1 WHERE serial_number=$2`,
            [JSON.stringify(sc), gatewayId]
        );
    } catch(e) { console.warn('[slave_config sync]', e.message); }
}

app.post('/api/machines', authMiddleware, adminOnly, async (req, res) => {
    try {
        const { lora_id, name, sector, device_type, gateway_id, slave_id, custo_kwh, grupo, empresa } = req.body || {};
        if (!lora_id || !name) return res.status(400).json({ error: 'lora_id e name obrigatórios' });
        await pool.query(
            `INSERT INTO machines (lora_id, name, sector, device_type, gateway_id, slave_id, custo_kwh, grupo, empresa)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [lora_id, name, sector||'Geral', device_type||'PUSR', gateway_id||null, parseInt(slave_id||1), parseFloat(custo_kwh||0.75), grupo||'', empresa||'']
        );
        await sincronizarSlaveConfig(gateway_id);
        await carregarMemoria();
        res.json({ ok: true });
    } catch(e) { res.status(409).json({ error: e.message }); }
});

app.put('/api/machines/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        const { name, sector, operator, device_type, gateway_id, slave_id, custo_kwh, grupo, empresa } = req.body || {};
        const id = parseInt(req.params.id);
        if (isNaN(id)) return res.status(400).json({ error: 'ID inválido' });

        // Busca gateway_id atual — se a máquina mudar de gateway, precisamos
        // ressincronizar o slave_config tanto do gateway antigo quanto do novo
        const cur = await pool.query('SELECT gateway_id, slave_id FROM machines WHERE id=$1', [id]);
        if (!cur.rows.length) return res.status(404).json({ error: 'Máquina não encontrada' });
        const gwAntigo = cur.rows[0].gateway_id;
        const gwNovo   = gateway_id !== undefined ? (gateway_id || null) : gwAntigo;
        const slaveNovo = slave_id !== undefined ? parseInt(slave_id) || 1 : cur.rows[0].slave_id;

        // BUG CORRIGIDO: gateway_id e slave_id vinham no body mas nunca eram
        // salvos no UPDATE — era impossível mover uma máquina para outro
        // gateway ou trocar o endereço Modbus pela tela de edição.
        await pool.query(
            `UPDATE machines SET name=$1, sector=$2, operator=$3, device_type=$4,
             custo_kwh=$5, grupo=$6, empresa=$7, gateway_id=$8, slave_id=$9 WHERE id=$10`,
            [name, sector, operator, device_type, parseFloat(custo_kwh||0.75), grupo||'', empresa||'', gwNovo, slaveNovo, id]
        );
        await sincronizarSlaveConfig(gwNovo);
        if (gwAntigo && gwAntigo !== gwNovo) await sincronizarSlaveConfig(gwAntigo);
        await carregarMemoria();
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/machines/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        const cur = await pool.query('SELECT gateway_id FROM machines WHERE id=$1', [parseInt(req.params.id)]);
        const gw  = cur.rows[0]?.gateway_id;
        await pool.query('DELETE FROM machines WHERE id=$1', [parseInt(req.params.id)]);
        await sincronizarSlaveConfig(gw);
        await carregarMemoria();
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Toggle manutenção
app.patch('/api/machines/:id/manutencao', authMiddleware, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const { em_manutencao } = req.body || {};
        await pool.query('UPDATE machines SET em_manutencao=$1 WHERE id=$2', [!!em_manutencao, id]);
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Zera horímetro de um equipamento
app.post('/api/machines/:id/reset-horimetro', authMiddleware, adminOnly, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        if (isNaN(id)) return res.status(400).json({ error: 'ID inválido' });
        await pool.query('UPDATE machines SET runtime_seconds=0 WHERE id=$1', [id]);
        // Atualiza memória em tempo real
        for (const s of Object.values(estadoGlobal)) {
            if (s.dbId === id) {
                s.runtime_seconds = 0;
                s.last_calc_time  = Date.now();
                if (s.telemetria_atual) {
                    s.telemetria_atual.horimetro_horas   = 0;
                    s.telemetria_atual.horimetro_minutos = 0;
                }
                break;
            }
        }
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Resumo de consumo do mês atual
app.get('/api/reports/monthly-summary', authMiddleware, async (req, res) => {
    try {
        const isAdmin = req.user.role === 'admin';
        const empresaFilter = isAdmin ? (req.query.empresa || null) : (req.user.empresa || '');
        const params = [];
        let extraWhere = '';
        if (empresaFilter !== null) {
            params.push(empresaFilter);
            extraWhere = `AND m.empresa = $${params.length}`;
        }
        const r = await pool.query(`
            SELECT
                COALESCE(SUM(ds.kwh_total), 0)                    AS kwh_month,
                COALESCE(SUM(ds.kwh_total * m.custo_kwh), 0)      AS cost_month
            FROM daily_stats ds
            JOIN machines m ON m.id = ds.machine_id
            WHERE date_trunc('month', ds.data_ref::date) = date_trunc('month', CURRENT_DATE AT TIME ZONE 'America/Sao_Paulo')
              AND m.active = TRUE ${extraWhere}
        `, params);
        res.json(r.rows[0] || { kwh_month: 0, cost_month: 0 });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── TELEMETRIA ────────────────────────────────────────────────────────────────
app.get('/api/telemetry/latest/:machineId', authMiddleware, async (req, res) => {
    try {
        const machineId = parseInt(req.params.machineId);
        if (isNaN(machineId)) return res.status(400).json({ error: 'ID inválido' });
        if (!(await podeAcessarMaquina(req, machineId)))
            return res.status(403).json({ error: 'Acesso negado' });

        // Primeiro tenta memória
        const mem = Object.values(estadoGlobal).find(m => m.dbId === machineId);
        if (mem?.telemetria_atual && Object.keys(mem.telemetria_atual).length > 0) {
            return res.json({ data: mem.telemetria_atual, created_at: mem.last_seen });
        }

        // Fallback no banco
        const r = await pool.query(
            `SELECT data, created_at FROM telemetry WHERE machine_id=$1 ORDER BY created_at DESC LIMIT 1`,
            [machineId]
        );
        res.json(r.rows[0] || {});
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/telemetry/history/:machineId', authMiddleware, async (req, res) => {
    try {
        const machineId = parseInt(req.params.machineId);
        if (isNaN(machineId)) return res.status(400).json({ error: 'ID inválido' });
        if (!(await podeAcessarMaquina(req, machineId)))
            return res.status(403).json({ error: 'Acesso negado' });
        const { from, to } = req.query;
        let query, params;
        if (from || to) {
            const dtFrom = from ? new Date(from) : new Date(0);
            const dtTo   = to   ? new Date(to)   : new Date();
            query  = `SELECT data, created_at FROM telemetry WHERE machine_id=$1 AND created_at BETWEEN $2 AND $3 ORDER BY created_at ASC LIMIT 500`;
            params = [machineId, dtFrom, dtTo];
        } else {
            query  = `SELECT data, created_at FROM telemetry WHERE machine_id=$1 ORDER BY created_at DESC LIMIT 60`;
            params = [machineId];
        }
        const r = await pool.query(query, params);
        const rows = (from || to) ? r.rows : r.rows.reverse();
        res.json(rows);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── GRÁFICOS DE TELEMETRIA ────────────────────────────────────────────────────
app.get('/api/reports/chart/:machineId', authMiddleware, async (req, res) => {
    try {
        const machineId = parseInt(req.params.machineId);
        if (isNaN(machineId)) return res.status(400).json({ error: 'ID inválido' });
        if (!(await podeAcessarMaquina(req, machineId)))
            return res.status(403).json({ error: 'Acesso negado' });
        const dtFrom = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 24*3600*1000);
        const dtTo   = req.query.to   ? new Date(req.query.to)   : new Date();

        const mRes = await pool.query('SELECT device_type FROM machines WHERE id=$1', [machineId]);
        const isCFW = (mRes.rows[0]?.device_type || '').toUpperCase().startsWith('CFW');

        // Amostra até 600 pontos igualmente distribuídos no período (24h ≈ 1 ponto/2.4 min)
        const r = await pool.query(`
            SELECT data, created_at
            FROM (
                SELECT data, created_at,
                    ROW_NUMBER() OVER (ORDER BY created_at) AS rn,
                    COUNT(*) OVER () AS total
                FROM telemetry
                WHERE machine_id = $1 AND created_at BETWEEN $2 AND $3
            ) t
            WHERE total <= 600 OR rn % GREATEST(total / 600, 1) = 0
            ORDER BY created_at
        `, [machineId, dtFrom, dtTo]);

        const points = r.rows.map(row => {
            const d  = row.data || {};

            // Pular registros corrompidos
            if (d._corrupted) return null;

            const dc  = parseFloat(d.dc_link_v);
            const cur = parseFloat(d.current_a);
            const tmp = isCFW ? parseFloat(d.heatsink_temp_c) : parseFloat(d.temperature_c);

            // Validação: descartar valores impossíveis (sentinelas Modbus)
            const validDc  = !isNaN(dc) && dc > 0 && dc <= 1000;
            const validCur = !isNaN(cur) && cur >= 0 && cur <= 2000;
            const validTmp = !isNaN(tmp) && tmp >= -20 && tmp <= 150;

            return {
                ts:        row.created_at,
                voltage:   isCFW && validDc   ? +(dc / 1.35).toFixed(0) : null,
                current_a: validCur            ? +cur.toFixed(1)         : null,
                temp_c:    validTmp            ? +tmp.toFixed(0)         : null,
            };
        }).filter(Boolean);

        res.json(points);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── RELATÓRIOS ───────────────────────────────────────────────────────────────
app.get('/api/reports/events/:machineId', authMiddleware, async (req, res) => {
    try {
        const machineId = parseInt(req.params.machineId);
        // Valida acesso: cliente só pode ver máquinas da própria empresa
        if (req.user.role !== 'admin') {
            const chk = await pool.query('SELECT empresa FROM machines WHERE id=$1', [machineId]);
            if (!chk.rows.length || chk.rows[0].empresa !== req.user.empresa)
                return res.status(403).json({ error: 'Acesso negado' });
        }
        const { from, to, type: typeFilter } = req.query;
        let dtFrom = from ? new Date(from) : new Date(Date.now() - 7*24*3600*1000);
        let dtTo   = to   ? new Date(to)   : new Date();
        if (to) dtTo.setHours(23,59,59,999);

        const mRow = await pool.query('SELECT device_type FROM machines WHERE id=$1', [machineId]);
        const deviceType = (mRow.rows[0]?.device_type || 'CFW500').toUpperCase();
        const isCFW = deviceType.startsWith('CFW');

        const r = await pool.query(
            `SELECT data, created_at FROM telemetry
             WHERE machine_id=$1 AND created_at BETWEEN $2 AND $3
             ORDER BY created_at ASC`,
            [machineId, dtFrom, dtTo]
        );

        const TEMP_ALERT_C  = 80;
        const FREQ_COV_HZ   = 2.0;
        const TEMP_VALID_MIN = -20;
        const TEMP_VALID_MAX = 150;

        const events = [];
        let lastFreq     = null;
        let lastSetpoint = null;
        let lastStatus   = null;
        let lastFault    = null;
        let lastFaultH1  = null;
        let lastAlarm    = null;
        let tempAlertActive = false;

        function padFaultCode(v, prefix = 'F') {
            const n = parseInt(v);
            if (!n) return null;
            return isCFW ? `${prefix}${String(n).padStart(4,'0')}` : `E${String(n).padStart(3,'0')}`;
        }

        r.rows.forEach(row => {
            const d   = row.data || {};
            const ts  = row.created_at;

            // Verificar se registro está corrompido (dados históricos ou flag)
            const isCorrupted = d._corrupted ||
                (!isNaN(parseFloat(d.setpoint_hz)) && parseFloat(d.setpoint_hz) > 500) ||
                (parseFloat(d.freq_hz ?? d.freq ?? 0) > 500);

            const freq     = parseFloat(d.freq_hz ?? d.freq ?? 0);
            const setpoint = parseFloat(d.setpoint_hz ?? NaN);
            const status   = parseInt(d.status ?? 0);
            const rawTemp = isCFW
                ? (d.heatsink_temp_c !== undefined ? parseFloat(d.heatsink_temp_c) : null)
                : (d.temperature_c   !== undefined ? parseFloat(d.temperature_c)   : null);
            // Descartar sentinelas de firmware (valores fisicamente impossíveis)
            const temp = (rawTemp !== null && rawTemp >= TEMP_VALID_MIN && rawTemp <= TEMP_VALID_MAX)
                ? rawTemp : null;

            // CFW500: fault_h1 (P050 Última Falha) como sinal de nova falha; SSW07: error_1 (P014)
            const maxFaultCode = isCFW ? CFW_MAX_FAULT_CODE : SSW_MAX_FAULT_CODE;
            const rawFaultH1 = parseInt(isCFW ? (d.fault_h1 ?? 0) : (d.error_1 ?? 0));
            // Filtra sentinelas Modbus (0xFFD4+ = 65492+) que são leituras inválidas
            const faultH1 = (rawFaultH1 > 0 && rawFaultH1 <= maxFaultCode) ? rawFaultH1 : 0;
            // fault_code (P049 CFW) / current_error (P020 SSW07) como falha ativa
            const rawFaultActive = parseInt(isCFW ? (d.fault_code ?? 0) : (d.current_error ?? 0));
            const faultActive = (rawFaultActive > 0 && rawFaultActive <= maxFaultCode) ? rawFaultActive : 0;
            // alarm_code (P048 CFW) como alarme ativo
            const rawAlarm = parseInt(isCFW ? (d.alarm_code ?? 0) : 0);
            const alarmActive = (rawAlarm > 0 && rawAlarm <= maxFaultCode) ? rawAlarm : 0;

            // primeira linha — inicializa sem emitir evento
            if (lastStatus === null) {
                lastFreq = freq; lastSetpoint = isNaN(setpoint) ? null : setpoint;
                lastStatus = status; lastFault = faultActive; lastFaultH1 = faultH1;
                lastAlarm = alarmActive;
                return;
            }

            // ── Falhas — SEMPRE processar, mesmo em registros corrompidos ─────
            // Falha nova via P050/P014 (mudança no histórico de falhas)
            if (faultH1 !== lastFaultH1 && faultH1 > 0) {
                // Validar snapshot de falha — descartar valores fisicamente impossíveis
                const rawCurrent = isCFW ? parseFloat(d.last_fault_current_a) : parseFloat(d.current_a);
                const rawDcV     = isCFW ? parseInt(d.last_fault_dc_v) : null;
                const validSnapshot = !(
                    (rawCurrent !== null && !isNaN(rawCurrent) && rawCurrent > 2000) ||
                    (rawDcV !== null && !isNaN(rawDcV) && rawDcV > 1000)
                );
                const faultDetail = validSnapshot ? (isCFW ? {
                    current_a : d.last_fault_current_a !== undefined ? parseFloat(d.last_fault_current_a) : null,
                    dc_v      : d.last_fault_dc_v      !== undefined ? parseInt(d.last_fault_dc_v)         : null,
                    freq_hz   : d.last_fault_freq_hz   !== undefined ? parseFloat(d.last_fault_freq_hz)    : null,
                    temp_c    : d.last_fault_temp_c    !== undefined ? parseInt(d.last_fault_temp_c)       : null,
                } : {
                    current_a: d.current_a !== undefined ? parseFloat(d.current_a) : null,
                    temp_c   : temp,
                }) : {};
                events.push({ time: ts, type: 'fault', val: padFaultCode(faultH1) || `Falha ${faultH1}`, detail: faultDetail });
                lastFaultH1 = faultH1;
            }

            // Falha ativa via P049/P020 — registra quando surge (independente de P050)
            if (faultActive > 0 && lastFault === 0) {
                // Só registra se P050 não já cobriu este evento neste mesmo registro
                if (faultH1 === lastFaultH1 || faultH1 === 0) {
                    events.push({ time: ts, type: 'fault_active', val: padFaultCode(faultActive) || 'Falha Ativa',
                        detail: {} });
                }
            }

            // Falha ativa resolvida
            if (lastFault > 0 && faultActive === 0) {
                events.push({ time: ts, type: 'fault_clear', val: 'Falha Resolvida', detail: {} });
            }
            lastFault = faultActive;

            // Alarme ativo via P048 — CFW500
            if (alarmActive > 0 && lastAlarm === 0) {
                events.push({ time: ts, type: 'alarm_active', val: padFaultCode(alarmActive, 'A') || 'Alarme Ativo', detail: {} });
            }
            // Alarme ativo resolvido
            if (lastAlarm > 0 && alarmActive === 0) {
                events.push({ time: ts, type: 'alarm_clear', val: 'Alarme Resolvido', detail: {} });
            }
            lastAlarm = alarmActive;

            // ── Registros corrompidos: não processar status/velocidade/temp ───
            if (isCorrupted) {
                // Atualizar lastFaultH1 já foi feito acima; não atualizar lastStatus/freq/setpoint
                // para evitar falsos eventos quando os dados normais voltarem
                return;
            }

            // ── Status: Operando / Parou ──────────────────────────────────────
            if (status !== lastStatus) {
                if (status >= 1 && lastStatus === 0) {
                    events.push({ time: ts, type: 'start', val: 'Operando',
                        detail: { freq_hz: freq, current_a: d.current_a } });
                } else if (status === 0 && lastStatus >= 1) {
                    events.push({ time: ts, type: 'stop', val: 'Parou',
                        detail: { freq_hz: lastFreq, current_a: d.current_a } });
                } else if (status === 4) {
                    events.push({ time: ts, type: 'fault_active', val: 'Falha Ativa',
                        detail: {} });
                }
                lastStatus = status;
            }

            // ── Mudança de Velocidade ─────────────────────────────────────────
            // CFW500: usa setpoint (P001) — muda instantaneamente na alteração do operador,
            // evitando eventos intermediários durante o ramp da frequência real (P002).
            // SSW07: usa freq_hz pois não tem registrador de setpoint lido.
            if (isCFW && !isNaN(setpoint) && lastSetpoint !== null) {
                if (Math.abs(setpoint - lastSetpoint) >= FREQ_COV_HZ && lastSetpoint > 0 && setpoint > 0) {
                    events.push({ time: ts, type: 'speed',
                        val: `${lastSetpoint.toFixed(1)} → ${setpoint.toFixed(1)} Hz`,
                        detail: { from_hz: lastSetpoint, to_hz: setpoint, current_a: d.current_a } });
                }
                lastSetpoint = setpoint;
            } else if (!isCFW && Math.abs(freq - lastFreq) >= FREQ_COV_HZ) {
                events.push({ time: ts, type: 'speed', val: `${lastFreq.toFixed(1)} → ${freq.toFixed(1)} Hz`,
                    detail: { from_hz: lastFreq, to_hz: freq, current_a: d.current_a } });
                lastFreq = freq;
            }

            // Atualizar lastFreq mesmo sem evento (para referência do próximo)
            if (isCFW) {
                lastFreq = freq;
            }

            // ── Temperatura alta ───────────────────────────────────────────────
            if (temp !== null) {
                if (!tempAlertActive && temp >= TEMP_ALERT_C) {
                    events.push({ time: ts, type: 'temp', val: `Temperatura Alta: ${temp}°C`, detail: { temp_c: temp } });
                    tempAlertActive = true;
                } else if (tempAlertActive && temp < TEMP_ALERT_C - 5) {
                    tempAlertActive = false;
                }
            }
        });

        // Filtro por tipo se solicitado
        const out = typeFilter
            ? events.filter(e => e.type === typeFilter)
            : events;

        res.json(out.reverse());
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/reports/energy/:machineId', authMiddleware, async (req, res) => {
    try {
        const machineId = parseInt(req.params.machineId);
        if (req.user.role !== 'admin') {
            const chk = await pool.query('SELECT empresa FROM machines WHERE id=$1', [machineId]);
            if (!chk.rows.length || chk.rows[0].empresa !== req.user.empresa)
                return res.status(403).json({ error: 'Acesso negado' });
        }
        const { from, to } = req.query;
        let dtFrom = from ? new Date(from) : new Date(Date.now() - 30*24*3600*1000);
        let dtTo   = to   ? new Date(to)   : new Date();

        const r = await pool.query(
            `SELECT ds.data_ref,
                    SUM(ds.runtime_seconds)           AS runtime,
                    SUM(ds.kwh_total)                 AS kwh,
                    SUM(ds.kwh_total * m.custo_kwh)   AS custo_reais
             FROM daily_stats ds
             JOIN machines m ON m.id = ds.machine_id
             WHERE ds.machine_id=$1 AND ds.data_ref >= $2::DATE AND ds.data_ref <= $3::DATE
             GROUP BY ds.data_ref ORDER BY ds.data_ref DESC`,
            [machineId, dtFrom.toISOString().split('T')[0], dtTo.toISOString().split('T')[0]]
        );
        res.json(r.rows);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── CONSUMO DIÁRIO DE TODOS OS EQUIPAMENTOS (matriz dias × equipamentos) ─────
// Alimenta o card "Consumo Diário por Equipamento" da tela de Relatórios.

// Dia civil 'YYYY-MM-DD' no fuso de São Paulo. Usar toISOString().slice(0,10)
// aqui erraria o dia para qualquer horário local a partir das 21h.
function diaSP(d) {
    return new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

// Lista de dias civis entre duas datas 'YYYY-MM-DD', inclusive
function listarDias(iniISO, fimISO, maximo) {
    const dias = [];
    const d = new Date(iniISO + 'T12:00:00Z');   // meio-dia UTC: imune a fuso
    while (dias.length < maximo) {
        const atual = `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
        if (atual > fimISO) break;
        dias.push(atual);
        d.setUTCDate(d.getUTCDate() + 1);
    }
    return dias;
}

const MAX_DIAS_MATRIZ = 92;   // teto de linhas para não travar a tela

app.get('/api/reports/energy-daily-all', authMiddleware, async (req, res) => {
    try {
        const isAdmin = req.user.role === 'admin';
        const empresa = isAdmin ? (req.query.empresa || null) : (req.user.empresa || '');

        const dtFrom = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 7*24*3600*1000);
        const dtTo   = req.query.to   ? new Date(req.query.to)   : new Date();
        if (isNaN(dtFrom.getTime()) || isNaN(dtTo.getTime()))
            return res.status(400).json({ error: 'Período inválido' });

        const diaIni = diaSP(dtFrom);
        const diaFim = diaSP(dtTo);
        if (diaIni > diaFim) return res.status(400).json({ error: 'Período invertido' });

        const dias = listarDias(diaIni, diaFim, MAX_DIAS_MATRIZ);
        if (!dias.length) return res.json({ equipamentos: [], linhas: [], totais: {}, truncado: false });

        // ── Equipamentos do escopo ──────────────────────────────────────────
        const pMaq = [];
        let filtroMaq = '';
        if (empresa !== null) { pMaq.push(empresa); filtroMaq = `AND empresa = $${pMaq.length}`; }

        const maqRes = await pool.query(
            `SELECT id, name, device_type, sector, grupo
               FROM machines
              WHERE active = TRUE ${filtroMaq}
              ORDER BY COALESCE(grupo,'') ASC, name ASC`,
            pMaq
        );

        const equipamentos = maqRes.rows.map(m => ({
            id: m.id, name: m.name || `Equipamento ${m.id}`,
            device_type: m.device_type || 'CFW500',
            sector: m.sector || '', grupo: m.grupo || '',
            totKwh: 0, totCusto: 0, totRuntime: 0,
        }));

        if (!equipamentos.length)
            return res.json({ equipamentos: [], linhas: [], totais: {}, truncado: false });

        // ── Consumo por dia e por máquina ───────────────────────────────────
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
              GROUP BY ds.machine_id, ds.data_ref`,
            [ids, dias[0], dias[dias.length - 1]]
        );

        const porId   = new Map(equipamentos.map(e => [e.id, e]));
        const celulas = {};   // dia → machineId → { kwh, custo, runtime }
        dsRes.rows.forEach(r => {
            const eq = porId.get(r.machine_id);
            if (!eq) return;
            const kwh     = parseFloat(r.kwh || 0);
            const custo   = parseFloat(r.custo || 0);
            const runtime = parseInt(r.runtime || 0);
            (celulas[r.dia] = celulas[r.dia] || {})[r.machine_id] = { kwh, custo, runtime };
            eq.totKwh += kwh; eq.totCusto += custo; eq.totRuntime += runtime;
        });

        // ── Linhas prontas para a tabela (uma por dia) ──────────────────────
        // Dia que ainda não chegou não é "consumo zero", é "sem dado" — a tela
        // mostra "—" em vez de 0,00, igual ao PDF/Excel.
        const hojeISO = diaSP(new Date());
        const linhas = dias.map(dia => {
            // m<id> = kWh do dia; r<id> = segundos em operação do dia
            const linha = { data_ref: dia, futuro: dia > hojeISO, total: 0, custo: 0, runtime: 0 };
            equipamentos.forEach(eq => {
                const v = celulas[dia]?.[eq.id];
                linha[`m${eq.id}`] = v ? +v.kwh.toFixed(2) : 0;
                linha[`r${eq.id}`] = v ? v.runtime : 0;
                if (v) { linha.total += v.kwh; linha.custo += v.custo; linha.runtime += v.runtime; }
            });
            linha.total      = +linha.total.toFixed(2);
            linha.custo      = +linha.custo.toFixed(2);
            return linha;
        });

        const totais = { total: 0, custo: 0, runtime: 0 };
        equipamentos.forEach(eq => {
            totais[`m${eq.id}`] = +eq.totKwh.toFixed(2);
            totais[`r${eq.id}`] = eq.totRuntime;
            totais.total   += eq.totKwh;
            totais.custo   += eq.totCusto;
            totais.runtime += eq.totRuntime;
        });
        totais.total      = +totais.total.toFixed(2);
        totais.custo      = +totais.custo.toFixed(2);

        res.json({
            equipamentos: equipamentos.map(e => ({
                id: e.id, name: e.name, device_type: e.device_type, sector: e.sector,
                totKwh: +e.totKwh.toFixed(2), totCusto: +e.totCusto.toFixed(2), totRuntime: e.totRuntime,
            })),
            linhas, totais,
            truncado: dias.length >= MAX_DIAS_MATRIZ,
        });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── RELATÓRIOS CONSOLIDADOS: SEMANAL E MENSAL (todos os equipamentos) ────────
// Os dois saem do mesmo caminho (reportBuilder → reportPdf / reportXlsx); só
// muda o período: semana seg→dom (?week=YYYY-MM-DD) ou mês (?month=YYYY-MM).
function rotaRelatorioConsolidado(tipo) {
    const mensal   = tipo === 'mensal';
    const etiqueta = mensal ? 'Mensal' : 'Semanal';

    return async (req, res) => {
        try {
            const formato = String(req.query.format || 'xlsx').toLowerCase();
            if (formato !== 'pdf' && formato !== 'xlsx')
                return res.status(400).json({ error: 'Formato deve ser pdf ou xlsx' });

            let periodo;
            try {
                periodo = mensal ? RB.mesDe(req.query.month || '') : RB.semanaDe(req.query.week || '');
            } catch { return res.status(400).json({ error: mensal ? 'Mês inválido' : 'Semana inválida' }); }

            const isAdmin = req.user.role === 'admin';
            const empresa = isAdmin ? (req.query.empresa || null) : (req.user.empresa || '');

            const dados = await RB.coletarPeriodo({
                pool, periodo, empresa,
                dicts:   { CFW500_FAULTS, CFW500_ALARMS, SSW07_ERRORS },
                limites: { CFW_MAX_FAULT_CODE, SSW_MAX_FAULT_CODE },
            });

            const nome = `${RB.textos(periodo).arquivo}_${RB.nomeSeguro(dados.empresaLabel)}_${periodo.tag}`;

            // Monta o arquivo ANTES de tocar nos headers: se a geração falhar, a
            // resposta de erro sai como JSON limpo, e não com Content-Type de PDF.
            if (formato === 'pdf') {
                const doc = gerarPdfRelatorio(dados);
                res.setHeader('Content-Type', 'application/pdf');
                res.setHeader('Content-Disposition', `attachment; filename="${nome}.pdf"`);
                doc.on('error', err => {
                    logPush('ERROR', `[${etiqueta}] stream PDF: ${err.message}`);
                    res.end();
                });
                doc.pipe(res);
                doc.end();
                return;
            }

            const wb = gerarXlsxRelatorio(dados);
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="${nome}.xlsx"`);
            await wb.xlsx.write(res);
            res.end();
        } catch(e) {
            logPush('ERROR', `[${etiqueta}] ${e.message}`);
            if (!res.headersSent) res.status(500).json({ error: e.message });
            else res.end();
        }
    };
}

app.get('/api/reports/weekly',  authMiddleware, rotaRelatorioConsolidado('semanal'));
app.get('/api/reports/monthly', authMiddleware, rotaRelatorioConsolidado('mensal'));

// ── RELATÓRIOS POR E-MAIL (SEMANAL E MENSAL) ─────────────────────────────────
// Lógica em reportEmail.js; aqui só o contexto e as rotas.
function ctxRelatorioEmail() {
    return {
        pool, createMailTransport, baseUrl: BASE_URL,
        dicts:   { CFW500_FAULTS, CFW500_ALARMS, SSW07_ERRORS },
        limites: { CFW_MAX_FAULT_CODE, SSW_MAX_FAULT_CODE },
    };
}

// Período pedido no corpo da requisição: { week: 'YYYY-MM-DD' } no semanal,
// { month: 'YYYY-MM' } no mensal. Vazio = último período fechado.
function refDoCorpo(tipo, body) {
    if (tipo === 'mensal') {
        const m = String(body?.month || '').slice(0, 7);
        if (!m) return RE.refUltimoMesFechado();
        RB.mesDe(m);                       // valida; lança se o mês for inválido
        return m;
    }
    return body?.week ? String(body.week).slice(0, 10) : RE.refUltimaSemanaFechada();
}

// Teste: envia o relatório (no recorte do próprio usuário) só para quem pediu.
// Não registra no log, então não interfere no envio automático do período.
function rotaEnvioTeste(tipo) {
    return async (req, res) => {
        try {
            let ref;
            try { ref = refDoCorpo(tipo, req.body); }
            catch { return res.status(400).json({ error: 'Mês inválido' }); }
            const r = await RE.despachar(ctxRelatorioEmail(), { tipo, ref, apenasUserId: req.user.id });
            if (!r.grupos.length)
                return res.status(400).json({ error: `Seu usuário não tem e-mail cadastrado ou está com o relatório ${tipo} desligado.` });
            const g = r.grupos[0];
            if (g.erro === 'smtp_not_configured')
                return res.status(503).json({ error: 'SMTP não configurado no servidor (SMTP_HOST).' });
            if (g.erro) return res.status(500).json({ error: g.erro });
            res.json({ ok: true, tipo: r.tipo, semana: r.semana, periodo: r.periodo, para: g.destinatarios[0], empresa: g.empresa });
        } catch(e) { res.status(500).json({ error: e.message }); }
    };
}

// Disparo real para todos os destinatários (admin). `forcar` reenvia mesmo já registrado.
function rotaEnvioTodos(tipo) {
    return async (req, res) => {
        try {
            let ref;
            try { ref = refDoCorpo(tipo, req.body); }
            catch { return res.status(400).json({ error: 'Mês inválido' }); }
            const forcar = !!req.body?.forcar;
            const r = await RE.despachar(ctxRelatorioEmail(), { tipo, ref, forcar });
            res.json(r);
        } catch(e) { res.status(500).json({ error: e.message }); }
    };
}

app.post('/api/reports/weekly/send-test',  authMiddleware, rotaEnvioTeste('semanal'));
app.post('/api/reports/monthly/send-test', authMiddleware, rotaEnvioTeste('mensal'));
app.post('/api/reports/weekly/send',  authMiddleware, adminOnly, rotaEnvioTodos('semanal'));
app.post('/api/reports/monthly/send', authMiddleware, adminOnly, rotaEnvioTodos('mensal'));

// Configuração dos dois envios + histórico (a mesma tabela guarda os dois:
// '2026-W42' é uma semana, '2026-10' é um mês).
app.get('/api/reports/weekly/log', authMiddleware, adminOnly, async (req, res) => {
    try {
        const cfg = RE.configuracao();
        const r = await pool.query(
            `SELECT id, semana_tag, empresa, destinatarios, enviados, erro, created_at
               FROM weekly_report_log ORDER BY created_at DESC LIMIT 40`
        );
        res.json({
            config: { ativo: cfg.ativo, dia: cfg.dia, hora: cfg.hora, smtp: cfg.smtp,
                      proximaSemana: { tag: cfg.proximaSemana.tag, label: cfg.proximaSemana.label } },
            configMensal: { ...cfg.mensal, smtp: cfg.smtp },
            log: r.rows.map(x => ({
                ...x,
                tipo:    /-W\d+$/.test(x.semana_tag) ? 'semanal' : 'mensal',
                empresa: x.empresa === RE.CHAVE_TODAS ? 'Todas as empresas' : x.empresa,
            })),
        });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── GATEWAYS DR164 ───────────────────────────────────────────────────────────
app.get('/api/gateways/list', authMiddleware, async (req, res) => {
    try {
        const isAdmin = req.user.role === 'admin';
        const empresaFilter = isAdmin ? null : (req.user.empresa || '');
        const params = [];
        let where = '';
        if (empresaFilter !== null) {
            params.push(empresaFilter);
            where = `WHERE g.empresa = $1`;
        }
        const r = await pool.query(`
            SELECT g.*,
                   COUNT(m.id)::int AS slave_count,
                   g.status AS status_calc
            FROM gateways_registry g
            LEFT JOIN machines m ON m.gateway_id = g.serial_number
            ${where}
            GROUP BY g.id
            ORDER BY g.created_at DESC
        `, params);
        res.json(r.rows);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Chamado pelo tcpServer quando DR164 conecta
// ATENÇÃO: esta rota e /api/gateways/offline permanecem SEM autenticação
// porque o tcpServer.js (não revisado) depende delas. O risco é baixo
// (gateways só entram em operação após aprovação manual via "active"),
// mas o ideal é protegê-las com um token interno compartilhado com o
// tcpServer, ou trocar a chamada HTTP por uma chamada de função direta.
app.post('/api/gateways/register', async (req, res) => {
    try {
        const { serial, mac, ip } = req.body;
        if (!serial) return res.status(400).json({ error: 'serial obrigatório' });
        // Seriais válidos são apenas numéricos (ex: "02201226052900035598")
        // Bots/scanners enviam strings como "nice", "HELP", "EHLO", "OPTIONS", "HTTP"
        if (!/^\d{10,30}$/.test((serial || '').trim())) {
            console.warn(`[Gateway] Conexão rejeitada — serial inválido: "${serial}"`);
            return res.status(400).json({ error: 'serial inválido' });
        }
        const now = new Date();
        const r = await pool.query(
            `INSERT INTO gateways_registry (serial_number, mac_address, last_ip, last_seen, connected_at, status)
             VALUES ($1,$2,$3,$4,$4,'online')
             ON CONFLICT (serial_number) DO UPDATE SET
                mac_address  = CASE WHEN $2 <> '' THEN $2 ELSE gateways_registry.mac_address END,
                last_ip      = $3,
                last_seen    = $4,
                connected_at = $4,
                status       = 'online'
             RETURNING id, serial_number, active, slave_config, label`,
            [serial, mac||'', ip||'', now]
        );
        res.json(r.rows[0]);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Chamado pelo tcpServer quando DR164 desconecta
app.post('/api/gateways/offline', async (req, res) => {
    try {
        const { serial } = req.body;
        if (serial) await pool.query(`UPDATE gateways_registry SET status='offline' WHERE serial_number=$1`, [serial]);
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Aprovar / bloquear DR164
app.patch('/api/gateways/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        const { active, label, slave_config, empresa } = req.body;
        const updates = [];
        const vals    = [];
        let idx = 1;
        if (active !== undefined)        { updates.push(`active=$${idx++}`);        vals.push(Boolean(active)); }
        if (label !== undefined)         { updates.push(`label=$${idx++}`);         vals.push(label); }
        if (slave_config !== undefined)  { updates.push(`slave_config=$${idx++}`);  vals.push(JSON.stringify(slave_config)); }
        if (empresa !== undefined)       { updates.push(`empresa=$${idx++}`);       vals.push(empresa); }
        if (!updates.length) return res.status(400).json({ error: 'Nenhum campo para atualizar' });
        vals.push(parseInt(req.params.id));
        await pool.query(`UPDATE gateways_registry SET ${updates.join(',')} WHERE id=$${idx}`, vals);
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/gateways/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        await pool.query('DELETE FROM gateways_registry WHERE id=$1', [parseInt(req.params.id)]);
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── USUÁRIOS ─────────────────────────────────────────────────────────────────
// E-mail de usuário: vazio é permitido (limpa); preenchido precisa ter forma de e-mail
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function normalizarEmail(v) {
    const e = String(v ?? '').trim();
    if (e && !EMAIL_RE.test(e)) return null;   // inválido
    return e;
}

app.get('/api/users', authMiddleware, adminOnly, async (req, res) => {
    try {
        const r = await pool.query(
            `SELECT id, name, username, role, empresa, email, cpf, setor,
                    ip_mode, allowed_ip, last_login_ip, last_login_at, created_at,
                    COALESCE(recebe_relatorio, TRUE)        AS recebe_relatorio,
                    COALESCE(recebe_relatorio_mensal, TRUE) AS recebe_relatorio_mensal
             FROM users ORDER BY name`
        );
        res.json(r.rows);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// FALHA GRAVE CORRIGIDA: esta rota permitia criar usuários (inclusive admin)
// sem nenhuma autenticação — qualquer pessoa com acesso à URL do servidor
// podia criar uma conta de administrador e tomar controle do sistema.
app.post('/api/users', authMiddleware, adminOnly, async (req, res) => {
    try {
        const { name, username, password, role, empresa, ip_mode, allowed_ip, email,
                recebe_relatorio, recebe_relatorio_mensal } = req.body || {};
        if (!name || !username || !password) return res.status(400).json({ error: 'Campos obrigatórios' });
        let emailFinal = normalizarEmail(email);
        if (emailFinal === null) return res.status(400).json({ error: 'E-mail inválido' });
        // Login em formato de e-mail vira o endereço de envio quando nenhum foi informado
        if (!emailFinal && EMAIL_RE.test(String(username).trim())) emailFinal = String(username).trim();
        const hashed = await bcrypt.hash(password, 12);
        await pool.query(
            `INSERT INTO users (name, username, password, role, empresa, ip_mode, allowed_ip, email,
                                recebe_relatorio, recebe_relatorio_mensal)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            // As chaves de relatório vêm ligadas por padrão; só desligam se o
            // formulário mandar explicitamente `false`.
            [name, username, hashed, role||'operador', empresa||'', ip_mode||'none', allowed_ip||'', emailFinal,
             recebe_relatorio !== false, recebe_relatorio_mensal !== false]
        );
        res.json({ ok: true });
    } catch(e) { res.status(409).json({ error: e.message }); }
});

app.put('/api/users/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        const { name, role, empresa, password, ip_mode, allowed_ip, recebe_relatorio, recebe_relatorio_mensal, email } = req.body || {};
        const id = parseInt(req.params.id);
        if (!name) return res.status(400).json({ error: 'Nome obrigatório' });
        const mode = ip_mode || 'none';
        const ips  = (mode === 'fixed' ? (allowed_ip || '').trim() : '');
        // Ausente no body = não mexe (clientes antigos); presente = grava
        const recebe = recebe_relatorio === undefined ? null : !!recebe_relatorio;
        const recebeMensal = recebe_relatorio_mensal === undefined ? null : !!recebe_relatorio_mensal;
        let emailNovo = null;
        if (email !== undefined) {
            emailNovo = normalizarEmail(email);
            if (emailNovo === null) return res.status(400).json({ error: 'E-mail inválido' });
        }
        if (password) {
            const hashed = await bcrypt.hash(password, 12);
            await pool.query(
                `UPDATE users SET name=$1, role=$2, empresa=$3, password=$4, ip_mode=$5, allowed_ip=$6,
                        recebe_relatorio        = COALESCE($8, recebe_relatorio),
                        recebe_relatorio_mensal = COALESCE($10, recebe_relatorio_mensal),
                        email                   = COALESCE($9, email)
                  WHERE id=$7`,
                [name, role||'operador', empresa||'', hashed, mode, ips, id, recebe, emailNovo, recebeMensal]
            );
        } else {
            await pool.query(
                `UPDATE users SET name=$1, role=$2, empresa=$3, ip_mode=$4, allowed_ip=$5,
                        recebe_relatorio        = COALESCE($7, recebe_relatorio),
                        recebe_relatorio_mensal = COALESCE($9, recebe_relatorio_mensal),
                        email                   = COALESCE($8, email)
                  WHERE id=$6`,
                [name, role||'operador', empresa||'', mode, ips, id, recebe, emailNovo, recebeMensal]
            );
        }
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/users/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        // Impede o admin de excluir a própria conta e ficar trancado fora do sistema
        if (id === req.user.id) return res.status(400).json({ error: 'Você não pode excluir sua própria conta' });
        await pool.query('DELETE FROM users WHERE id=$1', [id]);
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── CONVITES DE USUÁRIO ───────────────────────────────────────────────────────

// Lista convites pendentes (não usados e não expirados)
app.get('/api/users/invites', authMiddleware, adminOnly, async (req, res) => {
    try {
        const r = await pool.query(
            `SELECT i.id, i.email, i.empresa, i.role, i.expires_at, i.created_at,
                    u.name AS invited_by_name
             FROM user_invitations i
             LEFT JOIN users u ON u.id = i.invited_by
             WHERE i.used_at IS NULL
             ORDER BY i.created_at DESC`
        );
        res.json(r.rows);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Envia convite por email
app.post('/api/users/invite', authMiddleware, adminOnly, async (req, res) => {
    try {
        const { email, empresa, role } = req.body || {};
        if (!email) return res.status(400).json({ error: 'Email obrigatório' });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            return res.status(400).json({ error: 'Email inválido' });

        // Verifica se já é usuário
        const existing = await pool.query('SELECT id FROM users WHERE username=$1', [email.toLowerCase()]);
        if (existing.rows.length) return res.status(409).json({ error: 'Este email já tem conta no sistema' });

        // Invalida convites anteriores para o mesmo email
        await pool.query('DELETE FROM user_invitations WHERE email=$1', [email.toLowerCase()]);

        const token = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48h

        await pool.query(
            `INSERT INTO user_invitations (token, email, empresa, role, invited_by, expires_at)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [token, email.toLowerCase(), empresa||'', role||'operador', req.user.id, expiresAt]
        );

        let emailSent = false;
        let emailError = null;
        if (!process.env.SMTP_HOST) {
            emailError = 'smtp_not_configured';
        } else {
            try {
                emailSent = await sendInviteEmail({ to: email, token, empresa: empresa||'', role: role||'operador' });
            } catch(emailErr) {
                emailError = emailErr.message;
                console.error('[Invite] Erro ao enviar email:', emailErr.message);
            }
        }

        res.json({
            ok: true,
            emailSent,
            emailError,
            link: `${BASE_URL}/convite/${token}`,
        });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Reenvia convite — gera novo token e estende validade 48h
app.post('/api/users/invites/:id/resend', authMiddleware, adminOnly, async (req, res) => {
    try {
        const inv = await pool.query(
            'SELECT * FROM user_invitations WHERE id=$1 AND used_at IS NULL',
            [parseInt(req.params.id)]
        );
        if (!inv.rows.length) return res.status(404).json({ error: 'Convite não encontrado ou já utilizado' });

        const { email, empresa, role } = inv.rows[0];
        const token     = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

        await pool.query(
            'UPDATE user_invitations SET token=$1, expires_at=$2 WHERE id=$3',
            [token, expiresAt, parseInt(req.params.id)]
        );

        let emailSent = false;
        let emailError = null;
        if (!process.env.SMTP_HOST) {
            emailError = 'smtp_not_configured';
        } else {
            try {
                emailSent = await sendInviteEmail({ to: email, token, empresa, role });
            } catch(emailErr) {
                emailError = emailErr.message;
                console.error('[Invite] Erro ao reenviar email:', emailErr.message);
            }
        }

        res.json({ ok: true, emailSent, emailError, link: `${BASE_URL}/convite/${token}` });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Cancela convite
app.delete('/api/users/invites/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        await pool.query('DELETE FROM user_invitations WHERE id=$1', [parseInt(req.params.id)]);
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Consulta convite (público — sem auth)
app.get('/api/invite/:token', async (req, res) => {
    try {
        const r = await pool.query(
            `SELECT id, email, empresa, role, expires_at, used_at
             FROM user_invitations WHERE token=$1`,
            [req.params.token]
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Convite não encontrado' });
        const inv = r.rows[0];
        if (inv.used_at)      return res.status(410).json({ error: 'Este convite já foi utilizado' });
        if (new Date(inv.expires_at) < new Date())
            return res.status(410).json({ error: 'Este convite expirou' });
        res.json({ email: inv.email, empresa: inv.empresa, role: inv.role });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Completa cadastro (público — sem auth)
app.post('/api/invite/:token/complete', async (req, res) => {
    try {
        const { name, cpf, setor, password } = req.body || {};
        if (!name || !password) return res.status(400).json({ error: 'Nome e senha são obrigatórios' });
        if (password.length < 6)  return res.status(400).json({ error: 'Senha deve ter no mínimo 6 caracteres' });

        const r = await pool.query(
            `SELECT id, email, empresa, role, expires_at, used_at
             FROM user_invitations WHERE token=$1`,
            [req.params.token]
        );
        if (!r.rows.length) return res.status(404).json({ error: 'Convite não encontrado' });
        const inv = r.rows[0];
        if (inv.used_at)      return res.status(410).json({ error: 'Este convite já foi utilizado' });
        if (new Date(inv.expires_at) < new Date())
            return res.status(410).json({ error: 'Este convite expirou' });

        const hashed = await bcrypt.hash(password, 12);
        // Username = email (lowercase), com fallback numérico se já existir
        const username = inv.email.toLowerCase();

        try {
            await pool.query(
                `INSERT INTO users (name, username, password, role, empresa, email, cpf, setor)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
                [name.trim(), username, hashed, inv.role, inv.empresa,
                 inv.email, (cpf||'').trim(), (setor||'').trim()]
            );
        } catch(dupErr) {
            if (dupErr.code === '23505')
                return res.status(409).json({ error: 'Este email já tem conta no sistema' });
            throw dupErr;
        }

        await pool.query(
            'UPDATE user_invitations SET used_at=NOW() WHERE id=$1',
            [inv.id]
        );
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── TELEGRAM CHATS ───────────────────────────────────────────────────────────
app.get('/api/telegram/chats', authMiddleware, adminOnly, async (req, res) => {
    try {
        const r = await pool.query('SELECT * FROM telegram_chats ORDER BY empresa');
        res.json(r.rows);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/telegram/chats', authMiddleware, adminOnly, async (req, res) => {
    try {
        const { empresa, chat_id } = req.body || {};
        if (!empresa || !chat_id) return res.status(400).json({ error: 'empresa e chat_id obrigatórios' });
        await pool.query('INSERT INTO telegram_chats (empresa, chat_id) VALUES ($1,$2)', [empresa, chat_id]);
        await loadTelegramChats();
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/telegram/chats/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        const { empresa, chat_id, active } = req.body || {};
        await pool.query(
            'UPDATE telegram_chats SET empresa=$1, chat_id=$2, active=$3 WHERE id=$4',
            [empresa, chat_id, active !== false, parseInt(req.params.id)]
        );
        await loadTelegramChats();
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/telegram/chats/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        await pool.query('DELETE FROM telegram_chats WHERE id=$1', [parseInt(req.params.id)]);
        await loadTelegramChats();
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/telegram/test/:id', authMiddleware, adminOnly, async (req, res) => {
    try {
        if (!process.env.TELEGRAM_BOT_TOKEN) return res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN não configurado no servidor' });
        const r = await pool.query('SELECT * FROM telegram_chats WHERE id=$1', [parseInt(req.params.id)]);
        if (!r.rows.length) return res.status(404).json({ error: 'Configuração não encontrada' });
        const { chat_id, empresa } = r.rows[0];
        const now = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
        const msg = `✅ <b>Teste de Notificação — EletroVOG</b>\n\nNotificações para <b>${empresa}</b> estão funcionando corretamente.\n⏰ ${now}`;
        await sendTelegramAlert(chat_id, msg);
        res.json({ ok: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── LOGS ─────────────────────────────────────────────────────────────────────
// SEGURANÇA: logs internos só para admin (podem conter nomes de máquinas,
// empresas, IPs de gateways e mensagens de erro do banco)
app.get('/api/logs', authMiddleware, adminOnly, (req, res) => {
    const limit = Math.min(parseInt(req.query.limit || 200), MAX_LOG);
    let logs = logBuf.slice(-limit);
    if (req.query.level) logs = logs.filter(l => l.level === req.query.level.toUpperCase());
    res.json(logs);
});

app.get('/health', (_req, res) => res.json({ ok: true, ts: new Date().toISOString() }));

// ── STATUS EM TEMPO REAL ──────────────────────────────────────────────────────
app.get('/api/status', authMiddleware, (req, res) => {
    const isAdmin = req.user.role === 'admin';
    const empresaFilter = isAdmin ? (req.query.empresa || null) : (req.user.empresa || '');
    const out = {};
    for (const [loraId, s] of Object.entries(estadoGlobal)) {
        if (empresaFilter !== null && s.empresa !== empresaFilter) continue;
        out[loraId] = {
            ...s.telemetria_atual,
            name:              s.name,
            device_type:       s.device_type,
            last_seen:         s.last_seen,
            kwh_acumulado:     parseFloat((s.kwh_acumulado || 0).toFixed(4)),
            horimetro_horas:   Math.floor((s.runtime_seconds || 0) / 3600),
            horimetro_minutos: Math.floor(((s.runtime_seconds || 0) % 3600) / 60),
        };
    }
    res.json(out);
});

// Lista de empresas cadastradas (apenas admin)
app.get('/api/empresas', authMiddleware, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Acesso negado' });
    try {
        const r = await pool.query(`
            SELECT DISTINCT empresa FROM (
                SELECT empresa FROM machines WHERE empresa != ''
                UNION
                SELECT empresa FROM users WHERE empresa != '' AND role != 'admin'
                UNION
                SELECT empresa FROM gateways_registry WHERE empresa != ''
            ) t ORDER BY empresa
        `);
        res.json(r.rows.map(r => r.empresa));
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── EXPORT EXCEL ─────────────────────────────────────────────────────────────
// Paleta baseada no layout de referência EletroVOG
const XL = {
    navy:  'FF1E3A5F',   // azul-marinho primário (bg headers + texto de dados)
    white: 'FFFFFFFF',
    row1:  'FFFFFFFF',   // linha par — branco
    row2:  'FFDCE6F1',   // linha ímpar — azul bem claro (igual ao referência)
    totBg: 'FF1E3A5F',   // linha de totais
    typeColor: {
        start:       'FF16A34A',
        stop:        'FF6B7280',
        speed:       'FF2563EB',
        fault:       'FFDC2626',
        fault_active:'FFDC2626',
        fault_clear: 'FF16A34A',
        alarm_active:'FFD97706',
        alarm_clear: 'FF16A34A',
        temp:        'FFD97706',
    },
    typeLabel: {
        start:'Operando', stop:'Parou', speed:'Velocidade',
        fault:'Falha', fault_active:'Falha Ativa',
        fault_clear:'Falha Resolvida',
        alarm_active:'Alarme', alarm_clear:'Alarme Resolvido',
        temp:'Temperatura Alta',
    },
};

app.get('/api/reports/export/:machineId', authMiddleware, async (req, res) => {
    try {
        const machineId = parseInt(req.params.machineId);

        const mRow = await pool.query(
            'SELECT id, name, device_type, empresa, custo_kwh FROM machines WHERE id=$1', [machineId]
        );
        if (!mRow.rows.length) return res.status(404).json({ error: 'Equipamento não encontrado' });
        const machine = mRow.rows[0];
        if (req.user.role !== 'admin' && machine.empresa !== req.user.empresa)
            return res.status(403).json({ error: 'Acesso negado' });

        const { from, to } = req.query;
        let dtFrom = from ? new Date(from) : new Date(Date.now() - 7*24*3600*1000);
        let dtTo   = to   ? new Date(to)   : new Date();
        if (to) dtTo.setHours(23, 59, 59, 999);

        const pad  = (n) => String(n).padStart(2, '0');
        const fmtD = (d) => { const dt = new Date(d); return `${pad(dt.getDate())}/${pad(dt.getMonth()+1)}/${dt.getFullYear()}`; };
        // Usa o mesmo formatador do relatorio semanal: fixa America/Sao_Paulo
        // em vez do fuso do processo, senao os dois relatorios discordariam
        // caso o container suba em UTC.
        const fmtDT= (d) => RB.fmtDataHora(d);
        const fmtH = (s) => { s = parseInt(s)||0; return `${Math.floor(s/3600)}h ${pad(Math.floor((s%3600)/60))}m`; };

        const isCFW = (machine.device_type || 'CFW500').toUpperCase().startsWith('CFW');

        // ── Eventos (mesma lógica do /api/reports/events) ────────────────────
        const telRows = await pool.query(
            `SELECT data, created_at FROM telemetry
             WHERE machine_id=$1 AND created_at BETWEEN $2 AND $3
             ORDER BY created_at ASC`,
            [machineId, dtFrom, dtTo]
        );

        // Antes havia aqui uma segunda cópia da extração de eventos, que com o
        // tempo divergiu da tela: ela não emitia fault_active vindo de P049/P020,
        // então o Excel mostrava menos falhas que o Histórico de Eventos.
        // Agora os dois caminhos usam a mesma função.
        const events = RB.construirEventos(telRows.rows, isCFW, {
            maxFaultCode: isCFW ? CFW_MAX_FAULT_CODE : SSW_MAX_FAULT_CODE,
        });
        events.reverse();

        // ── Consumo diário ────────────────────────────────────────────────────
        const enRows = await pool.query(
            `SELECT ds.data_ref, SUM(ds.runtime_seconds) AS runtime,
                    SUM(ds.kwh_total) AS kwh, SUM(ds.kwh_total*m.custo_kwh) AS custo_reais
             FROM daily_stats ds JOIN machines m ON m.id=ds.machine_id
             WHERE ds.machine_id=$1 AND ds.data_ref>=$2::DATE AND ds.data_ref<=$3::DATE
             GROUP BY ds.data_ref ORDER BY ds.data_ref DESC`,
            [machineId, dtFrom.toISOString().slice(0,10), dtTo.toISOString().slice(0,10)]
        );
        const totKwh   = enRows.rows.reduce((s,r)=>s+parseFloat(r.kwh||0),0);
        const totCusto = enRows.rows.reduce((s,r)=>s+parseFloat(r.custo_reais||0),0);
        const totHoras = enRows.rows.reduce((s,r)=>s+parseInt(r.runtime||0),0);

        // ── ExcelJS Workbook ─────────────────────────────────────────────────
        // Mesmo padrão do telemetria-industrial (buffer + ext pixels fixos)
        const wb = new ExcelJS.Workbook();
        wb.creator = 'EletroVOG Telemetria';
        wb.created = new Date();

        // Logo como buffer — ext:{width,height} garante tamanho correto
        const logoCandidates = [
            { file: path.join(__dirname, 'frontend', 'logo.jpg'), ext:'jpeg' },
            { file: path.join(__dirname, 'frontend', 'logo.png'), ext:'png'  },
            { file: path.join(__dirname, 'frontend', 'public', 'logo.jpg'), ext:'jpeg' },
            { file: path.join(__dirname, 'frontend', 'public', 'logo.png'), ext:'png'  },
        ];
        const logoEntry = logoCandidates.find(c => fs.existsSync(c.file));
        const logoBuf   = logoEntry ? fs.readFileSync(logoEntry.file) : null;
        const logoExt   = logoEntry?.ext || 'jpeg';

        const BRANCO   = 'FFFFFF';
        const AZ_CLARO = 'DCE6F1';
        const NAVY     = '1E3A5F';

        // Cria aba com cabeçalho padrão EletroVOG (idêntico ao telemetria-industrial)
        function criarAba(nomeAba, cols, titulo, periodoStr) {
            const ws    = wb.addWorksheet(nomeAba, { views:[{showGridLines:false}] });
            const nCol  = cols.length;
            const lastC = String.fromCharCode(64 + nCol);

            // R1 (h=115): título em B1:lastCol (logo entra depois)
            ws.getRow(1).height = 115;
            ws.mergeCells('B1:' + lastC + '1');
            ws.getCell('B1').value     = titulo;
            ws.getCell('B1').font      = { bold:true, size:18, color:{argb:'FF' + NAVY} };
            ws.getCell('B1').alignment = { horizontal:'center', vertical:'middle' };

            // R2 (h=6): espaçador
            ws.getRow(2).height = 6;

            // R3 (h=22): faixa de período
            ws.getRow(3).height = 22;
            ws.mergeCells('A3:' + lastC + '3');
            ws.getCell('A3').value     = 'Período: ' + periodoStr;
            ws.getCell('A3').fill      = { type:'pattern', pattern:'solid', fgColor:{argb:'FF' + NAVY} };
            ws.getCell('A3').font      = { bold:true, size:11, color:{argb:'FF' + BRANCO} };
            ws.getCell('A3').alignment = { horizontal:'left', vertical:'middle', indent:1 };

            // R4 (h=6): espaçador
            ws.getRow(4).height = 6;

            // R5 (h=22): cabeçalhos das colunas
            ws.getRow(5).height = 22;
            cols.forEach((col, i) => {
                const cell = ws.getCell(5, i + 1);
                cell.value     = col.header;
                cell.fill      = { type:'pattern', pattern:'solid', fgColor:{argb:'FF' + NAVY} };
                cell.font      = { bold:true, size:11, color:{argb:'FF' + BRANCO} };
                cell.alignment = { horizontal:'center', vertical:'middle' };
                const b = { style:'thin', color:{argb:'FF' + BRANCO} };
                cell.border = { top:b, bottom:b, left:b, right:b };
                ws.getColumn(i + 1).width = col.width;
            });

            // Logo: 400×150px fixos; col A respeita a definição (mín 54)
            ws.getRow(1).height   = 115;
            ws.getColumn(1).width = Math.max(54, cols[0].width);
            if (logoBuf) {
                const imgId = wb.addImage({ buffer: logoBuf, extension: logoExt });
                ws.addImage(imgId, {
                    tl: { col:0, row:0, nativeColOff:0, nativeRowOff:0 },
                    ext: { width:400, height:150 },
                    editAs: 'oneCell',
                });
            }

            return ws;
        }

        // Célula de dado padrão
        function dCell(cell, bg, fg, align, bold) {
            cell.fill      = { type:'pattern', pattern:'solid', fgColor:{argb:'FF' + bg} };
            cell.font      = { size:11, color:{argb:'FF' + (fg || NAVY)}, bold:!!bold };
            cell.alignment = { horizontal:align || 'left', vertical:'middle' };
            const b = { style:'thin', color:{argb:'FFB8CCE4'} };
            cell.border = { top:b, bottom:b, left:b, right:b };
        }

        // Célula de totais
        function tCell(cell, val, align) {
            cell.value     = val;
            cell.font      = { bold:true, size:11, color:{argb:'FF' + BRANCO} };
            cell.fill      = { type:'pattern', pattern:'solid', fgColor:{argb:'FF' + NAVY} };
            cell.alignment = { horizontal:align || 'center', vertical:'middle' };
            const b = { style:'thin', color:{argb:'FF' + BRANCO} };
            cell.border = { top:b, bottom:b, left:b, right:b };
        }

        const period = `${fmtD(dtFrom)} → ${fmtD(dtTo)}`;

        // ═══ ABA 0: RESUMO ═══════════════════════════════════════════════════
        const nFalhas  = events.filter(e => e.type === 'fault').length;
        const nEventos = events.length;
        const resumoLinhas = [
            { metrica:'Equipamento',      valor: machine.name },
            { metrica:'Modelo',           valor: machine.device_type || 'CFW500' },
            { metrica:'Período',          valor: period },
            { metrica:'Horímetro',        valor: fmtH(totHoras) },
            { metrica:'Consumo (kWh)',     valor: `${totKwh.toFixed(2)} kWh` },
            { metrica:'Custo estimado',   valor: `R$ ${totCusto.toFixed(2)}` },
            { metrica:'Total de eventos', valor: nEventos },
            { metrica:'Falhas registradas', valor: nFalhas },
        ];
        const resumoCols = [
            { header:'Métrica', width:61 },
            { header:'Valor',   width:66 },
        ];
        const wsRes = criarAba('Resumo', resumoCols,
            `Relatório de Telemetria — ${machine.name}`, period);
        resumoLinhas.forEach((item, i) => {
            const row = wsRes.getRow(6 + i); row.height = 22;
            const bg  = i % 2 === 0 ? BRANCO : AZ_CLARO;
            dCell(row.getCell(1), bg, NAVY, 'left',  true);  row.getCell(1).value = item.metrica;
            dCell(row.getCell(2), bg, NAVY, 'left');          row.getCell(2).value = item.valor;
        });

        // ═══ ABA 1: EVENTOS ══════════════════════════════════════════════════
        // CFW500: 4 parâmetros de falha (P051-P054); SSW07: apenas corrente e temperatura
        const evCols = isCFW ? [
            { header:'Data / Hora',        width:30 },
            { header:'Tipo',               width:18 },
            { header:'Descrição / Código', width:26 },
            { header:'Corrente (A)',        width:13 },
            { header:'Barram. CC (V)',      width:14 },
            { header:'Freq. (Hz)',          width:13 },
            { header:'Temp. (°C)',          width:13 },
        ] : [
            { header:'Data / Hora',        width:30 },
            { header:'Tipo',               width:18 },
            { header:'Descrição / Código', width:30 },
            { header:'Corrente (A)',        width:15 },
            { header:'Temp. (°C)',          width:15 },
        ];

        const wsEv = criarAba('Eventos', evCols,
            `Relatório de Telemetria — ${machine.name}`, period);

        if (events.length === 0) {
            wsEv.mergeCells(6, 1, 6, evCols.length);
            const c = wsEv.getCell(6, 1);
            c.value     = 'Nenhum evento no período selecionado.';
            c.alignment = { horizontal:'center', vertical:'middle' };
            c.font      = { italic:true, color:{argb:'FF888888'}, size:11 };
        } else {
            events.forEach((ev, i) => {
                const typeColor = XL.typeColor[ev.type] || NAVY;
                const typeLabel = XL.typeLabel[ev.type] || ev.type;
                const bg  = i % 2 === 0 ? BRANCO : AZ_CLARO;
                const row = wsEv.getRow(6 + i); row.height = 18;

                dCell(row.getCell(1), bg, NAVY, 'left');
                row.getCell(1).value = fmtDT(ev.time);

                dCell(row.getCell(2), bg, typeColor, 'center', true);
                row.getCell(2).value = typeLabel;

                const isFault = ev.type === 'fault' || ev.type === 'fault_active';
                dCell(row.getCell(3), bg, isFault ? 'DC2626' : NAVY, 'left', isFault);
                // Appends description if val is a known fault/alarm/error code
                const valDesc = (() => {
                    const m = /^([FAE])0*(\d+)$/.exec(ev.val);
                    if (!m) return null;
                    const n = parseInt(m[2]);
                    if (m[1] === 'F') return CFW500_FAULTS[n];
                    if (m[1] === 'A') return CFW500_ALARMS[n];
                    if (m[1] === 'E') return SSW07_ERRORS[n];
                    return null;
                })();
                row.getCell(3).value = valDesc ? `${ev.val} — ${valDesc}` : ev.val;

                // Colunas de detalhe diferem por modelo
                const detailCols = isCFW ? [
                    ev.detail?.current_a != null ? `${parseFloat(ev.detail.current_a).toFixed(1)}` : '—',
                    ev.detail?.dc_v      != null ? `${ev.detail.dc_v}` : '—',
                    ev.detail?.freq_hz   != null ? `${parseFloat(ev.detail.freq_hz).toFixed(1)}` : '—',
                    ev.detail?.temp_c    != null ? `${ev.detail.temp_c}` : '—',
                ] : [
                    ev.detail?.current_a != null ? `${parseFloat(ev.detail.current_a).toFixed(1)}` : '—',
                    ev.detail?.temp_c    != null ? `${ev.detail.temp_c}` : '—',
                ];

                detailCols.forEach((v, ci) => {
                    dCell(row.getCell(4 + ci), bg, NAVY, 'center');
                    row.getCell(4 + ci).value = v;
                });
            });
        }

        // ═══ ABA 2: CONSUMO DIÁRIO ═══════════════════════════════════════════
        const enCols = [
            { header:'Data',           width:30 },
            { header:'Tempo Ligado',   width:18 },
            { header:'Consumo (kWh)',  width:16 },
            { header:'Custo (R$)',     width:16 },
        ];
        const wsEn = criarAba('Consumo Diário', enCols,
            `Relatório de Consumo — ${machine.name}`, period);

        if (enRows.rows.length === 0) {
            wsEn.mergeCells(6, 1, 6, enCols.length);
            const c = wsEn.getCell(6, 1);
            c.value     = 'Nenhum dado de consumo no período.';
            c.alignment = { horizontal:'center', vertical:'middle' };
            c.font      = { italic:true, color:{argb:'FF888888'}, size:11 };
        } else {
            enRows.rows.forEach((r, i) => {
                const row = wsEn.getRow(6 + i); row.height = 18;
                const bg  = i % 2 === 0 ? BRANCO : AZ_CLARO;
                [
                    { v: fmtD(r.data_ref),                        a:'left'   },
                    { v: fmtH(parseInt(r.runtime||0)),            a:'center' },
                    { v: parseFloat(r.kwh||0).toFixed(2),         a:'center' },
                    { v: parseFloat(r.custo_reais||0).toFixed(2), a:'center' },
                ].forEach(({v, a}, ci) => {
                    dCell(wsEn.getRow(6+i).getCell(ci+1), bg, NAVY, a);
                    wsEn.getRow(6+i).getCell(ci+1).value = v;
                });
            });
            const totR = wsEn.getRow(6 + enRows.rows.length); totR.height = 22;
            [
                { v:'TOTAL',             a:'center' },
                { v:fmtH(totHoras),      a:'center' },
                { v:totKwh.toFixed(2),   a:'center' },
                { v:totCusto.toFixed(2), a:'center' },
            ].forEach(({v, a}, ci) => tCell(totR.getCell(ci+1), v, a));
        }

        // ── Resposta ──────────────────────────────────────────────────────────
        const safeName = machine.name.normalize('NFD')
            .replace(/[̀-ͯ]/g,'')
            .replace(/[^a-zA-Z0-9 _-]/g,'').trim().replace(/\s+/g,'_');
        const dateTag  = new Date().toISOString().slice(0,10).replace(/-/g,'');
        const filename = `Relatorio_${safeName}_${dateTag}.xlsx`;

        res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition',`attachment; filename="${filename}"`);
        await wb.xlsx.write(res);
        res.end();
    } catch(e) {
        logPush('ERROR', `[Export] ${e.message}`);
        if (!res.headersSent) res.status(500).json({ error: e.message });
    }
});

// Grupos e Setores distintos (para autocomplete nos formulários)
app.get('/api/grupos', authMiddleware, async (req, res) => {
    try {
        const isAdmin = req.user.role === 'admin';
        const emp = isAdmin ? (req.query.empresa || null) : (req.user.empresa || null);
        const params = [];
        let where = `WHERE grupo IS NOT NULL AND grupo != ''`;
        if (emp) { params.push(emp); where += ` AND empresa = $1`; }
        const r = await pool.query(`SELECT DISTINCT grupo FROM machines ${where} ORDER BY grupo`, params);
        res.json(r.rows.map(r => r.grupo));
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/setores', authMiddleware, async (req, res) => {
    try {
        const isAdmin = req.user.role === 'admin';
        const emp = isAdmin ? (req.query.empresa || null) : (req.user.empresa || null);
        const params = [];
        let where = `WHERE sector IS NOT NULL AND sector != ''`;
        if (emp) { params.push(emp); where += ` AND empresa = $1`; }
        const r = await pool.query(`SELECT DISTINCT sector FROM machines ${where} ORDER BY sector`, params);
        res.json(r.rows.map(r => r.sector));
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── MANUTENÇÃO (super-admin) ──────────────────────────────────────────────────

// Preview: quantos registros seriam apagados (telemetry + daily_stats)
app.get('/api/admin/telemetry/count', authMiddleware, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Acesso negado' });
    try {
        const { machine_id, older_than_days } = req.query;
        const params = [];
        const tConds = [];  // telemetry conditions
        const dConds = [];  // daily_stats conditions
        if (machine_id) {
            params.push(parseInt(machine_id));
            tConds.push(`machine_id = $${params.length}`);
            dConds.push(`machine_id = $${params.length}`);
        }
        if (older_than_days) {
            params.push(parseInt(older_than_days));
            tConds.push(`created_at < NOW() - ($${params.length} * INTERVAL '1 day')`);
            dConds.push(`data_ref < CURRENT_DATE - ($${params.length} * INTERVAL '1 day')`);
        }
        const tWhere = tConds.length ? `WHERE ${tConds.join(' AND ')}` : '';
        const dWhere = dConds.length ? `WHERE ${dConds.join(' AND ')}` : '';
        const [rT, rD] = await Promise.all([
            pool.query(`SELECT COUNT(*) AS total FROM telemetry ${tWhere}`, params),
            pool.query(`SELECT COUNT(*) AS total FROM daily_stats ${dWhere}`, params),
        ]);
        res.json({
            total:      parseInt(rT.rows[0].total) + parseInt(rD.rows[0].total),
            telemetry:  parseInt(rT.rows[0].total),
            daily_stats: parseInt(rD.rows[0].total),
        });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Purge efetivo — apaga telemetry + daily_stats
app.delete('/api/admin/telemetry', authMiddleware, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Acesso negado' });
    try {
        const { machine_id, older_than_days } = req.query;
        const params = [];
        const tConds = [];
        const dConds = [];
        if (machine_id) {
            params.push(parseInt(machine_id));
            tConds.push(`machine_id = $${params.length}`);
            dConds.push(`machine_id = $${params.length}`);
        }
        if (older_than_days) {
            params.push(parseInt(older_than_days));
            tConds.push(`created_at < NOW() - ($${params.length} * INTERVAL '1 day')`);
            dConds.push(`data_ref < CURRENT_DATE - ($${params.length} * INTERVAL '1 day')`);
        }
        const tWhere = tConds.length ? `WHERE ${tConds.join(' AND ')}` : '';
        const dWhere = dConds.length ? `WHERE ${dConds.join(' AND ')}` : '';
        const [rT, rD] = await Promise.all([
            pool.query(`DELETE FROM telemetry ${tWhere}`, params),
            pool.query(`DELETE FROM daily_stats ${dWhere}`, params),
        ]);
        const deleted = rT.rowCount + rD.rowCount;
        // BUG CORRIGIDO: req.user.email não existe no token (que tem apenas
        // id, role e empresa) — o log gravava "por undefined"
        logPush('WARN', `[Admin] Purge: ${rT.rowCount} telemetry + ${rD.rowCount} daily_stats deletados pelo usuário id=${req.user.id}`);
        res.json({ deleted, telemetry: rT.rowCount, daily_stats: rD.rowCount });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── SPA FALLBACK ─────────────────────────────────────────────────────────────
// Deve ficar DEPOIS de todas as rotas de API para não interceptá-las.
app.get('*', (_req, res) => {
    res.set(NO_CACHE).sendFile(path.join(__dirname, 'frontend', 'dist', 'index.html'));
});

// ── INICIALIZAÇÃO ─────────────────────────────────────────────────────────────
async function iniciar() {
    try {
        console.log('[DEBUG] --- INICIANDO NOVO SERVIDOR (V4) ---');
        try {
            const fs = require('fs');
            const distPath = path.join(__dirname, 'frontend', 'dist');
            const files = fs.readdirSync(distPath);
            console.log('[DEBUG] Arquivos em frontend/dist:', files);
        } catch(err) {
            console.log('[DEBUG] ERRO ao ler frontend/dist:', err.message);
        }

        mqtt.connect();

        // Testa conexão com PostgreSQL
        await pool.query('SELECT 1');
        console.log('[DB] PostgreSQL conectado');

        await inicializarBanco();
        await carregarMemoria();
        await loadTelegramChats();

        // Ambiente de demonstração (equipamentos simulados) — ver demoSimulator.js
        await demo.start({ pool, bcrypt, estadoGlobal, processarTelemetria, carregarMemoria });

        // Limpeza automática de telemetria antiga: primeira execução 2 min
        // após subir (para não competir com a inicialização), depois 1x/dia
        setTimeout(limpezaAutomatica, 2 * 60 * 1000);
        setInterval(limpezaAutomatica, CLEANUP_INTERVAL_MS);

        // Relatórios semanal e mensal por e-mail: verifica a cada 10 min se é
        // dia/hora de enviar (WEEKLY_REPORT_* e MONTHLY_REPORT_*). O log no
        // banco impede duplicidade.
        setTimeout(() => RE.verificarAgendamento(ctxRelatorioEmail()), 3 * 60 * 1000);
        setInterval(() => RE.verificarAgendamento(ctxRelatorioEmail()), 10 * 60 * 1000);
        if (RE.configuracao().ativo) {
            console.log(`[RelatorioEmail] envio automático ligado — dia ${RE.configuracao().dia} (0=dom) a partir das ${RE.configuracao().hora}h`);
        }
        if (RE.configuracao().mensal.ativo) {
            const cm = RE.configuracao().mensal;
            console.log(`[RelatorioEmail] envio mensal ligado — dia ${cm.dia} de cada mês a partir das ${cm.hora}h`);
        }

        // Inicia servidor TCP para DR164s
        const tcpSrv = createTcpServer({
            port:           TCP_PORT,
            pool,
            estadoGlobal,
            processarTelemetria,
            carregarMemoria,
        });

        // Inicia servidor HTTP
        const httpSrv = app.listen(HTTP_PORT, '0.0.0.0', () => {
            console.log(`[HTTP] Dashboard na porta ${HTTP_PORT}`);
        });

        // ── GRACEFUL SHUTDOWN (Mata conexões ativas imediatamente) ──
        const sockets = new Set();
        const addSocket = s => { sockets.add(s); s.once('close', () => sockets.delete(s)); };
        tcpSrv.on('connection', addSocket);
        httpSrv.on('connection', addSocket);

        const shutdown = () => {
            console.log('\n[SISTEMA] Recebido sinal de parada. Encerrando sessões TCP...');
            demo.stop();
            shutdownAll();                       // aborta todas as sessões Modbus
            for (const s of sockets) s.destroy();
            tcpSrv.close();
            httpSrv.close(() => {
                pool.end();
                process.exit(0);
            });
            setTimeout(() => process.exit(0), 5000); // força saída em 5s se httpSrv travar
        };
        process.on('SIGTERM', shutdown);
        process.on('SIGINT', shutdown);

    } catch(e) {
        console.error('[FATAL] Falha na inicialização:', e.message);
        process.exit(1);
    }
}

iniciar();

process.on('uncaughtException',  e => console.error('[FATAL]', e.message));
process.on('unhandledRejection', e => console.error('[FATAL]', e));