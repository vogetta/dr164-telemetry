'use strict';

/**
 * Envio dos relatórios consolidados por e-mail (PDF + Excel anexos):
 * o SEMANAL (semana seg→dom que fechou) e o MENSAL (mês que fechou).
 *
 * Regras (valem para os dois):
 *   • cada usuário com e-mail e a chave do relatório ligada recebe o relatório
 *     da PRÓPRIA empresa — o mesmo recorte que ele vê na tela. Admins recebem
 *     o consolidado de todas as empresas. As chaves são separadas por usuário:
 *     recebe_relatorio (semanal) e recebe_relatorio_mensal (mensal).
 *   • os arquivos são gerados uma vez por empresa e reaproveitados para todos
 *     os destinatários dela; o e-mail em si é individual (sem lista em CC).
 *   • weekly_report_log (UNIQUE período × empresa) impede reenvio do mesmo
 *     período, inclusive após restart do container. `forcar` ignora o log.
 *     A tabela serve aos dois tipos: a semana grava '2026-W42' e o mês
 *     '2026-10', formatos que nunca coincidem.
 *
 * Agendamento (fuso de São Paulo):
 *   • semanal: toda WEEKLY_REPORT_DAY (1 = segunda) a partir de
 *     WEEKLY_REPORT_HOUR. Só roda com WEEKLY_REPORT_EMAIL=1.
 *   • mensal: no dia MONTHLY_REPORT_DAY (padrão 1) a partir de
 *     MONTHLY_REPORT_HOUR, para o mês anterior. MONTHLY_REPORT_EMAIL liga (1)
 *     ou desliga (0); sem a variável, acompanha o WEEKLY_REPORT_EMAIL.
 */

const RB = require('./reportBuilder');
const { gerarXlsxRelatorio } = require('./reportXlsx');
const { gerarPdfRelatorio }  = require('./reportPdf');

const ATIVO = () => process.env.WEEKLY_REPORT_EMAIL === '1';
const DIA   = () => parseInt(process.env.WEEKLY_REPORT_DAY  || '1');   // 0=dom … 6=sáb
const HORA  = () => parseInt(process.env.WEEKLY_REPORT_HOUR || '7');

// Mensal: sem MONTHLY_REPORT_EMAIL definido, segue a chave do semanal — quem
// já tem o envio automático ligado passa a receber o mensal sem mexer em nada.
const ATIVO_MES = () => {
    const v = process.env.MONTHLY_REPORT_EMAIL;
    return (v === undefined || v === '') ? ATIVO() : v === '1';
};
// Dia do mês limitado a 1…28 para existir em todos os meses (fevereiro)
const DIA_MES  = () => Math.min(28, Math.max(1, parseInt(process.env.MONTHLY_REPORT_DAY || '1') || 1));
const HORA_MES = () => {
    const h = parseInt(process.env.MONTHLY_REPORT_HOUR || process.env.WEEKLY_REPORT_HOUR || '7');
    return isNaN(h) ? 7 : h;
};
// Se o servidor estiver fora do ar no dia do envio, ainda tenta nos 2 dias
// seguintes. Não vai além disso de propósito: uma empresa cadastrada no meio
// do mês não deve receber, do nada, o relatório de um mês em que nem existia.
const JANELA_MES_DIAS = 2;

// Chave usada no log para o relatório consolidado (admins)
const CHAVE_TODAS = '*';

// Após uma falha (SMTP fora, etc.) espera 1h antes de tentar de novo,
// senão o agendador bateria no servidor de e-mail a cada 10 min o dia todo.
// Um relógio por tipo: falha no mensal não segura o semanal, e vice-versa.
const BACKOFF_FALHA_MS = 60 * 60 * 1000;
const ultimaFalhaMs = { semanal: 0, mensal: 0 };

function log(nivel, msg) {
    const fn = nivel === 'ERROR' ? console.error : nivel === 'WARN' ? console.warn : console.log;
    fn(`[RelatorioEmail] ${msg}`);
}

// ── Relógio de São Paulo ─────────────────────────────────────────────────────

