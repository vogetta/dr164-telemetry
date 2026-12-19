'use strict';

/**
 * Renderizador PDF do relatório consolidado — semanal ou mensal.
 * Consome a MESMA estrutura que reportXlsx (reportBuilder.coletarPeriodo),
 * então PDF e Excel nunca divergem em números.
 *
 * Layout: A4 paisagem, cabeçalho EletroVOG repetido em toda página
 * (logo + título + faixa navy de período) e rodapé com paginação.
 *
 *   Página 1  — indicadores do parque, gráfico de consumo por dia e
 *               tabela resumo por equipamento
 *   (mensal)  — comparativo com o mês anterior e resumo por semana
 *   Página 2+ — matriz de consumo diário (dias × equipamentos)
 *   Página 3+ — eventos operacionais do período
 */

const PDFDocument = require('pdfkit');
const RB          = require('./reportBuilder');

const { NAVY, BRANCO, AZ_CLARO, BORDA, TIPO_COR, TIPO_LABEL } = RB;

// Cores em notação CSS para o pdfkit
const C = {
    navy:    '#' + NAVY,
    branco:  '#' + BRANCO,
    zebra:   '#' + AZ_CLARO,
    borda:   '#' + BORDA,
    texto3:  '#8A94A6',
    apagado: '#A9B6C8',
    fundo:   '#F7FAFD',
};

const M          = 28;                 // margem
const PAG_W      = 841.89;             // A4 paisagem
const PAG_H      = 595.28;
const W          = PAG_W - 2 * M;      // largura útil = 785.89
const TOPO       = 92;                 // primeira linha de conteúdo
const LIMITE_Y   = PAG_H - M - 16;     // última linha antes do rodapé
const LINHA_H    = 16;
// Matriz diária do mensal: 31 linhas precisam caber em uma página, junto com
// o título, o cabeçalho de duas linhas e a linha de total.
const LINHA_H_MES = 11;

// Além disso o PDF viraria um calhamaço; o Excel continua trazendo todos.
const MAX_EVENTOS_PDF = 1200;
// Acima disso as colunas ficariam estreitas demais para o nome do equipamento
// e a matriz passa a ser quebrada em blocos.
const MAX_COLS_MATRIZ = 6;

