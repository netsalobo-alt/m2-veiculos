const { db } = require('./db');
const { today, brl, dataBR, descVeiculo, CATEGORIAS, diasEntre } = require('./util');
const { bad } = require('./routes-cadastros');
const { enrich } = require('./routes-estoque');
const { relatorioPDF } = require('./pdf');

// categorias de saída em grupos (o formulário mostra assim); as de "Veículos e vendas" e "Sócios" costumam nascer sozinhas
const GRUPOS_SAIDA = [
  ['Despesas da loja', ['Aluguel', 'Água, luz e internet', 'Telefone', 'Manutenção da loja', 'Limpeza e copa', 'Material de escritório', 'Combustível', 'Estacionamento', 'Marketing e anúncios', 'Despachante / documentação', 'Impostos e taxas', 'Tarifas bancárias', 'Outras despesas']],
  ['Pessoal', ['Salários e encargos', 'Adiantamento salarial', 'Pró-labore', 'Vale-transporte', 'Vale-refeição', 'Comissões']],
  ['Financeiro', ['Juros e multas', 'Empréstimos e financiamentos']],
  ['Veículos e vendas', ['Compra de veículos', 'Custos de veículos', 'Repasse a consignante']],
  ['Sócios', ['Repasse a sócios', 'Restituição a sócios']],
];
const CATS = {
  entrada: ['Venda de veículos', 'Retorno de financiamento', 'Serviços / despachante', 'Aporte de sócios', 'Adiantamento de sócios', 'Empréstimos', 'Outras receitas'],
  saida: GRUPOS_SAIDA.flatMap(([, itens]) => itens),
};
const firstOfMonth = () => today().slice(0, 8) + '01';
const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1).replace('.', ',')}%` : '–');

function saldoContas(ate) {
  return db.prepare(`SELECT c.*, c.saldo_inicial
      + COALESCE((SELECT SUM(CASE WHEN tipo='entrada' THEN valor ELSE -valor END) FROM lancamentos l WHERE l.conta_id=c.id AND l.status='pago' ${ate ? 'AND l.data_pagamento<=?' : ''}),0) saldo
    FROM contas c WHERE c.ativo=1 ORDER BY c.id`).all(...(ate ? [ate] : []));
}

// ---------- dados dos relatórios ----------
function relVendas(de, ate) {
  const rows = db.prepare(`SELECT s.*, c.nome cliente, u.nome vendedor FROM vendas s JOIN pessoas c ON c.id=s.cliente_id LEFT JOIN users u ON u.id=s.vendedor_id
    WHERE s.status='concluida' AND s.data_venda BETWEEN ? AND ? ORDER BY s.data_venda`).all(de, ate);
  const linhas = rows.map((s) => {
    const v = enrich(db.prepare('SELECT * FROM veiculos WHERE id=?').get(s.veiculo_id));
    const lucro = s.valor_venda - v.custo_total - (s.comissao_valor || 0);
    return { id: s.id, veiculo_id: v.id, origem: v.origem || 'compra', data_entrada: v.data_entrada, data: s.data_venda, veiculo: descVeiculo(v), modelo: [v.marca, v.modelo].filter(Boolean).join(' '), placa: v.placa, categoria: v.categoria, cliente: s.cliente, vendedor: s.vendedor || '', valor: s.valor_venda, compra: v.valor_compra, custos: v.custos_total, comissao: s.comissao_valor || 0, lucro, dias: v.dias_patio, fipe: v.fipe_valor };
  });
  const tot = linhas.reduce((a, l) => ({ valor: a.valor + l.valor, compra: a.compra + l.compra, custos: a.custos + l.custos, comissao: a.comissao + l.comissao, lucro: a.lucro + l.lucro, dias: a.dias + l.dias }), { valor: 0, compra: 0, custos: 0, comissao: 0, lucro: 0, dias: 0 });
  const agrupa = (key) => Object.values(linhas.reduce((m, l) => {
    const k = l[key] || '–';
    m[k] = m[k] || { nome: key === 'categoria' ? CATEGORIAS[k] || k : k, qtd: 0, valor: 0, lucro: 0 };
    m[k].qtd++; m[k].valor += l.valor; m[k].lucro += l.lucro;
    return m;
  }, {}));
  return { linhas, total: tot, qtd: linhas.length, ticket: linhas.length ? tot.valor / linhas.length : 0, tempo_medio: linhas.length ? tot.dias / linhas.length : 0, por_vendedor: agrupa('vendedor'), por_categoria: agrupa('categoria') };
}

function relFinanceiro(de, ate) {
  const realizados = db.prepare(`SELECT tipo, categoria, SUM(valor) total, COUNT(*) n FROM lancamentos WHERE status='pago' AND data_pagamento BETWEEN ? AND ? GROUP BY tipo, categoria ORDER BY tipo, total DESC`).all(de, ate);
  const ent = realizados.filter((r) => r.tipo === 'entrada'), sai = realizados.filter((r) => r.tipo === 'saida');
  const sum = (a) => a.reduce((x, r) => x + r.total, 0);
  // DRE por competência (vendas do período)
  const vendas = relVendas(de, ate);
  const despesas = db.prepare(`SELECT categoria, SUM(valor) total FROM lancamentos WHERE tipo='saida' AND status!='cancelado' AND vencimento BETWEEN ? AND ?
    AND categoria NOT IN ('Compra de veículos','Repasse a consignante','Custos de veículos','Comissões','Repasse a sócios','Restituição a sócios') GROUP BY categoria ORDER BY total DESC`).all(de, ate);
  const outrasRec = db.prepare(`SELECT categoria, SUM(valor) total FROM lancamentos WHERE tipo='entrada' AND status!='cancelado' AND vencimento BETWEEN ? AND ?
    AND categoria NOT IN ('Venda de veículos','Aporte de sócios','Adiantamento de sócios') GROUP BY categoria ORDER BY total DESC`).all(de, ate);
  const despTotal = sum(despesas), outrasTotal = sum(outrasRec);
  const cmv = vendas.total.compra + vendas.total.custos;
  const dre = {
    receita_vendas: vendas.total.valor, cmv, lucro_bruto: vendas.total.valor - cmv, comissoes: vendas.total.comissao,
    outras_receitas: outrasTotal, despesas_operacionais: despTotal,
    resultado: vendas.total.valor - cmv - vendas.total.comissao + outrasTotal - despTotal,
    despesas, outras: outrasRec,
  };
  const pendentes = db.prepare(`SELECT tipo, SUM(valor) total, COUNT(*) n FROM lancamentos WHERE status='pendente' GROUP BY tipo`).all();
  return { socios: relSocios(de, ate), entradas: ent, saidas: sai, total_entradas: sum(ent), total_saidas: sum(sai), saldo: sum(ent) - sum(sai), dre, pendentes, contas: saldoContas(ate) };
}

// movimentos de sócios no período (pela data do pagamento). Ficam fora do resultado: são capital, não receita nem despesa.
const CATS_SOCIOS = { 'Aporte de sócios': 'aportes', 'Adiantamento de sócios': 'adiantamentos', 'Restituição a sócios': 'restituicoes', 'Repasse a sócios': 'repasses' };
function relSocios(de, ate) {
  const rows = db.prepare(`SELECT l.socio_id, s.nome, s.loja, l.categoria, SUM(l.valor) t, COUNT(*) n FROM lancamentos l LEFT JOIN socios s ON s.id=l.socio_id
    WHERE l.status='pago' AND l.data_pagamento BETWEEN ? AND ? AND l.categoria IN (${Object.keys(CATS_SOCIOS).map(() => '?').join(',')})
    GROUP BY l.socio_id, l.categoria`).all(de, ate, ...Object.keys(CATS_SOCIOS));
  const pend = Object.fromEntries(db.prepare(`SELECT socio_id, SUM(valor) t FROM lancamentos WHERE status='pendente' AND categoria='Restituição a sócios' GROUP BY socio_id`).all().map((r) => [r.socio_id, r.t]));
  const m = new Map();
  const novo = (id, nome) => ({ socio_id: id, nome: nome || 'Sem sócio identificado', aportes: 0, adiantamentos: 0, restituicoes: 0, repasses: 0, lancamentos: 0, a_restituir: 0 });
  rows.forEach((r) => {
    const o = m.get(r.socio_id) || novo(r.socio_id, r.nome);
    o[CATS_SOCIOS[r.categoria]] += r.t; o.lancamentos += r.n; m.set(r.socio_id, o);
  });
  Object.entries(pend).forEach(([id, t]) => {
    const k = id === 'null' ? null : Number(id);
    if (!m.has(k)) { const s = k ? db.prepare('SELECT nome FROM socios WHERE id=?').get(k) : null; m.set(k, novo(k, s && s.nome)); }
    m.get(k).a_restituir = t;
  });
  const linhas = [...m.values()].map((o) => ({ ...o, liquido: o.aportes + o.adiantamentos - o.restituicoes - o.repasses }))
    .sort((a, b) => (a.socio_id == null) - (b.socio_id == null) || b.aportes - a.aportes || a.nome.localeCompare(b.nome));
  const total = linhas.reduce((a, o) => { ['aportes', 'adiantamentos', 'restituicoes', 'repasses', 'liquido', 'a_restituir'].forEach((k) => { a[k] += o[k]; }); return a; },
    { aportes: 0, adiantamentos: 0, restituicoes: 0, repasses: 0, liquido: 0, a_restituir: 0 });
  return { linhas, total };
}

// ---------- DRE gerencial: mês a mês no ano, por competência ----------
// Vendas pela data da venda (receita, custo do carro e comissão); despesas e outras receitas pelo vencimento.
// Movimentos de sócios, compras/custos de veículos (já no custo dos vendidos) e empréstimos ficam fora.
const GRUPOS_DESPESA = [
  ['pessoal', 'Pessoal', ['Salários e encargos', 'Adiantamento salarial', 'Pró-labore']],
  ['ocupacao', 'Ocupação e estrutura', ['Aluguel', 'Água, luz e internet', 'Manutenção da loja']],
  ['comercial', 'Comercial e marketing', ['Marketing e anúncios']],
  ['impostos', 'Impostos e taxas', ['Impostos e taxas']],
  ['financeiras', 'Despesas financeiras', ['Tarifas bancárias']],
  ['administrativas', 'Administrativas e outras', ['Despachante / documentação', 'Outras despesas']],
];
const FORA_DESPESA = ['Compra de veículos', 'Repasse a consignante', 'Custos de veículos', 'Comissões', 'Repasse a sócios', 'Restituição a sócios'];
const FORA_RECEITA = ['Venda de veículos', 'Aporte de sócios', 'Adiantamento de sócios', 'Empréstimos'];
function relDreGerencial(ano) {
  const meses = Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);
  const idx = Object.fromEntries(meses.map((m, i) => [m, i]));
  const zero = () => Array(12).fill(0);
  const soma = (a) => Math.round(a.reduce((x, y) => x + y, 0) * 100) / 100;
  // vendas do ano
  const vendas = relVendas(`${ano}-01-01`, `${ano}-12-31`).linhas;
  const rec = zero(), cmv = zero(), com = zero(), qtd = zero(), dias = zero();
  vendas.forEach((v) => { const i = idx[v.data.slice(0, 7)]; if (i == null) return; rec[i] += v.valor; cmv[i] += v.compra + v.custos; com[i] += v.comissao; qtd[i]++; dias[i] += v.dias; });
  // despesas e outras receitas por categoria
  const mov = db.prepare(`SELECT tipo, COALESCE(categoria,'Sem categoria') categoria, substr(vencimento,1,7) mes, SUM(valor) t FROM lancamentos
    WHERE status!='cancelado' AND vencimento BETWEEN ? AND ? GROUP BY tipo, categoria, mes`).all(`${ano}-01-01`, `${ano}-12-31`);
  const outras = {}, desp = {};
  mov.forEach((r) => {
    const i = idx[r.mes]; if (i == null) return;
    if (r.tipo === 'entrada' && !FORA_RECEITA.includes(r.categoria)) (outras[r.categoria] = outras[r.categoria] || zero())[i] += r.t;
    if (r.tipo === 'saida' && !FORA_DESPESA.includes(r.categoria)) (desp[r.categoria] = desp[r.categoria] || zero())[i] += r.t;
  });
  const conhecidas = GRUPOS_DESPESA.flatMap((g) => g[2]);
  const grupos = GRUPOS_DESPESA.map(([key, label, cats]) => {
    const itens = Object.keys(desp).filter((c) => (key === 'administrativas' ? cats.includes(c) || !conhecidas.includes(c) : cats.includes(c))).sort()
      .map((c) => ({ label: c, valores: desp[c] }));
    const valores = zero(); itens.forEach((it) => it.valores.forEach((v, i) => { valores[i] += v; }));
    return { key, label, valores, itens };
  }).filter((g) => g.itens.length);
  const outrasItens = Object.keys(outras).sort().map((c) => ({ label: c, valores: outras[c] }));
  const outrasTot = zero(); outrasItens.forEach((it) => it.valores.forEach((v, i) => { outrasTot[i] += v; }));
  const despTot = zero(); grupos.forEach((g) => g.valores.forEach((v, i) => { despTot[i] += v; }));
  const op = (f) => meses.map((_, i) => f(i));
  const bruto = op((i) => rec[i] - cmv[i]);
  const contrib = op((i) => bruto[i] - com[i]);
  const operacional = op((i) => contrib[i] + outrasTot[i] - despTot[i]);
  const L = (key, label, tipo, valores, itens) => ({ key, label, tipo, valores: valores.map((v) => Math.round(v * 100) / 100), total: soma(valores), itens: itens && itens.map((it) => ({ ...it, valores: it.valores.map((v) => Math.round(v * 100) / 100), total: soma(it.valores) })) });
  const linhas = [
    L('receita', '(+) Receita com vendas de veículos', 'item', rec),
    L('cmv', '(–) Custo dos veículos vendidos (compra + preparação)', 'item', rec.map((_, i) => -cmv[i])),
    L('bruto', '(=) Lucro bruto', 'subtotal', bruto),
    L('comissoes', '(–) Comissões de venda', 'item', com.map((v) => -v)),
    L('contribuicao', '(=) Margem de contribuição', 'subtotal', contrib),
    L('outras', '(+) Outras receitas', 'grupo', outrasTot, outrasItens),
    ...grupos.map((g) => L(g.key, `(–) ${g.label}`, 'grupo', g.valores.map((v) => -v), g.itens.map((it) => ({ ...it, valores: it.valores.map((v) => -v) })))),
    L('despesas', '(=) Total de despesas operacionais', 'subtotal', despTot.map((v) => -v)),
    L('resultado', '(=) Resultado do período', 'resultado', operacional),
  ];
  const recTotal = soma(rec);
  linhas.forEach((l) => { l.pct = recTotal ? (l.total / recTotal) * 100 : null; (l.itens || []).forEach((it) => { it.pct = recTotal ? (it.total / recTotal) * 100 : null; }); });
  // indicadores
  const qT = qtd.reduce((a, b) => a + b, 0), brutoT = soma(bruto), despT = soma(despTot), comT = soma(com), outrasT = soma(outrasTot);
  const lucroMedio = qT ? brutoT / qT : 0;
  const mesesComDado = meses.filter((m, i) => m <= today().slice(0, 7) && (rec[i] || despTot[i] || outrasTot[i])).length || 1;
  const indicadores = {
    vendidos: qtd, vendidos_total: qT,
    ticket: op((i) => (qtd[i] ? rec[i] / qtd[i] : null)), ticket_total: qT ? recTotal / qT : null,
    lucro_bruto_medio: op((i) => (qtd[i] ? bruto[i] / qtd[i] : null)), lucro_bruto_medio_total: qT ? lucroMedio : null,
    margem_bruta: op((i) => (rec[i] ? (bruto[i] / rec[i]) * 100 : null)), margem_bruta_total: recTotal ? (brutoT / recTotal) * 100 : null,
    margem_liquida: op((i) => (rec[i] ? (operacional[i] / rec[i]) * 100 : null)), margem_liquida_total: recTotal ? (soma(operacional) / recTotal) * 100 : null,
    dias_patio: op((i) => (qtd[i] ? dias[i] / qtd[i] : null)), dias_patio_total: qT ? dias.reduce((a, b) => a + b, 0) / qT : null,
    despesa_media_mes: despT / mesesComDado,
    // quantos carros por mês pagam as despesas, com o lucro médio por carro (já sem comissão)
    ponto_equilibrio: qT && (brutoT - comT) > 0 ? Math.max(0, (despT - outrasT) / mesesComDado) / ((brutoT - comT) / qT) : null,
  };
  return { ano, meses, linhas, indicadores, receita_total: recTotal, resultado_total: soma(operacional) };
}

function relEstoque() {
  const rows = db.prepare("SELECT * FROM veiculos WHERE status NOT IN ('vendido','devolvido') ORDER BY data_entrada").all().map(enrich);
  const faixas = [['0–30 dias', 0, 30], ['31–60 dias', 31, 60], ['61–90 dias', 61, 90], ['Mais de 90 dias', 91, 1e9]].map(([nome, a, b]) => {
    const l = rows.filter((r) => r.dias_patio >= a && r.dias_patio <= b);
    return { nome, qtd: l.length, investido: l.reduce((x, r) => x + r.capital, 0) };
  });
  const tot = rows.reduce((a, r) => ({ investido: a.investido + r.capital, anunciado: a.anunciado + (r.preco_venda || 0), fipe: a.fipe + (r.fipe_valor || 0), dias: a.dias + r.dias_patio }), { investido: 0, anunciado: 0, fipe: 0, dias: 0 });
  return { linhas: rows, faixas, total: tot, qtd: rows.length, tempo_medio: rows.length ? tot.dias / rows.length : 0 };
}

function csv(res, nome, header, rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const num = (v) => (typeof v === 'number' ? v.toFixed(2).replace('.', ',') : v);
  const body = [header, ...rows].map((r) => r.map((c) => esc(num(c))).join(';')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${nome}.csv"`);
  res.send('﻿' + body);
}
async function pdf(res, nome, opts) {
  const buf = await relatorioPDF(opts);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${nome}.pdf"`);
  res.send(buf);
}