function agoraSP() {
    const partes = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Sao_Paulo', weekday: 'short', day: 'numeric', hour: 'numeric', hour12: false,
    }).formatToParts(new Date());
    const wd   = partes.find(p => p.type === 'weekday').value;
    const hora = parseInt(partes.find(p => p.type === 'hour').value) % 24;
    const diaMes = parseInt(partes.find(p => p.type === 'day').value);
    return { dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd), hora, diaMes };
}

// 'YYYY-MM-DD' de um dia dentro da última semana já encerrada (hoje − 7 dias).
// Numa segunda, é a segunda passada; num domingo, o domingo passado — em
// qualquer caso, semanaDe() devolve a semana seg→dom que acabou.
function refUltimaSemanaFechada() {
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const d = new Date(hoje + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() - 7);
    return d.toISOString().slice(0, 10);
}

// 'YYYY-MM-DD' de um dia dentro do último mês já encerrado (o último dia dele)
function refUltimoMesFechado() {
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const d = new Date(hoje.slice(0, 8) + '01T12:00:00Z');
    d.setUTCDate(0);
    return d.toISOString().slice(0, 10);
}

// Período pedido (ou, sem `ref`, o último fechado) para cada tipo de relatório
function periodoDe(tipo, ref) {
    return tipo === 'mensal'
        ? RB.mesDe(ref || refUltimoMesFechado())
        : RB.semanaDe(ref || refUltimaSemanaFechada());
}

function configuracao() {
    const proxMes = RB.mesDe(refUltimoMesFechado());
    return {
        ativo:  ATIVO(),
        dia:    DIA(),
        hora:   HORA(),
        smtp:   !!process.env.SMTP_HOST,
        proximaSemana: RB.semanaDe(refUltimaSemanaFechada()),
        mensal: {
            ativo: ATIVO_MES(),
            dia:   DIA_MES(),
            hora:  HORA_MES(),
            // Último mês fechado: é ele que o próximo envio (ou o disparo
            // manual sem escolher mês) cobre.
            ultimoFechado: { tag: proxMes.tag, label: proxMes.label, nome: proxMes.nome },
        },
    };
}

// ── Geração dos anexos ───────────────────────────────────────────────────────

async function gerarAnexos(dados) {
    const periodo = dados.periodo || dados.semana;
    const wb   = gerarXlsxRelatorio(dados);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());

    const pdf = await new Promise((resolve, reject) => {
        const doc    = gerarPdfRelatorio(dados);
        const chunks = [];
        doc.on('data', c => chunks.push(c));
        doc.on('end',  () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
        doc.end();
    });

    const nomeBase = `${RB.textos(periodo).arquivo}_${RB.nomeSeguro(dados.empresaLabel)}_${periodo.tag}`;
    return { pdf, xlsx, nomeBase };
}

// ── Corpo do e-mail (mesma identidade do convite de acesso) ──────────────────

