'use strict';

/**
 * Renderizador XLSX do relatório consolidado — semanal ou mensal.
 * Consome a estrutura devolvida por reportBuilder.coletarPeriodo().
 *
 * Abas:
 *   • Resumo Semanal / Mensal — métricas do parque + uma linha por equipamento
 *   • Comparativo        (só mensal) — mês × mês anterior, por equipamento
 *   • Resumo por Semana  (só mensal) — totais de cada semana do mês
 *   • Consumo Diário     — matriz dias × equipamentos (kWh)
 *   • Horas Diárias      — matriz dias × equipamentos (horas em operação)
 *   • Eventos            — todos os eventos do período, com coluna Equipamento
 */

const ExcelJS = require('exceljs');
const RB      = require('./reportBuilder');

const { NAVY, BRANCO, AZ_CLARO, BORDA, TIPO_COR, TIPO_LABEL } = RB;

const NUM2 = '#,##0.00';
// Variação percentual com sinal explícito (+12,3% / -4,0%)
const PCT  = '+0.0%;-0.0%;0.0%';
// Acima disso a planilha ficaria pesada demais para abrir; o aviso no fim da
// aba diz quantos ficaram de fora.
const MAX_EVENTOS_XLSX = 20000;

function gerarXlsxRelatorio(dados) {
    const { equipamentos, totaisDia, totais, empresaLabel, dicts } = dados;
    // `semana` é o período do relatório, seja ele uma semana ou um mês
    const semana = dados.periodo || dados.semana;
    const mensal = semana.tipo === 'mensal';
    const T      = RB.textos(semana);

    const wb = new ExcelJS.Workbook();
    wb.creator  = 'EletroVOG Telemetria';
    wb.created  = new Date();
    wb.subject  = `Relatório ${T.tipo} ${semana.tag}`;

    const { buf: logoBuf, ext: logoExt } = RB.carregarLogo();

    // ── Cabeçalho padrão EletroVOG (idêntico ao export por equipamento) ──────
    function criarAba(nomeAba, cols, titulo) {
        const ws    = wb.addWorksheet(nomeAba, { views: [{ showGridLines: false }] });
        const nCol  = cols.length;
        const lastC = colLetra(nCol);

        ws.getRow(1).height = 115;
        ws.mergeCells(`B1:${lastC}1`);
        ws.getCell('B1').value     = titulo;
        ws.getCell('B1').font      = { bold: true, size: 18, color: { argb: 'FF' + NAVY } };
        ws.getCell('B1').alignment = { horizontal: 'center', vertical: 'middle' };

        ws.getRow(2).height = 6;

        ws.getRow(3).height = 22;
        ws.mergeCells(`A3:${lastC}3`);
        ws.getCell('A3').value     = `Período: ${semana.label}  (${semana.descricao})   •   ${empresaLabel}`;
        ws.getCell('A3').fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + NAVY } };
        ws.getCell('A3').font      = { bold: true, size: 11, color: { argb: 'FF' + BRANCO } };
        ws.getCell('A3').alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

        ws.getRow(4).height = 6;

        ws.getRow(5).height = 22;
        cols.forEach((col, i) => {
            const cell = ws.getCell(5, i + 1);
            cell.value     = col.header;
            cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + NAVY } };
            cell.font      = { bold: true, size: 11, color: { argb: 'FF' + BRANCO } };
            cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
            const b = { style: 'thin', color: { argb: 'FF' + BRANCO } };
            cell.border = { top: b, bottom: b, left: b, right: b };
            ws.getColumn(i + 1).width = col.width;
        });

        // Logo 400×150px fixos sobre a linha 1; coluna A precisa comportá-lo
        ws.getColumn(1).width = Math.max(54, cols[0].width);
        if (logoBuf) {
            const imgId = wb.addImage({ buffer: logoBuf, extension: logoExt });
            ws.addImage(imgId, {
                tl:  { col: 0, row: 0, nativeColOff: 0, nativeRowOff: 0 },
                ext: { width: 400, height: 150 },
                editAs: 'oneCell',
            });
        }

        // Congela o cabeçalho para a tabela rolar por baixo dele
        ws.views = [{ state: 'frozen', ySplit: 5, showGridLines: false }];
        return ws;
    }

    function dCell(cell, valor, { bg, fg, align, bold, numFmt } = {}) {
        cell.value     = valor;
        cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + (bg || BRANCO) } };
        cell.font      = { size: 11, color: { argb: 'FF' + (fg || NAVY) }, bold: !!bold };
        cell.alignment = { horizontal: align || 'left', vertical: 'middle' };
        if (numFmt) cell.numFmt = numFmt;
        const b = { style: 'thin', color: { argb: 'FF' + BORDA } };
        cell.border = { top: b, bottom: b, left: b, right: b };
    }

    function tCell(cell, valor, align, numFmt) {
        cell.value     = valor;
        cell.font      = { bold: true, size: 11, color: { argb: 'FF' + BRANCO } };
        cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + NAVY } };
        cell.alignment = { horizontal: align || 'center', vertical: 'middle' };
        if (numFmt) cell.numFmt = numFmt;
        const b = { style: 'thin', color: { argb: 'FF' + BRANCO } };
        cell.border = { top: b, bottom: b, left: b, right: b };
    }

    function semDados(ws, nCols, texto) {
        ws.mergeCells(6, 1, 6, nCols);
        const c = ws.getCell(6, 1);
        c.value     = texto;
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        c.font      = { italic: true, color: { argb: 'FF888888' }, size: 11 };
    }

    // ═══ ABA 1: RESUMO (SEMANAL OU MENSAL) ═══════════════════════════════════
    const resCols = [
        { header: 'Equipamento',   width: 34 },
        { header: 'Modelo',        width: 14 },
        { header: 'Setor',         width: 20 },
        { header: 'Grupo',         width: 18 },
        { header: 'Tempo Ligado',  width: 15 },
        { header: 'Consumo (kWh)', width: 16 },
        { header: 'Custo (R$)',    width: 15 },
        { header: 'Falhas',        width: 10 },
        { header: 'Alarmes',       width: 10 },
    ];
    const wsRes = criarAba(T.abaResumo, resCols, T.titulo);

    if (!equipamentos.length) {
        semDados(wsRes, resCols.length, 'Nenhum equipamento ativo no período.');
    } else {
        equipamentos.forEach((eq, i) => {
            const row = wsRes.getRow(6 + i); row.height = 18;
            const bg  = i % 2 === 0 ? BRANCO : AZ_CLARO;
            dCell(row.getCell(1), eq.name,                      { bg, align: 'left', bold: true });
            dCell(row.getCell(2), eq.device_type,               { bg, align: 'center' });
            dCell(row.getCell(3), eq.sector || '—',             { bg, align: 'left' });
            dCell(row.getCell(4), eq.grupo  || '—',             { bg, align: 'left' });
            dCell(row.getCell(5), RB.excelDuracao(eq.totRuntime), { bg, align: 'center', numFmt: RB.EXCEL_DURACAO_FMT });
            dCell(row.getCell(6), +eq.totKwh.toFixed(2),        { bg, align: 'center', numFmt: NUM2 });
            dCell(row.getCell(7), +eq.totCusto.toFixed(2),      { bg, align: 'center', numFmt: NUM2 });
            dCell(row.getCell(8), eq.nFalhas,                   { bg, align: 'center', bold: eq.nFalhas > 0,
                                                                  fg: eq.nFalhas  > 0 ? TIPO_COR.fault        : NAVY });
            dCell(row.getCell(9), eq.nAlarmes,                  { bg, align: 'center', bold: eq.nAlarmes > 0,
                                                                  fg: eq.nAlarmes > 0 ? TIPO_COR.alarm_active : NAVY });
        });

        const totR = wsRes.getRow(6 + equipamentos.length); totR.height = 22;
        tCell(totR.getCell(1), `TOTAL (${equipamentos.length} equipamentos)`, 'left');
        tCell(totR.getCell(2), '', 'center');
        tCell(totR.getCell(3), '', 'center');
        tCell(totR.getCell(4), '', 'center');
        tCell(totR.getCell(5), RB.excelDuracao(totais.runtime), 'center', RB.EXCEL_DURACAO_FMT);
        tCell(totR.getCell(6), +totais.kwh.toFixed(2),   'center', NUM2);
        tCell(totR.getCell(7), +totais.custo.toFixed(2), 'center', NUM2);
        tCell(totR.getCell(8), totais.nFalhas,  'center');
        tCell(totR.getCell(9), totais.nAlarmes, 'center');
    }

    // ═══ SÓ NO MENSAL: COMPARATIVO E RESUMO POR SEMANA ══════════════════════
    if (mensal && dados.comparativo) {
        const cp  = dados.comparativo;
        const ant = cp.anterior;
        const at  = semana.nomeCurto;
        const an  = ant.parcial ? `${ant.nomeCurto} até dia ${ant.fimISO.slice(8, 10)}` : ant.nomeCurto;

        // Fração (0,123 = 12,3%) ou null quando não há base de comparação
        const frac = (a, b) => {
            const p = RB.variacaoPct(a, b);
            return p === null ? null : +(p / 100).toFixed(4);
        };
        const pctCell = (cell, valor, estilo) => {
            if (valor === null) dCell(cell, '—', { ...estilo, fg: 'A9B6C8' });
            else dCell(cell, valor, { ...estilo, numFmt: PCT, bold: true });
        };

        const cmpCols = [
            { header: 'Equipamento',            width: 34 },
            { header: `Consumo ${at}\n(kWh)`,   width: 17 },
            { header: `Consumo ${an}\n(kWh)`,   width: 17 },
            { header: 'Var. consumo',           width: 14 },
            { header: `Custo ${at}\n(R$)`,      width: 16 },
            { header: `Custo ${an}\n(R$)`,      width: 16 },
            { header: 'Var. custo',             width: 14 },
            { header: `Horas ${at}\n(hh:mm)`,   width: 16 },
            { header: `Horas ${an}\n(hh:mm)`,   width: 16 },
            { header: 'Var. horas',             width: 14 },
        ];
        const wsCmp = criarAba('Comparativo', cmpCols, 'Comparativo com o Mês Anterior');
        wsCmp.getRow(5).height = 32;

        if (!equipamentos.length) {
            semDados(wsCmp, cmpCols.length, 'Nenhum equipamento ativo no período.');
        } else {
            equipamentos.forEach((eq, i) => {
                const row = wsCmp.getRow(6 + i); row.height = 18;
                const bg  = i % 2 === 0 ? BRANCO : AZ_CLARO;
                const e   = { bg, align: 'center' };
                dCell(row.getCell(1), eq.name, { bg, align: 'left', bold: true });
                dCell(row.getCell(2), +eq.totKwh.toFixed(2),      { ...e, numFmt: NUM2 });
                dCell(row.getCell(3), +eq.ant.kwh.toFixed(2),     { ...e, numFmt: NUM2 });
                pctCell(row.getCell(4), frac(eq.totKwh, eq.ant.kwh), e);
                dCell(row.getCell(5), +eq.totCusto.toFixed(2),    { ...e, numFmt: NUM2 });
                dCell(row.getCell(6), +eq.ant.custo.toFixed(2),   { ...e, numFmt: NUM2 });
                pctCell(row.getCell(7), frac(eq.totCusto, eq.ant.custo), e);
                dCell(row.getCell(8), RB.excelDuracao(eq.totRuntime),  { ...e, numFmt: RB.EXCEL_DURACAO_FMT });
                dCell(row.getCell(9), RB.excelDuracao(eq.ant.runtime), { ...e, numFmt: RB.EXCEL_DURACAO_FMT });
                pctCell(row.getCell(10), frac(eq.totRuntime, eq.ant.runtime), e);
            });

            const tot  = wsCmp.getRow(6 + equipamentos.length); tot.height = 22;
            const tPct = (cell, valor) => valor === null ? tCell(cell, '—', 'center') : tCell(cell, valor, 'center', PCT);
            tCell(tot.getCell(1), `TOTAL (${equipamentos.length} equipamentos)`, 'left');
            tCell(tot.getCell(2), +totais.kwh.toFixed(2),          'center', NUM2);
            tCell(tot.getCell(3), +cp.totaisAnt.kwh.toFixed(2),    'center', NUM2);
            tPct(tot.getCell(4), frac(totais.kwh, cp.totaisAnt.kwh));
            tCell(tot.getCell(5), +totais.custo.toFixed(2),        'center', NUM2);
            tCell(tot.getCell(6), +cp.totaisAnt.custo.toFixed(2),  'center', NUM2);
            tPct(tot.getCell(7), frac(totais.custo, cp.totaisAnt.custo));
            tCell(tot.getCell(8), RB.excelDuracao(totais.runtime),       'center', RB.EXCEL_DURACAO_FMT);
            tCell(tot.getCell(9), RB.excelDuracao(cp.totaisAnt.runtime), 'center', RB.EXCEL_DURACAO_FMT);
            tPct(tot.getCell(10), frac(totais.runtime, cp.totaisAnt.runtime));

            // Média diária e a regra de comparação, logo abaixo do total
            const base = 6 + equipamentos.length + 2;
            const linhaNota = (n, texto, negrito) => {
                wsCmp.mergeCells(n, 1, n, cmpCols.length);
                const c = wsCmp.getCell(n, 1);
                c.value     = texto;
                c.font      = { size: 10, italic: !negrito, bold: !!negrito, color: { argb: negrito ? 'FF' + NAVY : 'FF8A94A6' } };
                c.alignment = { horizontal: 'left', vertical: 'middle' };
            };
            linhaNota(base,
                `Consumo médio por dia: ${RB.fmtNum(cp.mediaDia)} kWh/dia em ${semana.nome} (${cp.nDiasAtual} dias)` +
                (cp.temBase
                    ? ` × ${RB.fmtNum(cp.mediaDiaAnt)} kWh/dia em ${ant.nome} (${ant.nDias} dias) — ` +
                      `${RB.fmtVariacao(RB.variacaoPct(cp.mediaDia, cp.mediaDiaAnt))}`
                    : ''),
                true);
            linhaNota(base + 1, cp.temBase ? cp.nota : `Sem registros em ${ant.nome} para comparar.`, false);
            wsCmp.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: cmpCols.length } };
        }

        // ── Resumo por semana ────────────────────────────────────────────────
        const semCols = [
            { header: 'Semana',            width: 16 },
            { header: 'Período',           width: 20 },
            { header: 'Dias',              width: 8  },
            { header: 'Horas em operação', width: 20 },
            { header: 'Consumo (kWh)',     width: 18 },
            { header: 'Custo (R$)',        width: 16 },
        ];
        const wsSem = criarAba('Resumo por Semana', semCols, 'Resumo por Semana');
        const sems  = dados.semanas || [];
        sems.forEach((sm, i) => {
            const row = wsSem.getRow(6 + i); row.height = 18;
            const bg  = i % 2 === 0 ? BRANCO : AZ_CLARO;
            const fg  = sm.futuro ? '8A94A6' : NAVY;
            dCell(row.getCell(1), sm.rotulo, { bg, align: 'left', bold: true, fg });
            dCell(row.getCell(2), sm.label,  { bg, align: 'center', fg });
            dCell(row.getCell(3), sm.nDias,  { bg, align: 'center', fg: '8A94A6' });
            // Semana que ainda não começou fica em branco, e não como zero
            dCell(row.getCell(4), sm.futuro ? null : RB.excelDuracao(sm.runtime),
                { bg, align: 'center', numFmt: sm.futuro ? undefined : RB.EXCEL_DURACAO_FMT });
            dCell(row.getCell(5), sm.futuro ? null : +sm.kwh.toFixed(2),
                { bg, align: 'center', numFmt: sm.futuro ? undefined : NUM2 });
            dCell(row.getCell(6), sm.futuro ? null : +sm.custo.toFixed(2),
                { bg, align: 'center', numFmt: sm.futuro ? undefined : NUM2 });
        });
        const totS = wsSem.getRow(6 + sems.length); totS.height = 22;
        tCell(totS.getCell(1), 'TOTAL', 'left');
        tCell(totS.getCell(2), '', 'center');
        tCell(totS.getCell(3), semana.dias.length, 'center');
        tCell(totS.getCell(4), RB.excelDuracao(totais.runtime), 'center', RB.EXCEL_DURACAO_FMT);
        tCell(totS.getCell(5), +totais.kwh.toFixed(2),   'center', NUM2);
        tCell(totS.getCell(6), +totais.custo.toFixed(2), 'center', NUM2);
    }

    // ═══ MATRIZES DIÁRIAS (consumo e horas) ═════════════════════════════════
    // Mesma forma nas duas, então uma função só monta ambas.
    function abaMatriz({ nomeAba, titulo, unidade, rotuloTotal, doDia, doTotal, paraCelula, numFmt, comCusto }) {
        const cols = [
            { header: 'Data', width: 14 },
            { header: 'Dia',  width: 8  },
            ...equipamentos.map(eq => ({ header: `${eq.name}\n(${unidade})`, width: 16 })),
            { header: rotuloTotal, width: 16 },
            ...(comCusto ? [{ header: 'Custo (R$)', width: 15 }] : []),
        ];
        const ws = criarAba(nomeAba, cols, titulo);
        ws.getRow(5).height = 32;   // cabeçalho em 2 linhas (nome + unidade)

        if (!equipamentos.length) {
            semDados(ws, cols.length, 'Nenhum equipamento ativo no período.');
            return ws;
        }

        semana.dias.forEach((dia, i) => {
            const row = ws.getRow(6 + i); row.height = 18;
            const bg  = i % 2 === 0 ? BRANCO : AZ_CLARO;
            const fds = RB.diaDaSemana(dia) === 'Sáb' || RB.diaDaSemana(dia) === 'Dom';
            // Período em curso: dia que ainda não chegou fica em branco, e não
            // como 0 — zero significaria "não operou". Célula vazia também não
            // entra no SUM de quem for somar a coluna na mão.
            const futuro = dia > semana.hojeISO;

            dCell(row.getCell(1), RB.fmtDataCompleta(dia), { bg, align: 'center', bold: true, fg: futuro ? '8A94A6' : NAVY });
            dCell(row.getCell(2), RB.diaDaSemana(dia),     { bg, align: 'center', fg: (fds || futuro) ? '8A94A6' : NAVY });

            let soma = 0;
            equipamentos.forEach((eq, ci) => {
                const val = doDia(eq.porDia[dia]);
                soma += val;
                dCell(row.getCell(3 + ci), futuro ? null : paraCelula(val),
                    { bg, align: 'center', numFmt: futuro ? undefined : numFmt, fg: val > 0 ? NAVY : 'A9B6C8' });
            });

            dCell(row.getCell(3 + equipamentos.length), futuro ? null : paraCelula(soma),
                { bg, align: 'center', bold: true, numFmt: futuro ? undefined : numFmt });

            if (comCusto) {
                const tot = totaisDia[dia] || { custo: 0 };
                dCell(row.getCell(4 + equipamentos.length), futuro ? null : +tot.custo.toFixed(2),
                    { bg, align: 'center', numFmt: futuro ? undefined : NUM2 });
            }
        });

        const totR = ws.getRow(6 + semana.dias.length); totR.height = 22;
        tCell(totR.getCell(1), 'TOTAL', 'center');
        tCell(totR.getCell(2), '', 'center');
        let somaGeral = 0;
        equipamentos.forEach((eq, ci) => {
            const v = doTotal(eq);
            somaGeral += v;
            tCell(totR.getCell(3 + ci), paraCelula(v), 'center', numFmt);
        });
        tCell(totR.getCell(3 + equipamentos.length), paraCelula(somaGeral), 'center', numFmt);
        if (comCusto) {
            tCell(totR.getCell(4 + equipamentos.length), +totais.custo.toFixed(2), 'center', NUM2);
        }
        return ws;
    }

    abaMatriz({
        nomeAba:     'Consumo Diário',
        titulo:      'Consumo Diário por Equipamento',
        unidade:     'kWh',
        rotuloTotal: 'TOTAL (kWh)',
        doDia:       (c)  => c ? c.kwh : 0,
        doTotal:     (eq) => eq.totKwh,
        paraCelula:  (v)  => +v.toFixed(2),
        numFmt: NUM2, comCusto: true,
    });

    abaMatriz({
        nomeAba:     'Horas Diárias',
        titulo:      'Horas em Operação por Equipamento',
        unidade:     'hh:mm',
        rotuloTotal: 'TOTAL (hh:mm)',
        doDia:       (c)  => c ? c.runtime : 0,
        doTotal:     (eq) => eq.totRuntime,
        paraCelula:  RB.excelDuracao,
        numFmt: RB.EXCEL_DURACAO_FMT, comCusto: false,
    });

    // ═══ EVENTOS ═════════════════════════════════════════════════════════════
    const evCols = [
        { header: 'Data / Hora',        width: 22 },
        { header: 'Equipamento',        width: 28 },
        { header: 'Tipo',               width: 18 },
        { header: 'Descrição / Código', width: 46 },
        { header: 'Corrente (A)',       width: 13 },
        { header: 'Barram. CC (V)',     width: 14 },
        { header: 'Freq. (Hz)',         width: 12 },
        { header: 'Temp. (°C)',         width: 12 },
    ];
    const wsEv = criarAba('Eventos', evCols, T.eventosTitulo);

    // Todos os eventos de todos os equipamentos, do mais recente para o mais antigo
    const todosEventos = [];
    equipamentos.forEach(eq => {
        eq.eventos.forEach(ev => todosEventos.push({ ...ev, equipamento: eq.name, isCFW: eq.isCFW }));
    });
    todosEventos.sort((a, b) => new Date(b.time) - new Date(a.time));

    if (!todosEventos.length) {
        semDados(wsEv, evCols.length, 'Nenhum evento registrado no período.');
    } else {
        const exibidos = todosEventos.slice(0, MAX_EVENTOS_XLSX);
        exibidos.forEach((ev, i) => {
            const row = wsEv.getRow(6 + i); row.height = 18;
            const bg  = i % 2 === 0 ? BRANCO : AZ_CLARO;
            const cor = TIPO_COR[ev.type] || NAVY;
            const ehFalha = ev.type === 'fault' || ev.type === 'fault_active';

            dCell(row.getCell(1), RB.fmtDataHora(ev.time),          { bg, align: 'left' });
            dCell(row.getCell(2), ev.equipamento,                   { bg, align: 'left', bold: true });
            dCell(row.getCell(3), TIPO_LABEL[ev.type] || ev.type,   { bg, align: 'center', fg: cor, bold: true });

            const desc = RB.descricaoDoCodigo(ev.val, dicts);
            dCell(row.getCell(4), desc ? `${ev.val} — ${desc}` : ev.val,
                { bg, align: 'left', fg: ehFalha ? TIPO_COR.fault : NAVY, bold: ehFalha });

            const d = ev.detail || {};
            const num = v => (v != null && !isNaN(parseFloat(v))) ? +parseFloat(v) : null;
            [
                { v: num(d.current_a), fmt: NUM2 },
                { v: num(d.dc_v),      fmt: '0'  },
                { v: num(d.freq_hz),   fmt: NUM2 },
                { v: num(d.temp_c),    fmt: '0'  },
            ].forEach(({ v, fmt }, ci) => {
                dCell(row.getCell(5 + ci), v === null ? '—' : v,
                    { bg, align: 'center', numFmt: v === null ? undefined : fmt });
            });
        });

        if (todosEventos.length > MAX_EVENTOS_XLSX) {
            const n = 6 + exibidos.length + 1;
            wsEv.mergeCells(n, 1, n, evCols.length);
            const c = wsEv.getCell(n, 1);
            c.value = `Exibindo os ${MAX_EVENTOS_XLSX} eventos mais recentes de ${todosEventos.length}. ` +
                      `Para ver os demais, exporte um período menor ou o relatório por equipamento.`;
            c.font  = { italic: true, size: 10, color: { argb: 'FF8A94A6' } };
            c.alignment = { horizontal: 'left', vertical: 'middle' };
        }
    }

    // ── AutoFilter nas duas tabelas longas ───────────────────────────────────
    if (equipamentos.length) {
        wsRes.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: resCols.length } };
    }
    if (todosEventos.length) {
        wsEv.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: evCols.length } };
    }

    return wb;
}

// Índice de coluna → letra ('A', 'B', … 'AA'), necessário acima de 26 colunas
function colLetra(n) {
    let s = '';
    while (n > 0) {
        const r = (n - 1) % 26;
        s = String.fromCharCode(65 + r) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

// gerarXlsxSemanal é o nome antigo; a mesma função monta os dois períodos.
module.exports = { gerarXlsxRelatorio, gerarXlsxSemanal: gerarXlsxRelatorio };