module.exports = function (api, can) {
  // ---------- contas ----------
  api.get('/contas', can('financeiro'), (req, res) => res.json(saldoContas()));
  api.post('/contas', can('financeiro'), (req, res) => {
    const { nome, tipo, saldo_inicial } = req.body || {};
    if (!nome) throw bad('Informe o nome da conta.');
    res.json({ id: db.prepare('INSERT INTO contas(nome,tipo,saldo_inicial) VALUES (?,?,?)').run(nome, tipo || 'banco', Number(saldo_inicial) || 0).lastInsertRowid });
  });
  api.put('/contas/:id', can('financeiro'), (req, res) => {
    const { nome, tipo, saldo_inicial, ativo } = req.body || {};
    db.prepare('UPDATE contas SET nome=COALESCE(?,nome), tipo=COALESCE(?,tipo), saldo_inicial=COALESCE(?,saldo_inicial), ativo=COALESCE(?,ativo) WHERE id=?')
      .run(nome || null, tipo || null, saldo_inicial == null ? null : Number(saldo_inicial), ativo == null ? null : ativo ? 1 : 0, req.params.id);
    res.json({ ok: true });
  });

  // ---------- lançamentos ----------
  api.get('/financeiro/categorias', can('financeiro'), (req, res) => {
    const extra = db.prepare('SELECT DISTINCT tipo, categoria FROM lancamentos WHERE categoria IS NOT NULL').all();
    const out = { entrada: [...CATS.entrada], saida: [...CATS.saida] };
    const novas = { entrada: [], saida: [] }; // criadas pelo usuário
    extra.forEach((e) => { if (!out[e.tipo].includes(e.categoria)) { out[e.tipo].push(e.categoria); novas[e.tipo].push(e.categoria); } });
    out.grupos = {
      saida: [...GRUPOS_SAIDA.map(([grupo, itens]) => ({ grupo, itens })), ...(novas.saida.length ? [{ grupo: 'Criadas por você', itens: novas.saida.sort() }] : [])],
      entrada: [{ grupo: 'Entradas', itens: [...CATS.entrada, ...novas.entrada.sort()] }],
    };
    out.veiculo = require('./recibo').CATEGORIAS; // custo de um veículo
    res.json(out);
  });
  // lista de lançamentos com os filtros da tela (usada pela lista e pela exportação)
  function listarLanc(q, lim = 5000) {
    const w = ['1=1'], p = [];
    const campo = q.por === 'pagamento' ? "COALESCE(l.data_pagamento,l.vencimento)" : 'l.vencimento';
    if (q.de) { w.push(`${campo}>=?`); p.push(q.de); }
    if (q.ate) { w.push(`${campo}<=?`); p.push(q.ate); }
    if (q.tipo) { w.push('l.tipo=?'); p.push(q.tipo); }
    if (q.status === 'vencido') { w.push("l.status='pendente' AND l.vencimento<?"); p.push(today()); }
    else if (q.status) { w.push('l.status=?'); p.push(q.status); }
    else w.push("l.status!='cancelado'");
    if (q.conta_id) { w.push('l.conta_id=?'); p.push(q.conta_id); }
    if (q.categoria) { w.push('l.categoria=?'); p.push(q.categoria); }
    if (q.forma) { w.push('l.forma=?'); p.push(q.forma); }
    // busca na descrição, categoria e em quem recebe/paga (cliente/fornecedor, funcionário, sócio)
    if (q.q) { w.push("(l.descricao LIKE ? OR IFNULL(l.categoria,'') LIKE ? OR IFNULL(p.nome,'') LIKE ? OR IFNULL(fu.nome,'') LIKE ? OR IFNULL(so.nome,'') LIKE ? OR IFNULL(ps.nome,'') LIKE ? OR IFNULL(l.documento,'') LIKE ?)"); p.push(...Array(7).fill(`%${q.q}%`)); }
    return db.prepare(`SELECT l.*, c.nome conta_nome, p.nome pessoa_nome, p.cpf_cnpj pessoa_doc, ps.nome pago_socio_nome, fu.nome funcionario_nome, so.nome socio_nome,
        TRIM(IFNULL(v.marca,'')||' '||IFNULL(v.modelo,'')||' '||IFNULL(v.versao,'')) veiculo_nome, v.placa veiculo_placa
      FROM lancamentos l LEFT JOIN contas c ON c.id=l.conta_id LEFT JOIN pessoas p ON p.id=l.pessoa_id LEFT JOIN socios ps ON ps.id=l.pago_socio_id LEFT JOIN funcionarios fu ON fu.id=l.funcionario_id LEFT JOIN socios so ON so.id=l.socio_id
        LEFT JOIN veiculos v ON v.id=l.veiculo_id
      WHERE ${w.join(' AND ')} ORDER BY ${campo} DESC, l.id DESC LIMIT ${lim}`).all(...p);
  }
  api.get('/lancamentos', can('financeiro'), (req, res) => res.json(listarLanc(req.query)));

  // exportar para Excel (.xlsx) o que está filtrado na tela: um modelo para a pagar e outro para a receber
  api.get('/lancamentos/exportar', can('financeiro'), async (req, res) => {
    const ExcelJS = require('exceljs');
    const hoje = today();
    let rows = listarLanc(req.query, 50000);
    const sit = (l) => (l.status === 'pago' ? (l.tipo === 'entrada' ? 'Recebido' : 'Pago') : l.vencimento < hoje ? 'Vencido' : l.vencimento === hoje ? 'Vence hoje' : (l.tipo === 'entrada' ? 'A receber' : 'A pagar'));
    const sitKey = (l) => (l.status === 'pago' ? 'pago' : l.vencimento < hoje ? 'vencido' : l.vencimento === hoje ? 'hoje' : 'avencer');
    if (req.query.situacao) rows = rows.filter((l) => sitKey(l) === req.query.situacao);
    const grupoDe = {}; GRUPOS_SAIDA.forEach(([g, itens]) => itens.forEach((c) => { grupoDe[c] = g; }));
    const FORMAS = { pix: 'PIX', dinheiro: 'Dinheiro', transferencia: 'Transferência', ted: 'TED', boleto: 'Boleto', cartao_credito: 'Cartão de crédito', cartao_debito: 'Cartão de débito', cheque: 'Cheque', financiamento: 'Financiamento', troca: 'Veículo na troca', outro: 'Outro' };
    const d = (s) => (s ? new Date(s + 'T12:00:00') : null);
    const atraso = (l) => (l.status !== 'pago' && l.vencimento < hoje ? Math.round((d(hoje) - d(l.vencimento)) / 864e5) : l.status === 'pago' && l.data_pagamento > l.vencimento ? Math.round((d(l.data_pagamento) - d(l.vencimento)) / 864e5) : 0);
    const quem = (l) => l.pessoa_nome || l.funcionario_nome || l.socio_nome || '';
    const base = (l, ent) => ({
      id: l.id, venc: d(l.vencimento), pag: d(l.data_pagamento), sit: sit(l), atraso: atraso(l), desc: l.descricao, quem: quem(l), doc: l.pessoa_doc || '',
      cat: l.categoria || '', grupo: ent ? 'Entradas' : (grupoDe[l.categoria] || (l.categoria ? 'Criadas por você' : '')),
      veic: l.veiculo_nome || '', placa: l.veiculo_placa || '', numdoc: l.documento || '', conta: l.conta_nome || '', forma: FORMAS[l.forma] || l.forma || '',
      valor: Math.round(((l.valor || 0) - (l.juros || 0)) * 100) / 100, juros: l.juros || 0, total: l.valor || 0,
      pago: l.status === 'pago' ? l.valor : 0, aberto: l.status === 'pago' ? 0 : l.valor,
      venda: l.venda_id || null, fixa: l.conta_fixa_id ? 'Sim' : '', socio: l.pago_socio_nome ? `${l.pago_socio_nome} (${l.pago_socio_modo === 'aporte' ? 'aporte' : 'a restituir'})` : '', obs: l.observacoes || '',
      mes: l.vencimento ? l.vencimento.slice(0, 7) : '',
    });
    const COL = {
      saida: [['ID', 'id', 8], ['Vencimento', 'venc', 12, 'd'], ['Data do pagamento', 'pag', 14, 'd'], ['Mês do vencimento', 'mes', 12], ['Situação', 'sit', 12], ['Dias de atraso', 'atraso', 10],
        ['Descrição', 'desc', 40], ['Fornecedor / favorecido', 'quem', 30], ['CPF/CNPJ', 'doc', 18], ['Categoria', 'cat', 24], ['Grupo', 'grupo', 18], ['Veículo', 'veic', 26], ['Placa', 'placa', 10],
        ['Nº do documento', 'numdoc', 16], ['Conta', 'conta', 18], ['Forma', 'forma', 14], ['Valor', 'valor', 14, 'm'], ['Juros / multa', 'juros', 12, 'm'], ['Total', 'total', 14, 'm'],
        ['Pago', 'pago', 14, 'm'], ['Em aberto', 'aberto', 14, 'm'], ['Conta fixa', 'fixa', 10], ['Pago por sócio', 'socio', 24], ['Observações', 'obs', 50]],
      entrada: [['ID', 'id', 8], ['Vencimento', 'venc', 12, 'd'], ['Data do recebimento', 'pag', 14, 'd'], ['Mês do vencimento', 'mes', 12], ['Situação', 'sit', 12], ['Dias de atraso', 'atraso', 10],
        ['Descrição', 'desc', 40], ['Cliente / pagador', 'quem', 30], ['CPF/CNPJ', 'doc', 18], ['Categoria', 'cat', 24], ['Venda nº', 'venda', 9], ['Veículo', 'veic', 26], ['Placa', 'placa', 10],
        ['Nº do documento', 'numdoc', 16], ['Conta', 'conta', 18], ['Forma', 'forma', 14], ['Valor', 'total', 14, 'm'], ['Recebido', 'pago', 14, 'm'], ['A receber', 'aberto', 14, 'm'],
        ['Conta fixa', 'fixa', 10], ['Observações', 'obs', 50]],
    };
    const wb = new ExcelJS.Workbook();
    wb.creator = 'M2 Seminovos'; wb.created = new Date();
    const tipos = req.query.tipo ? [req.query.tipo] : ['saida', 'entrada'];
    for (const tipo of tipos) {
      const ent = tipo === 'entrada', cols = COL[tipo];
      const ws = wb.addWorksheet(ent ? 'Contas a receber' : 'Contas a pagar', { views: [{ state: 'frozen', ySplit: 1 }] });
      const dados = rows.filter((l) => l.tipo === tipo).sort((a, b) => (a.vencimento || '').localeCompare(b.vencimento || '') || a.id - b.id).map((l) => base(l, ent));
      ws.columns = cols.map(([, key, width]) => ({ key, width }));
      // tabela do Excel: filtro em cada coluna e nome fixo para Power BI / tabela dinâmica
      ws.addTable({
        name: ent ? 'ContasReceber' : 'ContasPagar', ref: 'A1', headerRow: true, totalsRow: false,
        style: { theme: 'TableStyleMedium2', showRowStripes: true },
        columns: cols.map(([name]) => ({ name, filterButton: true })),
        rows: dados.length ? dados.map((r) => cols.map(([, k]) => (r[k] === '' ? null : r[k]))) : [cols.map(() => null)],
      });
      cols.forEach(([, , , fmt], i) => {
        const c = ws.getColumn(i + 1);
        if (fmt === 'd') c.numFmt = 'dd/mm/yyyy';
        if (fmt === 'm') c.numFmt = '#,##0.00';
      });
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    }
    // aba com os filtros usados, para saber de onde vieram os números
    const info = wb.addWorksheet('Filtros');
    info.columns = [{ width: 22 }, { width: 40 }];
    const contaNome = req.query.conta_id ? (db.prepare('SELECT nome FROM contas WHERE id=?').get(req.query.conta_id) || {}).nome : '';
    const SIT = { pago: 'Pagos / recebidos', vencido: 'Vencidos', hoje: 'Vencem hoje', avencer: 'A vencer' };
    [['Gerado em', new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })], ['Tipo', req.query.tipo === 'entrada' ? 'A receber' : req.query.tipo === 'saida' ? 'A pagar' : 'A pagar e a receber'],
      ['Período (data do pagamento ou vencimento)', `${req.query.de ? req.query.de.split('-').reverse().join('/') : 'início'} a ${req.query.ate ? req.query.ate.split('-').reverse().join('/') : 'hoje em diante'}`],
      ['Situação', SIT[req.query.situacao] || 'Todas'], ['Busca', req.query.q || '—'], ['Categoria', req.query.categoria || 'Todas'], ['Conta', contaNome || 'Todas'], ['Forma', FORMAS[req.query.forma] || 'Todas'], ['Lançamentos', rows.length]]
      .forEach((r) => info.addRow(r));
    info.getColumn(1).font = { bold: true };
    const nome = `${req.query.tipo === 'entrada' ? 'contas_a_receber' : req.query.tipo === 'saida' ? 'contas_a_pagar' : 'contas_pagar_receber'}_${req.query.de || 'inicio'}_${req.query.ate || 'fim'}`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nome}.xlsx"`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  });

  // vários lançamentos de uma vez (contas do mês, notas de um fornecedor…); tudo ou nada
  api.post('/lancamentos/lote', can('financeiro'), (req, res) => {
    const b = req.body || {};
    if (!['entrada', 'saida'].includes(b.tipo)) throw bad('Tipo inválido.');
    const itens = Array.isArray(b.itens) ? b.itens : [];
    if (!itens.length) throw bad('Inclua ao menos um lançamento.');
    if (itens.length > 200) throw bad('No máximo 200 lançamentos por vez.');
    itens.forEach((x, i) => {
      if (!String(x.descricao || '').trim()) throw bad(`Linha ${i + 1}: informe a descrição.`);
      if (!(Number(x.valor) > 0)) throw bad(`Linha ${i + 1}: informe o valor.`);
      if (x.veiculo_id && (b.tipo !== 'saida' || !req.user.perms.includes('custos'))) throw bad(`Linha ${i + 1}: sem permissão para lançar custo de veículo.`);
    });
    const ins = db.prepare(`INSERT INTO lancamentos(tipo,descricao,categoria,valor,vencimento,data_pagamento,status,conta_id,forma,pessoa_id,observacoes,criado_por,documento,juros) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const { criarCusto } = require('./routes-estoque');
    let n = 0, total = 0;
    db.transaction(() => {
      for (const x of itens) {
        const venc = x.vencimento || today(), pago = x.status === 'pago';
        const juros = b.tipo === 'saida' ? Math.max(0, Math.round((Number(x.juros) || 0) * 100) / 100) : 0;
        const valor = Number(x.valor) + juros, doc = String(x.documento || '').trim() || null;
        const lanc = { conta_id: x.conta_id, forma: x.forma, data_pagamento: x.data_pagamento || venc, pessoa_id: x.pessoa_id, observacoes: x.observacoes, documento: doc, juros };
        if (x.veiculo_id) {
          const quem = x.pessoa_id ? (db.prepare('SELECT nome FROM pessoas WHERE id=?').get(x.pessoa_id) || {}).nome : '';
          criarCusto(x.veiculo_id, { data: venc, categoria: x.categoria || 'Outros', descricao: String(x.descricao).trim(), fornecedor: quem || '', valor, pago, lanc }, req.user.id);
        } else {
          ins.run(b.tipo, String(x.descricao).trim(), x.categoria || null, valor, venc, pago ? (x.data_pagamento || venc) : null, pago ? 'pago' : 'pendente',
            Number(x.conta_id) || null, x.forma || null, Number(x.pessoa_id) || null, String(x.observacoes || '').trim() || null, req.user.id, doc, juros);
        }
        n++; total += valor;
      }
    })();
    res.json({ ok: true, n, total: Math.round(total * 100) / 100 });
  });
  api.post('/lancamentos', can('financeiro'), (req, res) => {
    const b = req.body || {};
    if (!['entrada', 'saida'].includes(b.tipo)) throw bad('Tipo inválido.');
    if (!b.descricao || !(Number(b.valor) > 0)) throw bad('Informe descrição e valor.');
    const parcelas = Math.max(1, Math.min(60, Number(b.parcelas) || 1));
    const ins = db.prepare(`INSERT INTO lancamentos(tipo,descricao,categoria,valor,vencimento,data_pagamento,status,conta_id,forma,pessoa_id,veiculo_id,observacoes,funcionario_id,criado_por,documento,juros) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const juros = Math.max(0, Math.round((Number(b.juros) || 0) * 100) / 100);
    const funcId = Number(b.funcionario_id) || null;
    const socioId = b.tipo === 'saida' && b.status === 'pago' ? Number(b.pago_socio_id) || null : null;
    db.transaction(() => {
      for (let i = 0; i < parcelas; i++) {
        const d = new Date((b.vencimento || today()) + 'T12:00:00');
        d.setMonth(d.getMonth() + i);
        const venc = d.toISOString().slice(0, 10);
        const pago = i === 0 && b.status === 'pago';
        const r = ins.run(b.tipo, parcelas > 1 ? `${b.descricao} (${i + 1}/${parcelas})` : b.descricao, b.categoria || null, Number(b.valor) + (i === 0 ? juros : 0), venc, pago ? b.data_pagamento || venc : null, pago ? 'pago' : 'pendente', b.conta_id || null, b.forma || null, b.pessoa_id || null, b.veiculo_id || null, b.observacoes || null, funcId, req.user.id, (String(b.documento || '').trim() || null), i === 0 ? juros : 0);
        // só a parcela já paga pode ter sido paga por um sócio
        if (pago && socioId) require('./routes-socios').pagarPorSocio(db.prepare('SELECT * FROM lancamentos WHERE id=?').get(r.lastInsertRowid), socioId, b.pago_socio_modo, req.user.id);
      }
    })();
    res.json({ ok: true });
  });
  api.put('/lancamentos/:id', can('financeiro'), (req, res) => {
    const b = req.body || {};
    const cur = db.prepare('SELECT * FROM lancamentos WHERE id=?').get(req.params.id);
    if (!cur) return res.status(404).end();
    const status = b.status || cur.status;
    const socios = require('./routes-socios');
    const socioId = Number(b.pago_socio_id) || null;
    if (cur.origem_id && (b.valor != null && Number(b.valor) !== cur.valor)) throw bad('Este lançamento nasceu de uma conta paga por sócio. Altere a conta de origem.');
    db.transaction(() => {
      // mudou de pago para pendente, mudou o valor ou trocou quem pagou: desfaz o que foi gerado e refaz se for o caso
      const refaz = cur.pago_socio_id && (status !== 'pago' || socioId !== cur.pago_socio_id || (b.pago_socio_modo && b.pago_socio_modo !== cur.pago_socio_modo) || (b.valor != null && Number(b.valor) !== cur.valor) || (b.pago_socio_id !== undefined && !socioId));
      if (refaz) socios.desfazerPagoPorSocio(cur);
      // juros/multa: o formulário manda o valor sem juros; o lançamento guarda o total que saiu do caixa
      const juros = b.juros === undefined ? (cur.juros || 0) : Math.max(0, Math.round((Number(b.juros) || 0) * 100) / 100);
      const valor = b.juros === undefined ? Number(b.valor ?? cur.valor) : Number(b.valor ?? (cur.valor - (cur.juros || 0))) + juros;
      db.prepare('UPDATE lancamentos SET documento=?, juros=? WHERE id=?').run(b.documento === undefined ? cur.documento : (String(b.documento || '').trim() || null), juros, cur.id);
      if (b.pessoa_id !== undefined) db.prepare('UPDATE lancamentos SET pessoa_id=? WHERE id=?').run(Number(b.pessoa_id) || null, cur.id);
      db.prepare('UPDATE lancamentos SET descricao=?, categoria=?, valor=?, vencimento=?, status=?, data_pagamento=?, conta_id=?, forma=?, observacoes=?, funcionario_id=? WHERE id=?')
        .run(b.descricao ?? cur.descricao, b.categoria ?? cur.categoria, valor, b.vencimento || cur.vencimento, status,
          status === 'pago' ? b.data_pagamento || cur.data_pagamento || today() : null, b.conta_id ?? cur.conta_id, b.forma ?? cur.forma, b.observacoes ?? cur.observacoes,
          b.funcionario_id === undefined ? cur.funcionario_id : Number(b.funcionario_id) || null, cur.id);
      const atual = db.prepare('SELECT * FROM lancamentos WHERE id=?').get(cur.id);
      // trocou a conta: as entradas de sócio que cobrem esta saída vão junto, para continuarem se anulando
      if (atual.conta_id !== cur.conta_id && atual.conta_id) {
        const up = (where, ...args) => db.prepare(`UPDATE lancamentos SET conta_id=? WHERE ${where}`).run(atual.conta_id, ...args);
        up("origem_id=? AND categoria!='Restituição a sócios'", cur.id);
        up('aporte_id IN (SELECT id FROM veiculo_aportes WHERE lancamento_id=?)', cur.id);
        if (cur.custo_id) up('aporte_id IN (SELECT id FROM veiculo_aportes WHERE custo_id=?)', cur.custo_id);
        if (cur.categoria === 'Compra de veículos' && cur.veiculo_id && !cur.venda_id) up("aporte_id IN (SELECT id FROM veiculo_aportes WHERE veiculo_id=? AND referente='compra' AND custo_id IS NULL AND lancamento_id IS NULL)", cur.veiculo_id);
      }
      if (status === 'pago' && socioId && (!cur.pago_socio_id || refaz)) socios.pagarPorSocio(atual, socioId, b.pago_socio_modo, req.user.id);
      else if (status === 'pago' && cur.pago_socio_id && !refaz && atual.data_pagamento !== cur.data_pagamento) {
        // só mudou a data: acompanha nos lançamentos gerados
        db.prepare(`UPDATE lancamentos SET vencimento=?, data_pagamento=CASE WHEN status='pago' THEN ? ELSE data_pagamento END
          WHERE origem_id=? AND NOT (categoria='Restituição a sócios' AND status='pago')`).run(atual.data_pagamento, atual.data_pagamento, cur.id);
      }
    })();
    if (cur.venda_id && cur.tipo === 'entrada') db.prepare('UPDATE venda_pagamentos SET pago=? WHERE venda_id=? AND valor=? AND vencimento=?').run(status === 'pago' ? 1 : 0, cur.venda_id, cur.valor, cur.vencimento);
    res.json({ ok: true });
  });
  api.delete('/lancamentos/:id', can('financeiro'), (req, res) => {
    const cur = db.prepare('SELECT * FROM lancamentos WHERE id=?').get(req.params.id);
    if (cur && (cur.custo_id || cur.venda_id || cur.categoria === 'Compra de veículos' && cur.veiculo_id)) throw bad('Este lançamento é gerado por um veículo, custo ou venda. Altere-o pela origem.');
    if (cur && cur.origem_id) throw bad('Este lançamento nasceu de uma conta paga por sócio. Estorne ou exclua a conta de origem.');
    db.transaction(() => {
      if (cur) require('./routes-socios').desfazerPagoPorSocio(cur);
      db.prepare('DELETE FROM lancamentos WHERE id=?').run(req.params.id);
    })();
    res.json({ ok: true });
  });

  api.get('/financeiro/resumo', can('financeiro'), (req, res) => {
    const de = req.query.de || firstOfMonth(), ate = req.query.ate || today();
    const real = db.prepare(`SELECT tipo, SUM(valor) t FROM lancamentos WHERE status='pago' AND data_pagamento BETWEEN ? AND ? GROUP BY tipo`).all(de, ate);
    const pend = db.prepare(`SELECT tipo, SUM(valor) t, SUM(CASE WHEN vencimento<? THEN valor ELSE 0 END) vencido FROM lancamentos WHERE status='pendente' GROUP BY tipo`).all(today());
    const g = (a, t, k = 't') => (a.find((r) => r.tipo === t) || {})[k] || 0;
    const contas = saldoContas();
    res.json({
      de, ate, contas, saldo_atual: contas.reduce((a, c) => a + c.saldo, 0),
      entradas: g(real, 'entrada'), saidas: g(real, 'saida'),
      a_receber: g(pend, 'entrada'), a_pagar: g(pend, 'saida'), receber_vencido: g(pend, 'entrada', 'vencido'), pagar_vencido: g(pend, 'saida', 'vencido'),
    });
  });

  // fluxo diário: realizado (data_pagamento) + previsto (vencimento de pendentes)
  api.get('/financeiro/fluxo', can('financeiro'), (req, res) => {
    const de = req.query.de || firstOfMonth();
    const ate = req.query.ate || (() => { const d = new Date(de + 'T12:00:00'); d.setMonth(d.getMonth() + 1, 0); return d.toISOString().slice(0, 10); })();
    const inicial = db.prepare('SELECT COALESCE(SUM(saldo_inicial),0) s FROM contas WHERE ativo=1').get().s
      + db.prepare(`SELECT COALESCE(SUM(CASE WHEN tipo='entrada' THEN valor ELSE -valor END),0) s FROM lancamentos WHERE status='pago' AND data_pagamento<?`).get(de).s;
    const rows = db.prepare(`SELECT COALESCE(CASE WHEN status='pago' THEN data_pagamento END, vencimento) dia, tipo, status, SUM(valor) t FROM lancamentos
      WHERE status!='cancelado' AND COALESCE(CASE WHEN status='pago' THEN data_pagamento END, vencimento) BETWEEN ? AND ? GROUP BY dia, tipo, status ORDER BY dia`).all(de, ate);
    const dias = {};
    rows.forEach((r) => {
      const d = (dias[r.dia] = dias[r.dia] || { dia: r.dia, entradas: 0, saidas: 0, entradas_prev: 0, saidas_prev: 0 });
      const k = (r.tipo === 'entrada' ? 'entradas' : 'saidas') + (r.status === 'pago' ? '' : '_prev');
      d[k] += r.t;
    });
    // pendentes vencidos antes do período entram no saldo previsto
    const atrasados = db.prepare(`SELECT COALESCE(SUM(CASE WHEN tipo='entrada' THEN valor ELSE -valor END),0) s FROM lancamentos WHERE status='pendente' AND vencimento<?`).get(de).s;
    let saldo = inicial, saldoPrev = inicial + atrasados;
    const lista = Object.values(dias).sort((a, b) => a.dia.localeCompare(b.dia)).map((d) => {
      saldo += d.entradas - d.saidas;
      saldoPrev += d.entradas - d.saidas + d.entradas_prev - d.saidas_prev;
      return { ...d, saldo, saldo_previsto: saldoPrev };
    });
    res.json({ de, ate, saldo_inicial: inicial, atrasados, dias: lista, saldo_final: saldo, saldo_final_previsto: lista.length ? saldoPrev : inicial + atrasados });
  });

  // ---------- dashboard ----------
  api.get('/dashboard', (req, res) => {
    const verCusto = req.user.perms.includes('custos');
    const est = relEstoque();
    const ini = firstOfMonth();
    const vm = relVendas(ini, today());
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const meses = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i);
      const a = ymd(d);
      const b = ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
      const r = relVendas(a, b);
      meses.push({ mes: a.slice(0, 7), qtd: r.qtd, valor: r.total.valor, lucro: verCusto ? r.total.lucro : null });
    }
    // mês anterior completo, para comparar
    const ant = meses[10];
    // últimos 12 meses: tempo médio para vender e modelos que mais dão resultado
    const d12 = new Date(); d12.setFullYear(d12.getFullYear() - 1); d12.setDate(d12.getDate() + 1);
    const v12 = relVendas(ymd(d12), today());
    const modelos = Object.values(v12.linhas.reduce((m, l) => {
      const k = l.modelo || l.veiculo;
      m[k] = m[k] || { modelo: k, qtd: 0, valor: 0, lucro: 0, dias: 0 };
      m[k].qtd++; m[k].valor += l.valor; m[k].lucro += l.lucro; m[k].dias += l.dias;
      return m;
    }, {})).map((x) => ({ modelo: x.modelo, qtd: x.qtd, valor: x.valor, lucro: verCusto ? x.lucro : null, lucro_medio: verCusto ? x.lucro / x.qtd : null, dias: Math.round(x.dias / x.qtd) }))
      .sort((a, b) => (verCusto ? b.lucro - a.lucro : b.qtd - a.qtd || b.valor - a.valor)).slice(0, 6);
    const porCat = ['carro', 'moto', 'bike'].map((c) => ({ categoria: c, qtd: est.linhas.filter((v) => v.categoria === c).length }));
    const curto = (v) => ({ id: v.id, descricao: descVeiculo(v), placa: v.placa, dias: v.dias_patio, preco: v.preco_venda, fipe: v.fipe_valor, investido: verCusto ? v.capital : null, origem: v.origem, status: v.status });
    const parados = est.linhas.filter((v) => v.dias_patio > 60).sort((a, b) => b.dias_patio - a.dias_patio).slice(0, 8).map(curto);
    const antigos = [...est.linhas].sort((a, b) => b.dias_patio - a.dias_patio).slice(0, 5).map(curto);
    // pede atenção: o que impede o carro de vender
    const comFoto = new Set(db.prepare('SELECT DISTINCT veiculo_id FROM veiculo_fotos').all().map((r) => r.veiculo_id));
    const lista = (arr) => ({ qtd: arr.length, itens: arr.slice(0, 6).map(curto) });
    const atencao = {
      sem_foto: lista(est.linhas.filter((v) => !comFoto.has(v.id))),
      fora_site: lista(est.linhas.filter((v) => v.status === 'disponivel' && !v.publicado)),
      sem_preco: lista(est.linhas.filter((v) => !(v.preco_venda > 0))),
      parados: lista(est.linhas.filter((v) => v.dias_patio > 60).sort((a, b) => b.dias_patio - a.dias_patio)),
    };
    const ranking = [...vm.por_vendedor].filter((g) => g.nome && g.nome !== '–').sort((a, b) => b.valor - a.valor)
      .map((g) => ({ nome: g.nome, qtd: g.qtd, valor: g.valor, lucro: verCusto ? g.lucro : null }));
    const out = {
      estoque: { qtd: est.qtd, por_categoria: porCat, tempo_medio: est.tempo_medio, anunciado: est.total.anunciado, investido: verCusto ? est.total.investido : null,
        faixas: est.faixas.map((f) => ({ nome: f.nome, qtd: f.qtd, investido: verCusto ? f.investido : null })) },
      mes: { qtd: vm.qtd, valor: vm.total.valor, lucro: verCusto ? vm.total.lucro : null, ticket: vm.ticket, custo: verCusto ? vm.total.compra + vm.total.custos : null },
      anterior: { mes: ant.mes, qtd: ant.qtd, valor: ant.valor, lucro: ant.lucro },
      tempo_vender: { dias: v12.tempo_medio, vendas: v12.qtd, de: ymd(d12), ate: today() },
      meses, parados, antigos, atencao, ranking, modelos,
      preparacao: require('./routes-preparacao').indicadores(req.user.id),
      ultimas: vm.linhas.slice(-5).reverse().map((l) => ({ id: l.id, data: l.data, veiculo: l.veiculo, cliente: l.cliente, valor: l.valor })),
      leads_novos: db.prepare("SELECT COUNT(*) n FROM leads WHERE status='novo'").get().n,
      docs_pendentes: db.prepare("SELECT COUNT(*) n FROM documentos WHERE status='enviado'").get().n,
    };
    if (req.user.perms.includes('financeiro')) {
      const contas = saldoContas();
      const em7 = new Date(); em7.setDate(em7.getDate() + 7);
      const lim = ymd(em7);
      out.financeiro = {
        ate7: lim,
        saldo: contas.reduce((a, c) => a + c.saldo, 0),
        pagar7: db.prepare("SELECT COALESCE(SUM(valor),0) t FROM lancamentos WHERE tipo='saida' AND status='pendente' AND vencimento<=?").get(lim).t,
        receber7: db.prepare("SELECT COALESCE(SUM(valor),0) t FROM lancamentos WHERE tipo='entrada' AND status='pendente' AND vencimento<=?").get(lim).t,
        vencidos: db.prepare("SELECT COUNT(*) n FROM lancamentos WHERE status='pendente' AND vencimento<?").get(today()).n,
      };
    }
    res.json(out);
  });

  // capital de giro para reposição de estoque (somente consulta)
  api.get('/capital-giro', can('financeiro'), (req, res) => {
    const mes = /^\d{4}-\d{2}$/.test(req.query.mes || '') ? req.query.mes : today().slice(0, 7);
    res.json(require('./capital-giro').capitalGiro(mes));
  });

  // ---------- relatórios ----------
  const periodo = (req) => [req.query.de || firstOfMonth(), req.query.ate || today()];
  const sub = (de, ate) => `Período: ${dataBR(de)} a ${dataBR(ate)}`;

  api.get('/relatorios/vendas', can('relatorios'), async (req, res) => {
    const [de, ate] = periodo(req);
    const r = relVendas(de, ate);
    if (req.query.formato === 'csv') return csv(res, `vendas_${de}_${ate}`, ['Data', 'Veículo', 'Placa', 'Categoria', 'Cliente', 'Vendedor', 'Valor venda', 'Compra', 'Custos', 'Comissão', 'Lucro', 'Dias no pátio', 'FIPE'],
      r.linhas.map((l) => [dataBR(l.data), l.veiculo, l.placa, CATEGORIAS[l.categoria], l.cliente, l.vendedor, l.valor, l.compra, l.custos, l.comissao, l.lucro, l.dias, l.fipe || '']));
    if (req.query.formato === 'pdf') return pdf(res, `vendas_${de}_${ate}`, {
      titulo: 'Relatório de vendas', subtitulo: sub(de, ate), secoes: [
        { resumo: [['Veículos vendidos', r.qtd], ['Faturamento', brl(r.total.valor)], ['Lucro bruto', brl(r.total.lucro)], ['Margem s/ faturamento', pct(r.total.lucro, r.total.valor)], ['Ticket médio', brl(r.ticket)], ['Custo dos vendidos (CMV)', brl(r.total.compra + r.total.custos)], ['Comissões', brl(r.total.comissao)], ['Tempo médio no pátio', `${Math.round(r.tempo_medio)} dias`]] },
        { titulo: 'Vendas', colunas: [{ label: 'Data', w: 0.8 }, { label: 'Veículo', w: 2.2 }, { label: 'Placa', w: 0.8 }, { label: 'Cliente', w: 1.8 }, { label: 'Vendedor', w: 1.2 }, { label: 'Venda', w: 1.1, align: 'right' }, { label: 'Compra + custos', w: 1.2, align: 'right' }, { label: 'Comissão', w: 0.9, align: 'right' }, { label: 'Lucro', w: 1.1, align: 'right' }, { label: 'Dias', w: 0.5, align: 'right' }],
          linhas: r.linhas.map((l) => [dataBR(l.data), l.veiculo, l.placa || '', l.cliente, l.vendedor, brl(l.valor), brl(l.compra + l.custos), brl(l.comissao), brl(l.lucro), l.dias]),
          total: ['Total', `${r.qtd} veículos`, '', '', '', brl(r.total.valor), brl(r.total.compra + r.total.custos), brl(r.total.comissao), brl(r.total.lucro), ''] },
        { titulo: 'Por vendedor', colunas: [{ label: 'Vendedor', w: 3 }, { label: 'Qtd', w: 1, align: 'right' }, { label: 'Faturamento', w: 2, align: 'right' }, { label: 'Lucro', w: 2, align: 'right' }], linhas: r.por_vendedor.map((g) => [g.nome, g.qtd, brl(g.valor), brl(g.lucro)]) },
        { titulo: 'Por categoria', colunas: [{ label: 'Categoria', w: 3 }, { label: 'Qtd', w: 1, align: 'right' }, { label: 'Faturamento', w: 2, align: 'right' }, { label: 'Lucro', w: 2, align: 'right' }], linhas: r.por_categoria.map((g) => [g.nome, g.qtd, brl(g.valor), brl(g.lucro)]) },
      ],
    });
    res.json(r);
  });

  // lucro bruto aberto: cada venda com os custos lançados no veículo (detalhe do cartão do painel)
  api.get('/relatorios/lucro', can('custos'), (req, res) => {
    const [de, ate] = periodo(req);
    const r = relVendas(de, ate);
    const custos = db.prepare('SELECT id, data, categoria, descricao, fornecedor, valor FROM veiculo_custos WHERE veiculo_id=? ORDER BY data, id');
    res.json({ de, ate, qtd: r.qtd, total: r.total, linhas: r.linhas.map((l) => ({ ...l, custos_itens: custos.all(l.veiculo_id) })) });
  });

  api.get('/relatorios/financeiro', can('relatorios'), async (req, res) => {
    const [de, ate] = periodo(req);
    const r = relFinanceiro(de, ate);
    if (req.query.formato === 'csv') {
      const lanc = db.prepare(`SELECT l.*, c.nome conta, COALESCE(s.nome, ps.nome) socio FROM lancamentos l LEFT JOIN contas c ON c.id=l.conta_id
        LEFT JOIN socios s ON s.id=l.socio_id LEFT JOIN socios ps ON ps.id=l.pago_socio_id WHERE l.status!='cancelado' AND l.vencimento BETWEEN ? AND ? ORDER BY l.vencimento`).all(de, ate);
      return csv(res, `financeiro_${de}_${ate}`, ['Vencimento', 'Pagamento', 'Tipo', 'Categoria', 'Descrição', 'Sócio', 'Conta', 'Status', 'Valor'],
        lanc.map((l) => [dataBR(l.vencimento), dataBR(l.data_pagamento), l.tipo, l.categoria, l.descricao, l.socio || '', l.conta, l.status, l.tipo === 'saida' ? -l.valor : l.valor]));
    }
    if (req.query.formato === 'pdf') {
      const d = r.dre;
      return pdf(res, `financeiro_${de}_${ate}`, {
        titulo: 'Relatório financeiro', subtitulo: sub(de, ate), secoes: [
          { resumo: [['Entradas realizadas', brl(r.total_entradas)], ['Saídas realizadas', brl(r.total_saidas)], ['Saldo do período', brl(r.saldo)], ['Saldo em contas', brl(r.contas.reduce((a, c) => a + c.saldo, 0))]] },
          { titulo: 'Demonstrativo de resultado (competência)', colunas: [{ label: 'Conta', w: 4 }, { label: 'Valor', w: 2, align: 'right' }, { label: '% receita', w: 1, align: 'right' }], linhas: [
            ['(+) Receita com vendas de veículos', brl(d.receita_vendas), '100%'],
            ['(–) Custo dos veículos vendidos (compra + preparação)', brl(-d.cmv), pct(d.cmv, d.receita_vendas)],
            ['(=) Lucro bruto', brl(d.lucro_bruto), pct(d.lucro_bruto, d.receita_vendas)],
            ['(–) Comissões', brl(-d.comissoes), pct(d.comissoes, d.receita_vendas)],
            ['(+) Outras receitas', brl(d.outras_receitas), pct(d.outras_receitas, d.receita_vendas)],
            ...d.outras.map((o) => [`      ${o.categoria}`, brl(o.total), '']),
            ['(–) Despesas operacionais', brl(-d.despesas_operacionais), pct(d.despesas_operacionais, d.receita_vendas)],
            ...d.despesas.map((o) => [`      ${o.categoria}`, brl(-o.total), '']),
          ], total: ['(=) Resultado do período', brl(d.resultado), pct(d.resultado, d.receita_vendas)] },
          { titulo: 'Aportes e movimentos por sócio (fora do resultado)', colunas: [{ label: 'Sócio', w: 2.4 }, { label: 'Aportes', w: 1.2, align: 'right' }, { label: 'Pagou (a restituir)', w: 1.3, align: 'right' }, { label: 'Restituído', w: 1.1, align: 'right' }, { label: 'Repassado', w: 1.1, align: 'right' }, { label: 'Líquido no período', w: 1.3, align: 'right' }, { label: 'A restituir hoje', w: 1.2, align: 'right' }],
            linhas: r.socios.linhas.map((o) => [o.nome, brl(o.aportes), brl(o.adiantamentos), brl(o.restituicoes), brl(o.repasses), brl(o.liquido), brl(o.a_restituir)]),
            total: ['Total', brl(r.socios.total.aportes), brl(r.socios.total.adiantamentos), brl(r.socios.total.restituicoes), brl(r.socios.total.repasses), brl(r.socios.total.liquido), brl(r.socios.total.a_restituir)] },
          { titulo: 'Entradas realizadas por categoria', colunas: [{ label: 'Categoria', w: 4 }, { label: 'Lançamentos', w: 1, align: 'right' }, { label: 'Total', w: 2, align: 'right' }], linhas: r.entradas.map((e) => [e.categoria || '–', e.n, brl(e.total)]), total: ['Total', '', brl(r.total_entradas)] },
          { titulo: 'Saídas realizadas por categoria', colunas: [{ label: 'Categoria', w: 4 }, { label: 'Lançamentos', w: 1, align: 'right' }, { label: 'Total', w: 2, align: 'right' }], linhas: r.saidas.map((e) => [e.categoria || '–', e.n, brl(e.total)]), total: ['Total', '', brl(r.total_saidas)] },
          { titulo: 'Saldo por conta', colunas: [{ label: 'Conta', w: 4 }, { label: 'Tipo', w: 1 }, { label: 'Saldo', w: 2, align: 'right' }], linhas: r.contas.map((c) => [c.nome, c.tipo, brl(c.saldo)]) },
        ],
      });
    }
    res.json(r);
  });

  api.get('/financeiro/dre-gerencial', can('financeiro'), async (req, res) => {
    const ano = /^\d{4}$/.test(req.query.ano || '') ? req.query.ano : today().slice(0, 4);
    const r = relDreGerencial(ano);
    const MES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const planas = r.linhas.flatMap((l) => [l, ...(l.itens || []).map((it) => ({ ...it, label: `   ${it.label}`, tipo: 'sub' }))]);
    if (req.query.formato === 'csv') {
      return csv(res, `dre_gerencial_${ano}`, ['Conta', ...MES.map((m) => `${m}/${ano}`), 'Total', '% receita'],
        [...planas.map((l) => [l.label, ...l.valores, l.total, l.pct == null ? '' : Number(l.pct.toFixed(1))]),
          [], ['Veículos vendidos', ...r.indicadores.vendidos, r.indicadores.vendidos_total, ''],
          ['Ticket médio', ...r.indicadores.ticket.map((v) => v ?? ''), r.indicadores.ticket_total ?? '', ''],
          ['Lucro bruto médio por veículo', ...r.indicadores.lucro_bruto_medio.map((v) => v ?? ''), r.indicadores.lucro_bruto_medio_total ?? '', ''],
          ['Margem bruta %', ...r.indicadores.margem_bruta.map((v) => (v == null ? '' : Number(v.toFixed(1)))), r.indicadores.margem_bruta_total == null ? '' : Number(r.indicadores.margem_bruta_total.toFixed(1)), ''],
          ['Margem líquida %', ...r.indicadores.margem_liquida.map((v) => (v == null ? '' : Number(v.toFixed(1)))), r.indicadores.margem_liquida_total == null ? '' : Number(r.indicadores.margem_liquida_total.toFixed(1)), '']]);
    }
    if (req.query.formato === 'pdf') {
      const k = (v) => (v == null ? '–' : Math.round(v).toLocaleString('pt-BR'));
      const ind = r.indicadores;
      return pdf(res, `dre_gerencial_${ano}`, {
        titulo: `DRE gerencial ${ano}`, subtitulo: 'Competência: vendas pela data da venda; despesas e outras receitas pelo vencimento. Valores em R$, sem centavos.',
        secoes: [
          { resumo: [['Receita com vendas', brl(r.receita_total)], ['Resultado do período', brl(r.resultado_total)], ['Margem líquida', ind.margem_liquida_total == null ? '–' : pct(r.resultado_total, r.receita_total)], ['Veículos vendidos', ind.vendidos_total],
            ['Ticket médio', ind.ticket_total == null ? '–' : brl(ind.ticket_total)], ['Lucro bruto por veículo', ind.lucro_bruto_medio_total == null ? '–' : brl(ind.lucro_bruto_medio_total)], ['Despesa média por mês', brl(ind.despesa_media_mes)], ['Ponto de equilíbrio', ind.ponto_equilibrio == null ? '–' : `${ind.ponto_equilibrio.toFixed(1).replace('.', ',')} veículos/mês`]] },
          { titulo: 'Demonstrativo mês a mês', colunas: [{ label: 'Conta', w: 3.2 }, ...MES.map((m) => ({ label: m, w: 0.9, align: 'right' })), { label: 'Total', w: 1.1, align: 'right' }, { label: '%', w: 0.6, align: 'right' }],
            linhas: planas.map((l) => ({ bold: l.tipo === 'subtotal' || l.tipo === 'resultado', cells: [l.label, ...l.valores.map(k), k(l.total), l.pct == null ? '' : `${l.pct.toFixed(1).replace('.', ',')}%`] })) },
          { titulo: 'Indicadores', colunas: [{ label: 'Indicador', w: 3.2 }, ...MES.map((m) => ({ label: m, w: 0.9, align: 'right' })), { label: 'Ano', w: 1.1, align: 'right' }, { label: '', w: 0.6 }],
            linhas: [
              ['Veículos vendidos', ...ind.vendidos.map(String), String(ind.vendidos_total), ''],
              ['Ticket médio', ...ind.ticket.map(k), k(ind.ticket_total), ''],
              ['Lucro bruto por veículo', ...ind.lucro_bruto_medio.map(k), k(ind.lucro_bruto_medio_total), ''],
              ['Margem bruta %', ...ind.margem_bruta.map((v) => (v == null ? '–' : v.toFixed(1).replace('.', ','))), ind.margem_bruta_total == null ? '–' : ind.margem_bruta_total.toFixed(1).replace('.', ','), ''],
              ['Margem líquida %', ...ind.margem_liquida.map((v) => (v == null ? '–' : v.toFixed(1).replace('.', ','))), ind.margem_liquida_total == null ? '–' : ind.margem_liquida_total.toFixed(1).replace('.', ','), ''],
              ['Dias no pátio (vendidos)', ...ind.dias_patio.map((v) => (v == null ? '–' : Math.round(v))), ind.dias_patio_total == null ? '–' : Math.round(ind.dias_patio_total), ''],
            ] },
        ],
      });
    }
    res.json(r);
  });

  api.get('/relatorios/estoque', can('relatorios'), async (req, res) => {
    const r = relEstoque();
    const ST = { preparacao: 'Em preparação', disponivel: 'Disponível', reservado: 'Reservado' };
    if (req.query.formato === 'csv') return csv(res, `estoque_${today()}`, ['Veículo', 'Categoria', 'Ano', 'Placa', 'Status', 'Entrada', 'Dias no pátio', 'Compra', 'Custos', 'Custo total', 'Preço anunciado', 'FIPE', 'Preço/FIPE %', 'Margem prevista'],
      r.linhas.map((v) => [descVeiculo(v), CATEGORIAS[v.categoria], `${v.ano_fab || ''}/${v.ano_mod || ''}`, v.placa, ST[v.status], dataBR(v.data_entrada), v.dias_patio, v.valor_compra, v.custos_total, v.custo_total, v.preco_venda, v.fipe_valor || '', v.fipe_pct ? v.fipe_pct.toFixed(1) : '', v.margem ?? '']));
    if (req.query.formato === 'pdf') return pdf(res, `estoque_${today()}`, {
      titulo: 'Relatório de estoque', subtitulo: `Posição em ${dataBR(today())}`, secoes: [
        { resumo: [['Veículos em estoque', r.qtd], ['Capital investido', brl(r.total.investido)], ['Valor anunciado', brl(r.total.anunciado)], ['Tempo médio no pátio', `${Math.round(r.tempo_medio)} dias`]] },
        { titulo: 'Tempo no pátio', colunas: [{ label: 'Faixa', w: 3 }, { label: 'Veículos', w: 1, align: 'right' }, { label: 'Capital investido', w: 2, align: 'right' }], linhas: r.faixas.map((f) => [f.nome, f.qtd, brl(f.investido)]) },
        { titulo: 'Veículos', colunas: [{ label: 'Veículo', w: 2.4 }, { label: 'Ano', w: 0.7 }, { label: 'Placa', w: 0.8 }, { label: 'Status', w: 1 }, { label: 'Dias', w: 0.5, align: 'right' }, { label: 'Custo total', w: 1.1, align: 'right' }, { label: 'Anunciado', w: 1.1, align: 'right' }, { label: 'FIPE', w: 1.1, align: 'right' }, { label: '% FIPE', w: 0.7, align: 'right' }, { label: 'Margem', w: 1.1, align: 'right' }],
          linhas: r.linhas.map((v) => [descVeiculo(v), `${v.ano_fab || ''}/${v.ano_mod || ''}`, v.placa || '', ST[v.status], v.dias_patio, brl(v.custo_total), brl(v.preco_venda), v.fipe_valor ? brl(v.fipe_valor) : '–', v.fipe_pct ? v.fipe_pct.toFixed(0) + '%' : '–', v.margem != null ? brl(v.margem) : '–']),
          total: ['Total', '', '', '', '', brl(r.total.investido), brl(r.total.anunciado), brl(r.total.fipe), '', brl(r.linhas.reduce((a, v) => a + (v.margem || 0), 0))] },
      ],
    });
    res.json(r);
  });
};
module.exports.CATS = CATS;