function gerarPdfRelatorio(dados) {
    const { equipamentos, totaisDia, totais, empresaLabel, dicts } = dados;
    // `semana` é o período do relatório, seja ele uma semana ou um mês
    const semana = dados.periodo || dados.semana;
    const mensal = semana.tipo === 'mensal';
    const T      = RB.textos(semana);
    const nDias  = semana.dias.length;

    const doc = new PDFDocument({
        size: 'A4', layout: 'landscape', margin: M, bufferPages: true,
        info: {
            Title:    T.tituloInfo,
            Author:   'EletroVOG Telemetria',
            Subject:  `Periodo ${semana.label}`,
            Creator:  'EletroVOG Telemetria',
        },
    });

    const { buf: logoBuf } = RB.carregarLogo();
    const ctx = { y: TOPO };

    // ── Cabeçalho repetido em toda página ───────────────────────────────────
    function cabecalho() {
        if (logoBuf) {
            try { doc.image(logoBuf, M, 18, { fit: [112, 42] }); } catch (_) { /* logo ilegível */ }
        }
        doc.font('Helvetica-Bold').fontSize(15).fillColor(C.navy)
           .text(T.titulo, M, 24, { width: W, align: 'center' });
        doc.font('Helvetica').fontSize(9).fillColor(C.texto3)
           .text(RB.pdfSafe(empresaLabel), M, 45, { width: W, align: 'center' });

        doc.rect(M, 62, W, 19).fill(C.navy);
        doc.font('Helvetica-Bold').fontSize(9.5).fillColor(C.branco)
           .text(RB.pdfSafe(`Período: ${semana.label}   (${semana.descricao})`),
                 M + 8, 67.5, { width: W - 16, lineBreak: false });

        ctx.y = TOPO;
    }

    function novaPagina() {
        doc.addPage();
        cabecalho();
    }

    // Garante espaço para `altura`; abre página nova se não couber
    function garantir(altura) {
        // Um bloco mais alto que a página inteira não cabe em lugar nenhum:
        // limitar evita abrir uma página em branco à toa.
        altura = Math.min(altura, LIMITE_Y - TOPO);
        if (ctx.y + altura > LIMITE_Y) { novaPagina(); return true; }
        return false;
    }

    // ── Primitivas ──────────────────────────────────────────────────────────

    function titulo(txt) {
        garantir(18 + 22 + 2 * LINHA_H);
        doc.font('Helvetica-Bold').fontSize(11.5).fillColor(C.navy)
           .text(RB.pdfSafe(txt), M, ctx.y, { width: W, lineBreak: false });
        ctx.y += 18;
    }

    // Corta o texto na largura disponível. O `ellipsis` do pdfkit só age em
    // alguns caminhos internos — medindo aqui, o corte é sempre determinístico
    // e nenhuma célula invade a coluna vizinha.
    function truncar(txt, larguraMax, size, bold) {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
        let s = RB.pdfSafe(txt);
        if (doc.widthOfString(s) <= larguraMax) return s;
        while (s.length > 1 && doc.widthOfString(s + '…') > larguraMax) s = s.slice(0, -1);
        return s + '…';
    }

    function celula(txt, x, y, w, h, { align = 'left', cor = C.navy, bold = false, size = 8.5, linhas = 1 } = {}) {
        const util = w - 8;

        if (linhas > 1) {
            // Cabeçalhos estreitos (matriz): deixa quebrar em até `linhas` linhas
            doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(cor);
            // Sem `ellipsis`: com ele o pdfkit corta já na primeira linha em vez
            // de quebrar. O excesso é aparado pela altura informada.
            const alturaTexto = Math.min(linhas, 2) * size * 1.15;
            // +2 de folga na altura: a linha do pdfkit mede um pouco mais que
            // size × 1,15 e, sem a folga, a segunda linha era descartada
            // ("Bomba de Transferência" saía só como "Bomba de").
            doc.text(RB.pdfSafe(txt), x + 4, y + (h - alturaTexto) / 2 + 1, {
                width: util, align, height: alturaTexto + 2,
            });
            return;
        }

        const s = truncar(txt, util, size, bold);
        doc.fillColor(cor);
        doc.text(s, x + 4, y + (h - size * 1.15) / 2 + 1, { width: util, align, lineBreak: false });
    }

    /**
     * Tabela com zebra, cabeçalho navy e paginação automática.
     * @param {Array}  cols   [{ header, width, align }]
     * @param {Array}  linhas [[{ text, cor, bold, align }]]
     * @param {object} rodape linha de total opcional (mesmo formato de uma linha)
     */
    function tabela(cols, linhas, rodape, {
        alturaCabecalho = 22, linhasCabecalho = 1, tamanhoCabecalho = 8.5,
        alturaLinha = LINHA_H, tamanhoLinha = 8.5,
    } = {}) {
        const desenharCabecalho = () => {
            const h = alturaCabecalho;
            doc.rect(M, ctx.y, W, h).fill(C.navy);
            let x = M;
            cols.forEach(col => {
                celula(col.header, x, ctx.y, col.width, h,
                    { align: col.align || 'center', cor: C.branco, bold: true,
                      size: tamanhoCabecalho, linhas: linhasCabecalho });
                x += col.width;
            });
            ctx.y += h;
        };

        garantir(alturaCabecalho + alturaLinha);
        desenharCabecalho();

        linhas.forEach((linha, i) => {
            if (ctx.y + alturaLinha > LIMITE_Y) {
                novaPagina();
                desenharCabecalho();
            }
            const bg = i % 2 === 0 ? C.branco : C.zebra;
            doc.rect(M, ctx.y, W, alturaLinha).fill(bg);
            doc.lineWidth(0.4).strokeColor(C.borda)
               .moveTo(M, ctx.y + alturaLinha).lineTo(M + W, ctx.y + alturaLinha).stroke();

            let x = M;
            cols.forEach((col, ci) => {
                const c = linha[ci] || {};
                celula(c.text ?? '', x, ctx.y, col.width, alturaLinha,
                    { align: c.align || col.align || 'left', cor: c.cor || C.navy, bold: c.bold, size: tamanhoLinha });
                x += col.width;
            });
            ctx.y += alturaLinha;
        });

        if (rodape) {
            const h = 19;
            if (ctx.y + h > LIMITE_Y) { novaPagina(); desenharCabecalho(); }
            doc.rect(M, ctx.y, W, h).fill(C.navy);
            let x = M;
            cols.forEach((col, ci) => {
                const c = rodape[ci] || {};
                celula(c.text ?? '', x, ctx.y, col.width, h,
                    { align: c.align || col.align || 'center', cor: C.branco, bold: true });
                x += col.width;
            });
            ctx.y += h;
        }
        ctx.y += 10;
    }

    function avisoVazio(txt) {
        doc.font('Helvetica-Oblique').fontSize(9).fillColor(C.texto3)
           .text(RB.pdfSafe(txt), M, ctx.y + 6, { width: W, align: 'center' });
        ctx.y += 28;
    }

    // ── Página 1: indicadores ───────────────────────────────────────────────
    cabecalho();

    const cards = [
        { rotulo: 'CONSUMO TOTAL',  valor: `${RB.fmtNum(totais.kwh)} kWh`,      cor: '#16A34A' },
        { rotulo: 'CUSTO ESTIMADO', valor: `R$ ${RB.fmtNum(totais.custo)}`,     cor: '#1E3A5F' },
        { rotulo: 'TEMPO LIGADO',   valor: RB.fmtHHMM(totais.runtime),         cor: '#2563EB' },
        { rotulo: 'FALHAS',         valor: String(totais.nFalhas),              cor: totais.nFalhas  ? '#DC2626' : '#6B7280' },
        { rotulo: 'ALARMES',        valor: String(totais.nAlarmes),             cor: totais.nAlarmes ? '#D97706' : '#6B7280' },
    ];
    const cardW = (W - 4 * 9) / 5;
    const cardH = 50;
    cards.forEach((card, i) => {
        const x = M + i * (cardW + 9);
        doc.rect(x, ctx.y, cardW, cardH).fillAndStroke(C.fundo, C.borda);
        doc.rect(x, ctx.y, 3, cardH).fill(card.cor);
        celula(card.rotulo, x + 4, ctx.y + 7,  cardW - 8, 11, { cor: C.texto3, bold: true, size: 7 });
        celula(card.valor,  x + 4, ctx.y + 21, cardW - 8, 20, { cor: card.cor, bold: true, size: 14 });
    });
    ctx.y += cardH + 16;

    // ── Gráfico de barras: consumo por dia ──────────────────────────────────
    if (totais.kwh > 0) {
        titulo('Consumo por dia (kWh)');
        const gh    = 96;                     // altura da área de plotagem
        const base  = ctx.y + gh;
        const maxKwh = Math.max(...semana.dias.map(d => totaisDia[d]?.kwh || 0), 0.01);
        const passo  = W / nDias;
        // No mensal são até 31 barras: mais largas em relação ao passo, e os
        // rótulos encolhem para não encostarem uns nos outros.
        const barW   = Math.min(64, passo * (mensal ? 0.62 : 0.5));
        const decValor = (mensal && maxKwh >= 100) ? 0 : 1;

        // linha de base
        doc.lineWidth(0.6).strokeColor(C.borda)
           .moveTo(M, base).lineTo(M + W, base).stroke();

        semana.dias.forEach((dia, i) => {
            const futuro = dia > semana.hojeISO;
            const kwh = totaisDia[dia]?.kwh || 0;
            const h   = (!futuro && maxKwh > 0) ? (kwh / maxKwh) * (gh - 16) : 0;
            const x   = M + i * passo + (passo - barW) / 2;
            const y   = base - h;

            if (h > 0.5) doc.rect(x, y, barW, h).fill(C.navy);

            if (mensal) {
                // valor acima da barra (a célula ocupa o passo inteiro + folga)
                celula(futuro ? '—' : RB.fmtNum(kwh, decValor), M + i * passo - 4, y - 11, passo + 8, 9,
                    { align: 'center', cor: (!futuro && kwh > 0) ? C.navy : C.apagado, bold: true, size: 6 });
                // dia do mês; sábado e domingo mais claros marcam o ritmo das semanas
                const ds  = RB.diaDaSemana(dia);
                const fds = ds === 'Sáb' || ds === 'Dom';
                celula(dia.slice(8, 10), M + i * passo - 4, base + 3, passo + 8, 10,
                    { align: 'center', cor: fds ? C.apagado : C.texto3, bold: !fds, size: 7 });
                celula(ds.charAt(0), M + i * passo - 4, base + 12, passo + 8, 9,
                    { align: 'center', cor: fds ? C.apagado : C.texto3, size: 6 });
                return;
            }

            // valor acima da barra
            celula(futuro ? '—' : RB.fmtNum(kwh, 1), x - 12, y - 13, barW + 24, 11,
                { align: 'center', cor: (!futuro && kwh > 0) ? C.navy : C.apagado, bold: true, size: 7.5 });
            // rótulo do dia abaixo da linha de base
            celula(`${RB.diaDaSemana(dia)} ${RB.fmtDataISO(dia).slice(0, 5)}`,
                M + i * passo, base + 3, passo, 12,
                { align: 'center', cor: C.texto3, size: 7.5 });
        });
        ctx.y = base + (mensal ? 30 : 24);
    }

    // ── Tabela resumo por equipamento ───────────────────────────────────────
    titulo('Resumo por equipamento');

    const resCols = [
        { header: 'Equipamento',   width: 168, align: 'left'   },
        { header: 'Modelo',        width: 66,  align: 'center' },
        { header: 'Setor',         width: 112, align: 'left'   },
        { header: 'Grupo',         width: 100, align: 'left'   },
        { header: 'Tempo Ligado',  width: 78,  align: 'center' },
        { header: 'Consumo (kWh)', width: 86,  align: 'center' },
        { header: 'Custo (R$)',    width: 80,  align: 'center' },
        { header: 'Falhas',        width: 48,  align: 'center' },
        { header: 'Alarmes',       width: 47.89, align: 'center' },
    ];

    if (!equipamentos.length) {
        avisoVazio('Nenhum equipamento ativo no período.');
    } else {
        tabela(
            resCols,
            equipamentos.map(eq => ([
                { text: eq.name, bold: true },
                { text: eq.device_type },
                { text: eq.sector || '—' },
                { text: eq.grupo  || '—' },
                { text: RB.fmtHHMM(eq.totRuntime) },
                { text: RB.fmtNum(eq.totKwh) },
                { text: RB.fmtNum(eq.totCusto) },
                { text: String(eq.nFalhas),  cor: eq.nFalhas  ? '#' + TIPO_COR.fault        : C.navy, bold: !!eq.nFalhas },
                { text: String(eq.nAlarmes), cor: eq.nAlarmes ? '#' + TIPO_COR.alarm_active : C.navy, bold: !!eq.nAlarmes },
            ])),
            [
                { text: `TOTAL (${equipamentos.length} equip.)`, align: 'left' },
                { text: '' }, { text: '' }, { text: '' },
                { text: RB.fmtHHMM(totais.runtime) },
                { text: RB.fmtNum(totais.kwh) },
                { text: RB.fmtNum(totais.custo) },
                { text: String(totais.nFalhas) },
                { text: String(totais.nAlarmes) },
            ]
        );
    }

    // ── Só no mensal: comparativo com o mês anterior e resumo por semana ────
    if (mensal && equipamentos.length && dados.comparativo) {
        const cp  = dados.comparativo;
        const ant = cp.anterior;
        const v   = (a, b) => RB.fmtVariacao(cp.temBase ? RB.variacaoPct(a, b) : null);
        const nota = (txt) => {
            doc.font('Helvetica-Oblique').fontSize(8).fillColor(C.texto3)
               .text(RB.pdfSafe(txt), M, ctx.y, { width: W, lineBreak: false });
            ctx.y += 14;
        };

        // Título + nota + tabela de 4 linhas sempre juntos
        garantir(18 + 14 + 22 + 4 * LINHA_H + 10);
        titulo('Comparativo com o mês anterior');
        nota(cp.temBase ? cp.nota : `Sem registros em ${ant.nome} para comparar.`);

        const rotAtual = semana.nomeCurto;
        const rotAnt   = ant.parcial ? `${ant.nomeCurto} (até dia ${ant.fimISO.slice(8, 10)})` : ant.nomeCurto;
        const semBase  = (txt) => cp.temBase ? { text: txt } : { text: '—', cor: C.apagado };

        tabela(
            [
                { header: 'Indicador', width: 245,    align: 'left'   },
                { header: rotAtual,    width: 180,    align: 'center' },
                { header: rotAnt,      width: 180,    align: 'center' },
                { header: 'Variação',  width: 180.89, align: 'center' },
            ],
            [
                [ { text: 'Consumo (kWh)', bold: true },
                  { text: RB.fmtNum(totais.kwh) },   semBase(RB.fmtNum(cp.totaisAnt.kwh)),
                  { text: v(totais.kwh, cp.totaisAnt.kwh), bold: true } ],
                [ { text: 'Custo estimado (R$)', bold: true },
                  { text: RB.fmtNum(totais.custo) }, semBase(RB.fmtNum(cp.totaisAnt.custo)),
                  { text: v(totais.custo, cp.totaisAnt.custo), bold: true } ],
                [ { text: 'Horas em operação (hh:mm)', bold: true },
                  { text: RB.fmtHHMM(totais.runtime) }, semBase(RB.fmtHHMM(cp.totaisAnt.runtime)),
                  { text: v(totais.runtime, cp.totaisAnt.runtime), bold: true } ],
                [ { text: 'Consumo médio por dia (kWh/dia)', bold: true },
                  { text: RB.fmtNum(cp.mediaDia) },  semBase(RB.fmtNum(cp.mediaDiaAnt)),
                  { text: v(cp.mediaDia, cp.mediaDiaAnt), bold: true } ],
            ]
        );

        if (cp.temBase) {
            titulo('Comparativo por equipamento');
            tabela(
                [
                    { header: 'Equipamento',            width: 200,    align: 'left'   },
                    { header: `kWh ${rotAtual}`,        width: 95,     align: 'center' },
                    { header: `kWh ${ant.nomeCurto}`,   width: 95,     align: 'center' },
                    { header: 'Var. consumo',           width: 85,     align: 'center' },
                    { header: `Horas ${rotAtual}`,      width: 100,    align: 'center' },
                    { header: `Horas ${ant.nomeCurto}`, width: 100,    align: 'center' },
                    { header: 'Var. horas',             width: 110.89, align: 'center' },
                ],
                equipamentos.map(eq => ([
                    { text: eq.name, bold: true },
                    { text: RB.fmtNum(eq.totKwh) },
                    { text: RB.fmtNum(eq.ant.kwh), cor: eq.ant.kwh > 0 ? C.navy : C.apagado },
                    { text: RB.fmtVariacao(RB.variacaoPct(eq.totKwh, eq.ant.kwh)), bold: true },
                    { text: RB.fmtHHMM(eq.totRuntime) },
                    { text: RB.fmtHHMM(eq.ant.runtime), cor: eq.ant.runtime > 0 ? C.navy : C.apagado },
                    { text: RB.fmtVariacao(RB.variacaoPct(eq.totRuntime, eq.ant.runtime)), bold: true },
                ])),
                [
                    { text: `TOTAL (${equipamentos.length} equip.)`, align: 'left' },
                    { text: RB.fmtNum(totais.kwh) },
                    { text: RB.fmtNum(cp.totaisAnt.kwh) },
                    { text: v(totais.kwh, cp.totaisAnt.kwh) },
                    { text: RB.fmtHHMM(totais.runtime) },
                    { text: RB.fmtHHMM(cp.totaisAnt.runtime) },
                    { text: v(totais.runtime, cp.totaisAnt.runtime) },
                ]
            );
        }

        // ── Resumo por semana ───────────────────────────────────────────────
        const sems = dados.semanas || [];
        garantir(18 + 22 + sems.length * LINHA_H + 19 + 10);
        titulo('Resumo por semana');
        tabela(
            [
                { header: 'Semana',            width: 120,   align: 'left'   },
                { header: 'Período',           width: 200,   align: 'center' },
                { header: 'Dias',              width: 65.89, align: 'center' },
                { header: 'Horas em operação', width: 130,   align: 'center' },
                { header: 'Consumo (kWh)',     width: 135,   align: 'center' },
                { header: 'Custo (R$)',        width: 135,   align: 'center' },
            ],
            sems.map(s => {
                const cor = s.futuro ? C.apagado : C.navy;
                return [
                    { text: s.rotulo, bold: true, cor: s.futuro ? C.texto3 : C.navy },
                    { text: s.label, cor: s.futuro ? C.texto3 : C.navy },
                    { text: String(s.nDias), cor: C.texto3 },
                    { text: s.futuro ? '—' : RB.fmtHHMM(s.runtime), cor },
                    { text: s.futuro ? '—' : RB.fmtNum(s.kwh), cor },
                    { text: s.futuro ? '—' : RB.fmtNum(s.custo), cor },
                ];
            }),
            [
                { text: 'TOTAL', align: 'left' }, { text: '' },
                { text: String(nDias) },
                { text: RB.fmtHHMM(totais.runtime) },
                { text: RB.fmtNum(totais.kwh) },
                { text: RB.fmtNum(totais.custo) },
            ]
        );
    }

    // ── Matrizes diárias: consumo (kWh) e horas em operação ─────────────────
    // As duas têm exatamente a mesma forma, então uma função só desenha ambas.
    if (equipamentos.length) {
        const linhaMatriz = mensal ? LINHA_H_MES : LINHA_H;
        const fonteMatriz = mensal ? 7.5 : 8.5;
        const blocos = [];
        for (let i = 0; i < equipamentos.length; i += MAX_COLS_MATRIZ) {
            blocos.push(equipamentos.slice(i, i + MAX_COLS_MATRIZ));
        }

        const avisoFuturos = () => {
            if (!semana.temFuturos) return;
            doc.font('Helvetica-Oblique').fontSize(8).fillColor(C.texto3)
               .text(RB.pdfSafe(T.emCurso),
                     M, ctx.y, { width: W, lineBreak: false });
            ctx.y += 14;
        };

        /**
         * Desenha uma matriz dias × equipamentos.
         * @param {object}   m
         * @param {string}   m.titulo      cabeçalho da seção
         * @param {string}   m.rotuloTotal cabeçalho da coluna de total
         * @param {function} m.doDia       (celula) => número daquele dia
         * @param {function} m.doTotal     (equipamento) => total do período
         * @param {function} m.fmt         (número) => texto da célula
         * @param {boolean}  m.comCusto    acrescenta coluna de custo (só na de kWh)
         */
        function desenharMatriz(m) {
            // título + cabeçalho de 2 linhas + dias do período + TOTAL + respiro
            const alturaBloco = 18 + 32 + nDias * linhaMatriz + 19 + 10;

            blocos.forEach((bloco, bi) => {
                const sufixo = blocos.length > 1 ? ` (${bi + 1} de ${blocos.length})` : '';
                // Um bloco nunca é partido entre duas páginas
                garantir(alturaBloco);
                titulo(`${m.titulo}${sufixo}`);

                const mostraCusto = m.comCusto && blocos.length === 1;
                const fixaW = 78 + 42;                       // Data + Dia
                const fimW  = 86 + (mostraCusto ? 76 : 0);   // Total (+ Custo)
                const maqW  = (W - fixaW - fimW) / bloco.length;

                const cols = [
                    { header: 'Data', width: 78, align: 'center' },
                    { header: 'Dia',  width: 42, align: 'center' },
                    ...bloco.map(eq => ({ header: eq.name, width: maqW, align: 'center' })),
                    { header: blocos.length > 1 ? 'Subtotal' : m.rotuloTotal, width: 86, align: 'center' },
                    ...(mostraCusto ? [{ header: 'Custo (R$)', width: 76, align: 'center' }] : []),
                ];

                const linhasTab = semana.dias.map(dia => {
                    const futuro   = dia > semana.hojeISO;
                    const subtotal = bloco.reduce((acc, eq) => acc + m.doDia(eq.porDia[dia]), 0);
                    const tot = totaisDia[dia] || { kwh: 0, custo: 0, runtime: 0 };
                    return [
                        { text: RB.fmtDataCompleta(dia), bold: true, cor: futuro ? C.texto3 : C.navy },
                        { text: RB.diaDaSemana(dia), cor: C.texto3 },
                        ...bloco.map(eq => {
                            if (futuro) return { text: '—', cor: C.apagado };
                            const val = m.doDia(eq.porDia[dia]);
                            return { text: m.fmt(val), cor: val > 0 ? C.navy : C.apagado };
                        }),
                        { text: futuro ? '—' : m.fmt(subtotal), bold: !futuro, cor: futuro ? C.apagado : C.navy },
                        ...(mostraCusto ? [{ text: futuro ? '—' : RB.fmtNum(tot.custo), cor: futuro ? C.apagado : C.navy }] : []),
                    ];
                });

                const somaBloco = bloco.reduce((acc, eq) => acc + m.doTotal(eq), 0);
                const rodape = [
                    { text: 'TOTAL' },
                    { text: '' },
                    ...bloco.map(eq => ({ text: m.fmt(m.doTotal(eq)) })),
                    { text: m.fmt(somaBloco) },
                    ...(mostraCusto ? [{ text: RB.fmtNum(totais.custo) }] : []),
                ];

                // Nomes de equipamento são longos e as colunas estreitas: o
                // cabeçalho da matriz ganha duas linhas.
                tabela(cols, linhasTab, rodape, {
                    alturaCabecalho: 32, linhasCabecalho: 2, tamanhoCabecalho: 7.5,
                    alturaLinha: linhaMatriz, tamanhoLinha: fonteMatriz,
                });
            });
        }

        // ── Consumo (kWh) ───────────────────────────────────────────────────
        novaPagina();
        avisoFuturos();
        desenharMatriz({
            titulo:      'Consumo diário por equipamento — kWh',
            rotuloTotal: 'TOTAL (kWh)',
            doDia:       (c)  => c ? c.kwh : 0,
            doTotal:     (eq) => eq.totKwh,
            fmt:         (v)  => RB.fmtNum(v, 2),
            comCusto: true,
        });

        // ── Horas em operação ───────────────────────────────────────────────
        novaPagina();
        doc.font('Helvetica-Oblique').fontSize(8).fillColor(C.texto3)
           .text(RB.pdfSafe('Tempo em que o equipamento esteve efetivamente operando, em horas:minutos. Um dia inteiro = 24:00.'),
                 M, ctx.y, { width: W, lineBreak: false });
        ctx.y += 14;
        avisoFuturos();
        desenharMatriz({
            titulo:      'Horas em operação por equipamento — hh:mm',
            rotuloTotal: 'TOTAL (hh:mm)',
            doDia:       (c)  => c ? c.runtime : 0,
            doTotal:     (eq) => eq.totRuntime,
            fmt:         RB.fmtHHMM,
            comCusto: false,
        });

        // Com a matriz quebrada em blocos, o total do parque precisa de tabela própria
        if (blocos.length > 1) {
            garantir(18 + 22 + nDias * linhaMatriz + 19 + 10);
            titulo('Total do parque por dia');
            tabela(
                [
                    { header: 'Data',          width: 140, align: 'center' },
                    { header: 'Dia',           width: 90,  align: 'center' },
                    { header: 'Horas-máquina', width: 185, align: 'center' },
                    { header: 'Consumo (kWh)', width: 185, align: 'center' },
                    { header: 'Custo (R$)',    width: 185.89, align: 'center' },
                ],
                semana.dias.map(dia => {
                    const futuro = dia > semana.hojeISO;
                    const t = totaisDia[dia] || { kwh: 0, custo: 0, runtime: 0 };
                    if (futuro) return [
                        { text: RB.fmtDataCompleta(dia), bold: true, cor: C.texto3 },
                        { text: RB.diaDaSemana(dia), cor: C.texto3 },
                        { text: '—', cor: C.apagado },
                        { text: '—', cor: C.apagado },
                        { text: '—', cor: C.apagado },
                    ];
                    return [
                        { text: RB.fmtDataCompleta(dia), bold: true },
                        { text: RB.diaDaSemana(dia), cor: C.texto3 },
                        { text: RB.fmtHHMM(t.runtime) },
                        { text: RB.fmtNum(t.kwh) },
                        { text: RB.fmtNum(t.custo) },
                    ];
                }),
                [
                    { text: 'TOTAL' }, { text: '' },
                    { text: RB.fmtHHMM(totais.runtime) },
                    { text: RB.fmtNum(totais.kwh) },
                    { text: RB.fmtNum(totais.custo) },
                ],
                { alturaLinha: linhaMatriz, tamanhoLinha: fonteMatriz }
            );
        }
    }


    // ── Eventos operacionais ────────────────────────────────────────────────
    const todosEventos = [];
    equipamentos.forEach(eq => {
        eq.eventos.forEach(ev => todosEventos.push({ ...ev, equipamento: eq.name }));
    });
    todosEventos.sort((a, b) => new Date(b.time) - new Date(a.time));

    novaPagina();
    titulo(T.eventos);

    if (!todosEventos.length) {
        avisoVazio('Nenhum evento registrado no período.');
    } else {
        const exibidos = todosEventos.slice(0, MAX_EVENTOS_PDF);
        if (todosEventos.length > MAX_EVENTOS_PDF) {
            doc.font('Helvetica-Oblique').fontSize(8).fillColor(C.texto3)
               .text(RB.pdfSafe(
                   `Exibindo os ${MAX_EVENTOS_PDF} eventos mais recentes de ${todosEventos.length}. ` +
                   `A planilha Excel do mesmo período traz a lista completa.`),
                   M, ctx.y, { width: W, lineBreak: false });
            ctx.y += 16;
        }

        const evCols = [
            { header: 'Data / Hora',        width: 98,  align: 'left'   },
            { header: 'Equipamento',        width: 128, align: 'left'   },
            { header: 'Tipo',               width: 80,  align: 'center' },
            { header: 'Descrição / Código', width: 271.89, align: 'left' },
            { header: 'Corr. (A)',          width: 52,  align: 'center' },
            { header: 'CC (V)',             width: 52,  align: 'center' },
            { header: 'Freq. (Hz)',         width: 52,  align: 'center' },
            { header: 'Temp. (°C)',         width: 52,  align: 'center' },
        ];

        tabela(evCols, exibidos.map(ev => {
            const d       = ev.detail || {};
            const cor     = '#' + (TIPO_COR[ev.type] || NAVY);
            const ehFalha = ev.type === 'fault' || ev.type === 'fault_active';
            const desc    = RB.descricaoDoCodigo(ev.val, dicts);
            const n = (v, dec) => RB.fmtNum(v, dec);
            return [
                { text: RB.fmtDataHora(ev.time) },
                { text: ev.equipamento, bold: true },
                { text: TIPO_LABEL[ev.type] || ev.type, cor, bold: true },
                { text: desc ? `${ev.val} — ${desc}` : ev.val, cor: ehFalha ? '#' + TIPO_COR.fault : C.navy, bold: ehFalha },
                { text: n(d.current_a, 1) },
                { text: n(d.dc_v, 0) },
                { text: n(d.freq_hz, 1) },
                { text: n(d.temp_c, 0) },
            ];
        }));
    }

    // ── Rodapé com paginação (precisa do total, por isso no fim) ────────────
    const gerado = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const range  = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
        doc.switchToPage(range.start + i);
        // O rodapé fica abaixo de page.maxY(); sem zerar a margem inferior o
        // pdfkit entende como transbordo e insere uma página em branco a cada
        // chamada — dobrando o documento inteiro.
        const margemAnterior = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        doc.font('Helvetica').fontSize(7.5).fillColor(C.texto3)
           .text(RB.pdfSafe(`EletroVOG Telemetria   •   gerado em ${gerado}   •   página ${i + 1} de ${range.count}`),
                 M, PAG_H - M + 2, { width: W, align: 'center', lineBreak: false });
        doc.page.margins.bottom = margemAnterior;
    }

    return doc;
}

// gerarPdfSemanal é o nome antigo; a mesma função desenha os dois períodos.
module.exports = { gerarPdfRelatorio, gerarPdfSemanal: gerarPdfRelatorio };