function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function htmlRelatorio({ nome, dados, baseUrl }) {
    const { totais, equipamentos, empresaLabel } = dados;
    const semana = dados.periodo || dados.semana;
    const mensal = semana.tipo === 'mensal';
    const ano = new Date().getFullYear();

    // Só o que muda entre o e-mail semanal e o mensal
    const tx = mensal ? {
        aba:     'Relatório Mensal',
        titulo:  'Relatório mensal de telemetria',
        resumo:  'Segue o resumo do mês',
        rodape:  'Envio automático todo mês. Para deixar de receber, peça ao administrador ' +
                 'para desligar o relatório mensal no seu cadastro de usuário.',
    } : {
        aba:     'Relatório Semanal',
        titulo:  'Relatório semanal de telemetria',
        resumo:  'Segue o resumo da semana',
        rodape:  'Envio automático toda semana. Para deixar de receber, peça ao administrador ' +
                 'para desligar o relatório semanal no seu cadastro de usuário.',
    };

    // Mensal: uma frase com a variação de consumo sobre o mês anterior
    let fraseComparativo = '';
    const cp = dados.comparativo;
    if (mensal && cp && cp.temBase && cp.totaisAnt.kwh > 0) {
        const pct = RB.variacaoPct(totais.kwh, cp.totaisAnt.kwh);
        const abs = RB.fmtNum(Math.abs(pct), 1);
        const txt = Math.abs(pct) < 0.05
            ? 'ficou estável em relação a'
            : `ficou <strong style="color:#0d1117;">${abs}% ${pct > 0 ? 'acima' : 'abaixo'}</strong> de`;
        fraseComparativo = `
            <p style="margin:0 0 20px;font-size:13px;color:#374151;line-height:1.65;background:#f6f8ff;border-left:3px solid #1677ff;padding:10px 14px;border-radius:0 6px 6px 0;">
              O consumo ${txt} ${esc(cp.anterior.nome)}
              (${RB.fmtNum(cp.totaisAnt.kwh)} kWh${cp.anterior.parcial ? `, mesmo intervalo de dias` : ''}).
            </p>`;
    }

    const kpi = (rotulo, valor, cor) => `
      <td width="33%" style="padding:6px;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#f6f8ff;border:1px solid #d6e4ff;border-radius:6px;">
          <tr><td style="padding:12px 14px;">
            <p style="margin:0 0 4px;font-size:10px;font-weight:600;color:#8c8c8c;text-transform:uppercase;letter-spacing:.6px;">${rotulo}</p>
            <p style="margin:0;font-size:17px;font-weight:700;color:${cor};">${valor}</p>
          </td></tr>
        </table>
      </td>`;

    const kpis = [
        kpi('Consumo',           `${RB.fmtNum(totais.kwh)} kWh`,   '#16a34a'),
        kpi('Custo estimado',    `R$ ${RB.fmtNum(totais.custo)}`,  '#1e3a5f'),
        kpi('Horas em operação', RB.fmtHHMM(totais.runtime),       '#2563eb'),
        kpi('Falhas',            String(totais.nFalhas),           totais.nFalhas  ? '#dc2626' : '#6b7280'),
        kpi('Alarmes',           String(totais.nAlarmes),          totais.nAlarmes ? '#d97706' : '#6b7280'),
        kpi('Equipamentos',      String(equipamentos.length),      '#0d1117'),
    ];

    return `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${tx.aba} — EletroVOG Telemetria</title>
</head>
<body style="margin:0;padding:0;background:#f0f2f5;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;background:#f0f2f5;">
    <tr><td align="center">
      <table width="580" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.12),0 4px 20px rgba(0,0,0,.06);">

        <tr>
          <td style="background:#001529;padding:20px 32px;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td style="vertical-align:middle;width:1%;">
                  <img src="${baseUrl}/logo.jpg" alt="EletroVOG" height="88" style="display:block;height:88px;border:0;" />
                </td>
                <td style="vertical-align:middle;padding-left:16px;border-left:1px solid rgba(255,255,255,.12);">
                  <p style="margin:0 0 2px;font-size:15px;font-weight:600;color:#ffffff;letter-spacing:-.2px;">EletroVOG</p>
                  <p style="margin:0;font-size:11px;color:rgba(255,255,255,.45);letter-spacing:.5px;text-transform:uppercase;">Sistema de Telemetria Industrial</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr><td style="background:#1677ff;height:3px;font-size:0;line-height:0;">&zwj;</td></tr>

        <tr>
          <td style="padding:36px 32px 28px;">
            <h2 style="margin:0 0 6px;font-size:20px;font-weight:600;color:#0d1117;letter-spacing:-.3px;">${tx.titulo}</h2>
            <p style="margin:0 0 24px;font-size:13px;color:#8c8c8c;">${esc(empresaLabel)} &middot; ${esc(semana.label)} &middot; ${esc(semana.descricao)}</p>

            <hr style="border:none;border-top:1px solid #f0f0f0;margin:0 0 24px;" />

            <p style="margin:0 0 20px;font-size:14px;color:#374151;line-height:1.65;">
              Olá${nome ? `, <strong style="color:#0d1117;">${esc(nome)}</strong>` : ''}. ${tx.resumo};
              o detalhamento completo está nos arquivos <strong style="color:#0d1117;">PDF</strong> e
              <strong style="color:#0d1117;">Excel</strong> em anexo.
            </p>

            <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
              <tr>${kpis.slice(0, 3).join('')}</tr>
              <tr>${kpis.slice(3).join('')}</tr>
            </table>
${fraseComparativo}
            <table cellpadding="0" cellspacing="0" style="margin:0 0 8px;">
              <tr>
                <td style="background:#1677ff;border-radius:6px;box-shadow:0 2px 8px rgba(22,119,255,.35);">
                  <a href="${baseUrl}/relatorios" style="display:inline-block;padding:11px 24px;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">
                    Abrir painel de relatórios &rarr;
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <tr>
          <td style="background:#fafafa;padding:14px 32px;border-top:1px solid #f0f0f0;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <p style="margin:0;font-size:11px;color:#bfbfbf;line-height:1.5;">
                    ${tx.rodape}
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
      <p style="margin:16px 0 0;font-size:11px;color:#bfbfbf;">© ${ano} VOG INDUSTRIA E COMERCIO DE EQUIPAMENTOS LTDA &mdash; Sistema de Telemetria Industrial</p>
    </td></tr>
  </table>
</body>
</html>`;
}

// ── Despacho ─────────────────────────────────────────────────────────────────

/**
 * @param {object}  ctx                 { pool, createMailTransport, baseUrl, dicts, limites }
 * @param {object}  opts
 * @param {string}  opts.tipo           'semanal' (padrão) ou 'mensal'
 * @param {string}  opts.ref            dia dentro do período desejado ('YYYY-MM-DD'; o mensal
 *                                      também aceita 'YYYY-MM'); vazio = último período fechado
 * @param {boolean} opts.forcar         reenvia mesmo que o log diga que já foi
 * @param {number}  opts.apenasUserId   modo teste: só para este usuário, sem registrar no log
 */
async function despachar(ctx, { tipo = 'semanal', ref, forcar = false, apenasUserId = null } = {}) {
    const { pool, createMailTransport, baseUrl, dicts, limites } = ctx;
    const mensal = tipo === 'mensal';
    const semana = periodoDe(tipo, ref);
    const modoTeste = !!apenasUserId;
    // Cada relatório tem a sua chave no cadastro do usuário (nome fixo, não vem de fora)
    const colunaChave = mensal ? 'recebe_relatorio_mensal' : 'recebe_relatorio';
    const assunto     = mensal ? 'Relatório mensal' : 'Relatório semanal';

    // Destinatários: com e-mail e com o envio ligado
    const pUsers = [];
    let filtroUser = '';
    if (modoTeste) { pUsers.push(apenasUserId); filtroUser = 'AND id = $1'; }
    const usuarios = (await pool.query(
        `SELECT id, name, email, empresa, role FROM users
          WHERE COALESCE(email, '') <> '' AND COALESCE(${colunaChave}, TRUE) = TRUE ${filtroUser}
          ORDER BY empresa, name`, pUsers
    )).rows;

    // Agrupa pelo recorte que cada um vê: admin = tudo; demais = a própria empresa
    const grupos = new Map();
    for (const u of usuarios) {
        const chave = u.role === 'admin' ? CHAVE_TODAS : (u.empresa || '');
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push(u);
    }

    const resultado = {
        tipo: mensal ? 'mensal' : 'semanal',
        // `semana` é o nome antigo de `periodo`; os dois trazem o mesmo conteúdo
        semana:  { tag: semana.tag, label: semana.label },
        periodo: { tag: semana.tag, label: semana.label, descricao: semana.descricao },
        modoTeste, grupos: [],
    };
    if (!usuarios.length) return resultado;

    const transport = createMailTransport();
    const from = process.env.SMTP_FROM || process.env.SMTP_USER;

    for (const [chave, destinatarios] of grupos) {
        const rotulo = chave === CHAVE_TODAS ? 'Todas as empresas' : (chave || '(sem empresa)');
        const item = { empresa: rotulo, destinatarios: destinatarios.map(u => u.email), enviados: 0, erro: null, pulado: false };
        resultado.grupos.push(item);

        // Este período já foi enviado? (só vale para o envio real)
        if (!modoTeste && !forcar) {
            const ja = await pool.query(
                `SELECT 1 FROM weekly_report_log WHERE semana_tag = $1 AND empresa = $2 AND erro IS NULL`,
                [semana.tag, chave]
            );
            if (ja.rows.length) { item.pulado = true; continue; }
        }

        try {
            // Sem SMTP é falha como outra qualquer: cai no catch e fica no log,
            // para o administrador ver na tela Sistema por que nada saiu.
            if (!transport) {
                const e = new Error('smtp_not_configured'); e.semSmtp = true; throw e;
            }
            const dados = await RB.coletarPeriodo({
                pool, periodo: semana, dicts, limites,
                empresa: chave === CHAVE_TODAS ? null : chave,
            });
            const { pdf, xlsx, nomeBase } = await gerarAnexos(dados);

            for (const u of destinatarios) {
                await transport.sendMail({
                    from,
                    to: u.email,
                    subject: `${assunto} — ${dados.empresaLabel} · ${mensal ? semana.nome : semana.label}`,
                    html: htmlRelatorio({ nome: u.name, dados, baseUrl }),
                    attachments: [
                        { filename: `${nomeBase}.pdf`,  content: pdf,  contentType: 'application/pdf' },
                        { filename: `${nomeBase}.xlsx`, content: xlsx, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
                    ],
                });
                item.enviados++;
            }
            log('INFO', `${semana.tag} · "${rotulo}": ${item.enviados} e-mail(s) enviado(s)${modoTeste ? ' (teste)' : ''}`);
        } catch (e) {
            item.erro = e.message;
            log(e.semSmtp ? 'WARN' : 'ERROR',
                `${semana.tag} · "${rotulo}": ${e.semSmtp ? 'SMTP não configurado (SMTP_HOST) — nada enviado' : e.message}`);
        }

        if (!modoTeste) {
            await pool.query(
                `INSERT INTO weekly_report_log (semana_tag, empresa, destinatarios, enviados, erro)
                 VALUES ($1, $2, $3, $4, $5)
                 ON CONFLICT (semana_tag, empresa) DO UPDATE SET
                     destinatarios = EXCLUDED.destinatarios,
                     enviados      = EXCLUDED.enviados,
                     erro          = EXCLUDED.erro,
                     created_at    = NOW()`,
                [semana.tag, chave, item.destinatarios.join(', '), item.enviados, item.erro]
            ).catch(e => log('ERROR', `log: ${e.message}`));
        }
    }

    return resultado;
}

// Nome antigo: o relatório semanal continua sendo chamado assim
const despacharSemana = (ctx, opts = {}) => despachar(ctx, { ...opts, tipo: 'semanal' });

// É hora de mandar? Separado do relógio para poder ser conferido isoladamente.
function horaDoSemanal({ dow, hora }) {
    return ATIVO() && dow === DIA() && hora >= HORA();
}
function horaDoMensal({ diaMes, hora }) {
    if (!ATIVO_MES()) return false;
    const dia = DIA_MES();
    if (diaMes < dia || diaMes > dia + JANELA_MES_DIAS) return false;
    // No próprio dia só depois da hora marcada; nos dias de tolerância, a qualquer hora
    return diaMes > dia || hora >= HORA_MES();
}

async function tentarEnvio(ctx, tipo, ref) {
    if (Date.now() - ultimaFalhaMs[tipo] < BACKOFF_FALHA_MS) return;
    try {
        const r = await despachar(ctx, { tipo, ref });
        if (r.grupos.some(g => g.erro)) ultimaFalhaMs[tipo] = Date.now();
    } catch (e) {
        ultimaFalhaMs[tipo] = Date.now();
        log('ERROR', `agendamento ${tipo}: ${e.message}`);
    }
}

// Chamado periodicamente pelo servidor (a cada 10 min)
async function verificarAgendamento(ctx) {
    const agora = agoraSP();
    if (horaDoSemanal(agora)) await tentarEnvio(ctx, 'semanal', refUltimaSemanaFechada());
    if (horaDoMensal(agora))  await tentarEnvio(ctx, 'mensal',  refUltimoMesFechado());
}

module.exports = {
    despachar, despacharSemana, verificarAgendamento, configuracao,
    refUltimaSemanaFechada, refUltimoMesFechado, periodoDe,
    horaDoSemanal, horaDoMensal,
    gerarAnexos, htmlRelatorio, agoraSP,
    CHAVE_TODAS,
};
