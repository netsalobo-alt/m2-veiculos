const crypto = require('crypto');
const { db, getSettings } = require('./db');
const { today, brl, descVeiculo, buildContext, renderTemplate, VARIAVEIS, FORMAS, dataBR } = require('./util');
const { bad } = require('./routes-cadastros');
const { enrich } = require('./routes-estoque');
const { documentoPDF } = require('./pdf');
const { sendMail } = require('./mail');

const TIPOS_DOC = {
  contrato_venda: 'Contrato de compra e venda', recibo_pagamento: 'Recibo de pagamento', recibo_compra: 'Recibo de compra',
  termo_garantia: 'Termo de garantia', termo_entrega: 'Termo de entrega', procuracao: 'Procuração',
  contrato_compra: 'Contrato de compra (entrada)', contrato_consignacao: 'Contrato de consignação', distrato_venda: 'Distrato de venda', distrato_entrada: 'Distrato de entrada', outro: 'Outro',
};

// documentos assinados pelo fornecedor do veículo (o "cliente" do contexto fica vazio)
const DOC_FORNECEDOR = ['recibo_compra', 'contrato_compra', 'contrato_consignacao', 'distrato_entrada'];
const ctxDoc = (d) => buildContext(DOC_FORNECEDOR.includes(d.tipo) ? { veiculo_id: d.veiculo_id } : d);

function baseUrl(req) {
  const s = getSettings();
  return (s.site_url || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}
const soDigitos = (s) => String(s || '').replace(/\D/g, '');
function waNumber(tel) {
  let n = soDigitos(tel);
  if (!n) return '';
  if (n.length <= 11) n = '55' + n;
  return n;
}

const descLanc = (label, pg) => `Venda ${label} – ${FORMAS[pg.forma] || pg.forma}${pg.descricao ? ' ' + pg.descricao : ''}`;
const r2 = (x) => Math.round(Number(x || 0) * 100) / 100;
const dataOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !isNaN(new Date(d + 'T12:00:00'));

// o que já aconteceu depois da venda e trava parte da edição
function travasVenda(s) {
  const nota = db.prepare("SELECT id, numero, status FROM notas_fiscais WHERE venda_id=? AND (status IN ('pendente','processando','autorizada')) ORDER BY id DESC").get(s.id) || null;
  const comissao = db.prepare("SELECT * FROM lancamentos WHERE venda_id=? AND tipo='saida' AND categoria='Comissões' AND status<>'cancelado' ORDER BY id").get(s.id) || null;
  const troca = s.veiculo_troca_id ? db.prepare('SELECT id, status FROM veiculos WHERE id=?').get(s.veiculo_troca_id) : null;
  return {
    nota, comissao, comissao_paga: !!(comissao && comissao.status === 'pago'), troca_vendida: !!(troca && troca.status === 'vendido'),
    documentos: db.prepare('SELECT COUNT(*) n FROM documentos WHERE venda_id=?').get(s.id).n,
  };
}
// formas de pagamento com a situação real do lançamento (pode ter sido baixado depois, no Financeiro)
function pagamentosVenda(vendaId) {
  return db.prepare(`SELECT p.*, l.status lanc_status, l.data_pagamento lanc_pago_em FROM venda_pagamentos p LEFT JOIN lancamentos l ON l.id=p.lancamento_id WHERE p.venda_id=? ORDER BY p.id`).all(vendaId)
    .map((p) => ({ ...p, recebido: p.forma === 'troca' ? false : p.lancamento_id ? p.lanc_status === 'pago' : !!p.pago }));
}

module.exports = function (api, can) {
  // ---------------- vendas ----------------
  api.get('/vendas', can('vendas'), (req, res) => {
    const where = ['1=1'], p = [];
    if (req.query.de) { where.push('s.data_venda>=?'); p.push(req.query.de); }
    if (req.query.ate) { where.push('s.data_venda<=?'); p.push(req.query.ate); }
    if (req.query.status) { where.push('s.status=?'); p.push(req.query.status); }
    // busca por veículo: placa (com ou sem hífen), marca, modelo, versão, chassi ou RENAVAM
    const q = String(req.query.q || '').trim();
    if (q) {
      const termos = q.split(/\s+/).slice(0, 6);
      for (const t of termos) {
        const like = `%${t}%`, so = t.replace(/[^0-9a-z]/gi, '');
        where.push(`(v.marca LIKE ? OR v.modelo LIKE ? OR IFNULL(v.versao,'') LIKE ? OR IFNULL(v.chassi,'') LIKE ? OR IFNULL(v.renavam,'') LIKE ? OR CAST(IFNULL(v.ano_mod,'') AS TEXT)=? OR (?<>'' AND REPLACE(REPLACE(UPPER(IFNULL(v.placa,'')),'-',''),' ','') LIKE ?))`);
        p.push(like, like, like, like, like, t, so, `%${so.toUpperCase()}%`);
      }
    }
    if (req.user.perfil === 'vendedor' && req.query.minhas) { where.push('s.vendedor_id=?'); p.push(req.user.id); }
    const rows = db.prepare(`SELECT s.*, c.nome cliente_nome, c.telefone cliente_telefone, u.nome vendedor_nome,
        v.marca, v.modelo, v.versao, v.placa, v.categoria, v.ano_mod
      FROM vendas s JOIN pessoas c ON c.id=s.cliente_id JOIN veiculos v ON v.id=s.veiculo_id LEFT JOIN users u ON u.id=s.vendedor_id
      WHERE ${where.join(' AND ')} ORDER BY s.data_venda DESC, s.id DESC`).all(...p);
    const verCusto = req.user.perms.includes('custos');
    res.json(rows.map((r) => {
      if (!verCusto) return r;
      const v = enrich(db.prepare('SELECT * FROM veiculos WHERE id=?').get(r.veiculo_id));
      return { ...r, custo_total: v.custo_total, lucro: r.valor_venda - v.custo_total - (r.comissao_valor || 0) };
    }));
  });

  api.get('/vendas/:id', can('vendas'), (req, res) => {
    const s = db.prepare(`SELECT s.*, c.nome cliente_nome, c.telefone cliente_telefone, c.email cliente_email, c.cpf_cnpj cliente_doc, u.nome vendedor_nome
      FROM vendas s JOIN pessoas c ON c.id=s.cliente_id LEFT JOIN users u ON u.id=s.vendedor_id WHERE s.id=?`).get(req.params.id);
    if (!s) return res.status(404).json({ error: 'Venda não encontrada.' });
    s.veiculo = enrich(db.prepare('SELECT * FROM veiculos WHERE id=?').get(s.veiculo_id));
    s.pagamentos = pagamentosVenda(s.id).map((p) => ({ ...p, pago: p.forma === 'troca' ? 1 : p.recebido ? 1 : 0 }));
    const tv = travasVenda(s);
    s.travas = { nota: tv.nota, comissao_paga: tv.comissao_paga, troca_vendida: tv.troca_vendida, documentos: tv.documentos };
    s.historico = db.prepare('SELECT id,user_nome,alteracoes,motivo,criado_em FROM venda_historico WHERE venda_id=? ORDER BY id DESC').all(s.id).map((h) => ({ ...h, alteracoes: JSON.parse(h.alteracoes) }));
    s.troca = s.veiculo_troca_id ? db.prepare('SELECT id,marca,modelo,versao,placa,ano_mod,valor_compra FROM veiculos WHERE id=?').get(s.veiculo_troca_id) : null;
    s.documentos = db.prepare('SELECT id,titulo,tipo,status,criado_em,assinado_em FROM documentos WHERE venda_id=? ORDER BY id DESC').all(s.id);
    s.lancamentos = db.prepare('SELECT id,tipo,descricao,valor,vencimento,status FROM lancamentos WHERE venda_id=? ORDER BY vencimento').all(s.id);
    s.troco = s.troco_valor > 0 ? db.prepare("SELECT id,descricao,valor,vencimento,data_pagamento,status,forma,pagar_ao_vender FROM lancamentos WHERE venda_id=? AND tipo='saida' AND categoria='Compra de veículos' ORDER BY id").all(s.id) : [];
    if (req.user.perms.includes('custos')) s.lucro = s.valor_venda - s.veiculo.custo_total - (s.comissao_valor || 0);
    else { delete s.veiculo.valor_compra; delete s.veiculo.custo_total; delete s.veiculo.custos_total; delete s.veiculo.margem; }
    res.json(s);
  });

  // saldo de troca ainda devido ao antigo dono, a pagar quando este veículo for vendido
  api.get('/vendas/troco-pendente/:veiculo', can('vendas'), (req, res) => {
    res.json(db.prepare(`SELECT l.id, l.valor, l.vencimento, p.nome pessoa FROM lancamentos l LEFT JOIN pessoas p ON p.id=l.pessoa_id
      WHERE l.veiculo_id=? AND l.pagar_ao_vender=1 AND l.status='pendente' ORDER BY l.id`).all(req.params.veiculo));
  });

  // extrato do troco visto pelo veículo que entrou na troca (aba Entrada dele)
  api.get('/vendas/troco-da-troca/:veiculo', can('custos'), (req, res) => {
    const s = db.prepare(`SELECT s.id, s.valor_venda, s.valor_troca, s.troco_valor, s.status, p.nome cliente, v.marca, v.modelo, v.versao, v.placa
      FROM vendas s JOIN pessoas p ON p.id=s.cliente_id JOIN veiculos v ON v.id=s.veiculo_id WHERE s.veiculo_troca_id=? AND s.troco_valor>0 ORDER BY s.id DESC LIMIT 1`).get(req.params.veiculo);
    if (!s) return res.json(null);
    s.vendido = descVeiculo(s);
    s.troco = db.prepare("SELECT id,valor,vencimento,data_pagamento,status,forma,pagar_ao_vender FROM lancamentos WHERE venda_id=? AND tipo='saida' AND categoria='Compra de veículos' ORDER BY id").all(s.id);
    res.json(s);
  });

  api.post('/vendas', can('vendas'), (req, res) => {
    const b = req.body || {};
    const v = db.prepare('SELECT * FROM veiculos WHERE id=?').get(b.veiculo_id);
    if (!v) throw bad('Selecione o veículo.');
    if (v.status === 'vendido') throw bad('Este veículo já foi vendido.');
    if (!b.cliente_id) throw bad('Selecione o cliente.');
    const valor = Number(b.valor_venda);
    if (!(valor > 0)) throw bad('Informe o valor da venda.');
    const pags = (b.pagamentos || []).filter((x) => Number(x.valor) > 0);
    const soma = r2(pags.reduce((a, x) => a + Number(x.valor), 0));
    const troca = pags.find((x) => x.forma === 'troca');
    if (pags.filter((x) => x.forma === 'troca').length > 1) throw bad('Lance só um veículo na troca por venda.');
    // troca que vale mais que a venda: a sobra é o troco a devolver ao cliente
    const troco = r2(soma - valor);
    if (troco > 0.009) {
      if (!troca) throw bad(`A soma das formas de pagamento (${brl(soma)}) passou do valor da venda (${brl(valor)}).`);
      if (r2(soma - Number(troca.valor)) > 0.009) throw bad('Quando o veículo da troca vale mais que a venda, ele paga a venda inteira: tire as outras formas de pagamento. A diferença é devolvida ao cliente.');
    } else if (Math.abs(troco) > 0.009) throw bad(`A soma das formas de pagamento (${brl(soma)}) precisa ser igual ao valor da venda (${brl(valor)}).`);
    if (troca && !(b.troca && b.troca.marca && b.troca.modelo)) throw bad('Informe marca e modelo do veículo recebido na troca.');
    const data = b.data_venda || today();
    const tr = b.troco || {};
    const trocoAgora = troco > 0.009 ? r2(tr.pago_agora) : 0;
    const trocoDepois = troco > 0.009 ? r2(troco - trocoAgora) : 0;
    if (troco > 0.009) {
      if (trocoAgora < 0 || trocoAgora - troco > 0.009) throw bad(`O valor pago agora ao cliente precisa ficar entre R$ 0,00 e a diferença da troca (${brl(troco)}).`);
      if (trocoAgora > 0.009 && !dataOk(tr.data_pago || data)) throw bad('Data do pagamento do troco inválida.');
      if (trocoDepois > 0.009 && !dataOk(tr.vencimento)) throw bad(tr.ao_vender ? 'Informe a previsão de pagamento do saldo ao cliente.' : 'Informe o vencimento do saldo a pagar ao cliente.');
    }
    const conta = { id: require('./db').contaPadrao() };

    const id = db.transaction(() => {
      let trocaId = null;
      if (troca) {
        const t = b.troca;
        trocaId = db.prepare(`INSERT INTO veiculos(categoria,marca,modelo,versao,ano_fab,ano_mod,placa,renavam,chassi,cor,km,combustivel,cambio,data_entrada,fornecedor_id,origem,valor_compra,compra_pago,status)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'troca',?,1,'preparacao')`)
          .run(t.categoria || 'carro', t.marca, t.modelo, t.versao || null, t.ano_fab || null, t.ano_mod || null, t.placa || null, t.renavam || null, t.chassi || null, t.cor || null, t.km || null, t.combustivel || null, t.cambio || null, data, b.cliente_id, Number(troca.valor)).lastInsertRowid;
      }
      const vid = db.prepare(`INSERT INTO vendas(veiculo_id,cliente_id,vendedor_id,data_venda,valor_venda,valor_troca,veiculo_troca_id,financeira,comissao_valor,garantia_dias,observacoes,troco_valor)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(v.id, b.cliente_id, b.vendedor_id || req.user.id, data, valor, troca ? Number(troca.valor) : 0, trocaId, b.financeira || null, Number(b.comissao_valor) || 0, b.garantia_dias ?? 90, b.observacoes || null, troco > 0.009 ? troco : 0).lastInsertRowid;
      const insP = db.prepare('INSERT INTO venda_pagamentos(venda_id,forma,valor,vencimento,pago,descricao,lancamento_id) VALUES (?,?,?,?,?,?,?)');
      const insL = db.prepare(`INSERT INTO lancamentos(tipo,descricao,categoria,valor,vencimento,data_pagamento,status,conta_id,forma,veiculo_id,venda_id,pessoa_id,criado_por)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      const label = `${descVeiculo(v)}${v.placa ? ' (' + v.placa + ')' : ''}`;
      for (const pg of pags) {
        const pago = pg.forma === 'troca' ? 1 : pg.pago ? 1 : 0;
        const venc = pg.vencimento || data;
        // troca não movimenta caixa: vira veículo no estoque
        const lid = pg.forma === 'troca' ? null : insL.run('entrada', descLanc(label, pg), 'Venda de veículos', Number(pg.valor), venc, pago ? venc : null, pago ? 'pago' : 'pendente', conta && conta.id, pg.forma, v.id, vid, b.cliente_id, req.user.id).lastInsertRowid;
        insP.run(vid, pg.forma, Number(pg.valor), venc, pago, pg.descricao || null, lid);
      }
      // troco da troca: parte da compra do veículo recebido, paga ao cliente (agora e/ou depois)
      if (troco > 0.009) {
        const t = db.prepare('SELECT * FROM veiculos WHERE id=?').get(trocaId);
        const tl = `${descVeiculo(t)}${t.placa ? ' (' + t.placa + ')' : ''}`;
        const insT = db.prepare(`INSERT INTO lancamentos(tipo,descricao,categoria,valor,vencimento,data_pagamento,status,conta_id,forma,veiculo_id,venda_id,pessoa_id,criado_por,observacoes,pagar_ao_vender)
          VALUES ('saida',?,'Compra de veículos',?,?,?,?,?,?,?,?,?,?,?,?)`);
        if (trocoAgora > 0.009) {
          const dp = tr.data_pago || data;
          insT.run(`Troco da troca ao cliente – ${tl}`, trocoAgora, dp, dp, 'pago', conta && conta.id, tr.forma || 'pix', trocaId, vid, b.cliente_id, req.user.id, `Diferença da troca na venda nº ${vid} (${label}).`, 0);
        }
        if (trocoDepois > 0.009) {
          insT.run(`Saldo da troca a pagar ao cliente – ${tl}`, trocoDepois, tr.vencimento, null, 'pendente', conta && conta.id, null, trocaId, vid, b.cliente_id, req.user.id,
            `Diferença da troca na venda nº ${vid} (${label}).${tr.ao_vender ? ` Pagar quando o ${descVeiculo(t)} for vendido.` : ''}`, tr.ao_vender ? 1 : 0);
          db.prepare('UPDATE veiculos SET compra_pago=0 WHERE id=?').run(trocaId);
        }
      }
      // este veículo tinha saldo de troca a pagar "quando for vendido": a conta passa a vencer hoje
      db.prepare("UPDATE lancamentos SET vencimento=? WHERE veiculo_id=? AND pagar_ao_vender=1 AND status='pendente'").run(data, v.id);
      // consignado/intermediação: o valor combinado com o dono vira conta a pagar (repasse), ligada à venda
      if (['consignado', 'intermediacao'].includes(v.origem) && v.valor_compra > 0) {
        insL.run('saida', `Repasse ao dono – ${label}`, 'Repasse a consignante', Number(v.valor_compra), data, null, 'pendente', conta && conta.id, null, v.id, vid, v.fornecedor_id || null, req.user.id);
      }
      if (Number(b.comissao_valor) > 0) {
        const vend = db.prepare('SELECT nome FROM users WHERE id=?').get(b.vendedor_id || req.user.id);
        insL.run('saida', `Comissão ${vend ? vend.nome : ''} – venda ${label}`, 'Comissões', Number(b.comissao_valor), data, null, 'pendente', conta && conta.id, null, v.id, vid, null, req.user.id);
      }
      db.prepare("UPDATE veiculos SET status='vendido', data_venda=?, publicado=0 WHERE id=?").run(data, v.id);
      db.prepare("UPDATE leads SET status='convertido' WHERE veiculo_id=? AND status IN ('novo','em_contato')").run(v.id);
      return vid;
    })();
    require('./routes-olx').aoVender(v.id); // tira o anúncio da OLX em segundo plano
    res.json({ id });
  });

  api.post('/vendas/:id/cancelar', can('vendas'), (req, res) => {
    if (!['admin', 'gerente'].includes(req.user.perfil)) throw bad('Apenas administradores ou gerentes podem cancelar vendas.', 403);
    cancelarVenda(req.params.id, req.body.motivo, req.user);
    res.json({ ok: true });
  });

  // editar venda: corrige o lançamento sem cancelar. Mexe nos lançamentos da própria venda; o que já foi
  // recebido/pago fica como está. Veículo vendido não muda (para isso, cancelar e lançar de novo).
  api.put('/vendas/:id', can('vendas'), (req, res) => {
    if (!['admin', 'gerente'].includes(req.user.perfil)) throw bad('Apenas administradores ou gerentes podem editar vendas.', 403);
    const s = db.prepare('SELECT * FROM vendas WHERE id=?').get(req.params.id);
    if (!s) throw bad('Venda não encontrada.', 404);
    if (s.status === 'cancelada') throw bad('Venda cancelada não pode ser editada.');
    const b = req.body || {};
    if (b.veiculo_id != null && Number(b.veiculo_id) !== s.veiculo_id) throw bad('Para trocar o veículo vendido, cancele a venda e lance de novo.');
    const tv = travasVenda(s);
    const novo = {
      cliente_id: Number(b.cliente_id) || s.cliente_id,
      vendedor_id: b.vendedor_id ? Number(b.vendedor_id) : s.vendedor_id,
      data_venda: b.data_venda || s.data_venda,
      valor_venda: b.valor_venda == null ? s.valor_venda : r2(b.valor_venda),
      garantia_dias: b.garantia_dias == null || b.garantia_dias === '' ? s.garantia_dias : Math.max(0, parseInt(b.garantia_dias, 10) || 0),
      financeira: b.financeira === undefined ? s.financeira : (String(b.financeira || '').trim() || null),
      comissao_valor: b.comissao_valor == null ? (s.comissao_valor || 0) : r2(b.comissao_valor),
      observacoes: b.observacoes === undefined ? s.observacoes : (String(b.observacoes || '').trim() || null),
    };
    if (!dataOk(novo.data_venda)) throw bad('Data da venda inválida.');
    if (!(novo.valor_venda > 0)) throw bad('Informe o valor da venda.');
    if (novo.comissao_valor < 0) throw bad('A comissão não pode ser negativa.');
    const cli = db.prepare('SELECT id, nome FROM pessoas WHERE id=?').get(novo.cliente_id);
    if (!cli) throw bad('Cliente não encontrado.');
    const vend = novo.vendedor_id ? db.prepare('SELECT id, nome FROM users WHERE id=?').get(novo.vendedor_id) : null;
    if (novo.vendedor_id && !vend) throw bad('Vendedor não encontrado.');
    // NF-e aprovada (ou em processamento): cliente e valor estão na nota
    if (tv.nota && (novo.cliente_id !== s.cliente_id || Math.abs(novo.valor_venda - s.valor_venda) > 0.009)) {
      throw bad(tv.nota.status === 'autorizada'
        ? `Esta venda tem a NF-e nº ${tv.nota.numero} aprovada com o cliente e o valor atuais. Cancele a nota em Fiscal → NF-e, corrija a venda e emita de novo.`
        : 'Esta venda tem uma NF-e em processamento. Aguarde o resultado antes de mudar cliente ou valor.');
    }
    const troco = r2(s.troco_valor || 0);
    if (troco > 0 && Math.abs(novo.valor_venda - s.valor_venda) > 0.009) throw bad('Nesta venda a troca passou do valor e há troco ao cliente: o valor da venda não muda pela edição. Para mudar, cancele a venda e lance de novo.');
    if (tv.comissao_paga && Math.abs(novo.comissao_valor - (tv.comissao.valor || 0)) > 0.009) throw bad('A comissão desta venda já foi paga e não pode mudar de valor. Para corrigir, estorne o pagamento em Financeiro.');

    // formas de pagamento
    const atuais = pagamentosVenda(s.id);
    const porId = new Map(atuais.map((p) => [p.id, p]));
    const enviados = Array.isArray(b.pagamentos) ? b.pagamentos.map((p) => ({
      id: p.id ? Number(p.id) : null, forma: String(p.forma || ''), valor: r2(p.valor), vencimento: p.vencimento || novo.data_venda, pago: !!p.pago && p.pago !== '0', descricao: String(p.descricao || '').trim() || null,
    })).filter((p) => p.valor > 0 || p.id) : atuais.map((p) => ({ ...p, pago: p.forma === 'troca' || p.recebido }));
    const FORM = Object.keys(FORMAS);
    for (const p of enviados) {
      if (p.id && !porId.has(p.id)) throw bad('Forma de pagamento não pertence a esta venda.');
      if (!FORM.includes(p.forma)) throw bad('Forma de pagamento inválida.');
      if (!(p.valor > 0)) throw bad('Informe o valor de cada forma de pagamento.');
      if (!dataOk(p.vencimento)) throw bad('Vencimento inválido em uma das formas de pagamento.');
    }
    const fmt = (p) => `${FORMAS[p.forma] || p.forma} ${brl(p.valor)}${p.descricao ? ' (' + p.descricao + ')' : ''}`;
    for (const a of atuais) {
      const e = enviados.find((x) => x.id === a.id);
      if (a.recebido) {
        if (!e) throw bad(`O pagamento ${fmt(a)} já foi recebido e não pode ser removido. Para mudar, estorne o recebimento em Financeiro.`);
        if (e.forma !== a.forma || Math.abs(e.valor - a.valor) > 0.009) throw bad(`O pagamento ${fmt(a)} já foi recebido: forma e valor não podem mudar. Para mudar, estorne o recebimento em Financeiro.`);
      }
      if (a.forma === 'troca') {
        if (!e || e.forma !== 'troca') throw bad('O veículo recebido na troca não pode ser removido pela edição. Para desfazer a troca, cancele a venda.');
        if (tv.troca_vendida && Math.abs(e.valor - a.valor) > 0.009) throw bad('O veículo da troca já foi vendido: o valor da troca não pode mudar.');
        if (troco > 0 && Math.abs(e.valor - a.valor) > 0.009) throw bad('Nesta venda há troco ao cliente: o valor da troca não muda pela edição. Para mudar, cancele a venda e lance de novo.');
      }
    }
    for (const e of enviados) {
      if (e.forma === 'troca' && !(e.id && porId.get(e.id).forma === 'troca')) throw bad('Não dá para incluir um veículo na troca pela edição (ele precisa entrar no estoque). Cancele a venda e lance de novo com a troca.');
      if (e.id && porId.get(e.id).forma === 'troca' && e.forma !== 'troca') throw bad('A forma "Veículo na troca" não pode ser trocada por outra.');
    }
    for (const e of enviados) if (e.id && porId.get(e.id).recebido) e.pago = true; // desfazer recebimento é pelo Financeiro (estorno)
    const soma = r2(enviados.reduce((t, p) => t + p.valor, 0));
    if (troco > 0 && enviados.some((p) => p.forma !== 'troca')) throw bad('Nesta venda a troca paga a venda inteira (há troco ao cliente): não dá para incluir outras formas de pagamento.');
    if (Math.abs(soma - troco - novo.valor_venda) > 0.009) throw bad(`A soma das formas de pagamento (${brl(soma)}) precisa ser igual ao valor da venda (${brl(novo.valor_venda)}).`);

    // o que mudou (para o histórico)
    const alt = [];
    const nomeU = (id) => (id ? (db.prepare('SELECT nome FROM users WHERE id=?').get(id) || {}).nome || `#${id}` : '–');
    const nomeP = (id) => (db.prepare('SELECT nome FROM pessoas WHERE id=?').get(id) || {}).nome || `#${id}`;
    const dif = (label, antes, depois) => { if (String(antes ?? '') !== String(depois ?? '')) alt.push({ campo: label, antes: antes ?? '', depois: depois ?? '' }); };
    dif('Cliente', nomeP(s.cliente_id), cli.nome);
    dif('Vendedor', nomeU(s.vendedor_id), vend ? vend.nome : '–');
    dif('Data da venda', dataBR(s.data_venda), dataBR(novo.data_venda));
    dif('Valor da venda', brl(s.valor_venda), brl(novo.valor_venda));
    dif('Garantia', `${s.garantia_dias} dias`, `${novo.garantia_dias} dias`);
    dif('Financeira', s.financeira || '', novo.financeira || '');
    dif('Comissão', brl(s.comissao_valor || 0), brl(novo.comissao_valor));
    dif('Observações', s.observacoes || '', novo.observacoes || '');
    const linhaPg = (p) => `${fmt(p)} · venc. ${dataBR(p.vencimento)}${p.forma === 'troca' ? '' : (p.recebido ?? p.pago) ? ' · recebido' : ' · a receber'}`;
    const antesPg = atuais.map(linhaPg).join('\n'), depoisPg = enviados.map((p) => linhaPg({ ...p, recebido: p.pago })).join('\n');
    if (antesPg !== depoisPg) alt.push({ campo: 'Formas de pagamento', antes: antesPg, depois: depoisPg });
    if (!alt.length) return res.json({ ok: true, alterou: false });

    const v = db.prepare('SELECT * FROM veiculos WHERE id=?').get(s.veiculo_id);
    const label = `${descVeiculo(v)}${v.placa ? ' (' + v.placa + ')' : ''}`;
    const conta = require('./db').contaPadrao();
    db.transaction(() => {
      db.prepare('UPDATE vendas SET cliente_id=?, vendedor_id=?, data_venda=?, valor_venda=?, garantia_dias=?, financeira=?, comissao_valor=?, observacoes=? WHERE id=?')
        .run(novo.cliente_id, novo.vendedor_id, novo.data_venda, novo.valor_venda, novo.garantia_dias, novo.financeira, novo.comissao_valor, novo.observacoes, s.id);
      db.prepare('UPDATE veiculos SET data_venda=? WHERE id=?').run(novo.data_venda, s.veiculo_id);
      if (troco > 0) db.prepare("UPDATE lancamentos SET pessoa_id=? WHERE venda_id=? AND tipo='saida' AND categoria='Compra de veículos'").run(novo.cliente_id, s.id);
      const insL = db.prepare(`INSERT INTO lancamentos(tipo,descricao,categoria,valor,vencimento,data_pagamento,status,conta_id,forma,veiculo_id,venda_id,pessoa_id,criado_por) VALUES ('entrada',?,'Venda de veículos',?,?,?,?,?,?,?,?,?,?)`);
      for (const a of atuais) {
        const e = enviados.find((x) => x.id === a.id);
        if (!e) { // removido (só os não recebidos chegam aqui)
          if (a.lancamento_id) db.prepare("UPDATE lancamentos SET status='cancelado' WHERE id=? AND status<>'pago'").run(a.lancamento_id);
          db.prepare('DELETE FROM venda_pagamentos WHERE id=?').run(a.id);
          continue;
        }
        if (a.forma === 'troca') {
          db.prepare('UPDATE venda_pagamentos SET valor=?, vencimento=?, descricao=?, pago=1 WHERE id=?').run(e.valor, e.vencimento, e.descricao, a.id);
          db.prepare('UPDATE vendas SET valor_troca=? WHERE id=?').run(e.valor, s.id);
          db.prepare('UPDATE veiculos SET valor_compra=?, fornecedor_id=? WHERE id=?').run(e.valor, novo.cliente_id, s.veiculo_troca_id);
          continue;
        }
        if (a.recebido) { // já recebido: só descrição e cliente
          db.prepare('UPDATE venda_pagamentos SET descricao=?, pago=1 WHERE id=?').run(e.descricao, a.id);
          if (a.lancamento_id) db.prepare('UPDATE lancamentos SET descricao=?, pessoa_id=? WHERE id=?').run(descLanc(label, e), novo.cliente_id, a.lancamento_id);
          continue;
        }
        db.prepare('UPDATE venda_pagamentos SET forma=?, valor=?, vencimento=?, pago=?, descricao=? WHERE id=?').run(e.forma, e.valor, e.vencimento, e.pago ? 1 : 0, e.descricao, a.id);
        const l = a.lancamento_id && db.prepare("SELECT id FROM lancamentos WHERE id=? AND status<>'cancelado'").get(a.lancamento_id);
        if (l) db.prepare('UPDATE lancamentos SET descricao=?, valor=?, vencimento=?, forma=?, pessoa_id=?, status=?, data_pagamento=? WHERE id=?')
          .run(descLanc(label, e), e.valor, e.vencimento, e.forma, novo.cliente_id, e.pago ? 'pago' : 'pendente', e.pago ? e.vencimento : null, l.id);
        else {
          const lid = insL.run(descLanc(label, e), e.valor, e.vencimento, e.pago ? e.vencimento : null, e.pago ? 'pago' : 'pendente', conta, e.forma, v.id, s.id, novo.cliente_id, req.user.id).lastInsertRowid;
          db.prepare('UPDATE venda_pagamentos SET lancamento_id=? WHERE id=?').run(lid, a.id);
        }
      }
      for (const e of enviados.filter((x) => !x.id)) {
        const lid = insL.run(descLanc(label, e), e.valor, e.vencimento, e.pago ? e.vencimento : null, e.pago ? 'pago' : 'pendente', conta, e.forma, v.id, s.id, novo.cliente_id, req.user.id).lastInsertRowid;
        db.prepare('INSERT INTO venda_pagamentos(venda_id,forma,valor,vencimento,pago,descricao,lancamento_id) VALUES (?,?,?,?,?,?,?)').run(s.id, e.forma, e.valor, e.vencimento, e.pago ? 1 : 0, e.descricao, lid);
      }
      // demais lançamentos de entrada da venda acompanham o cliente
      db.prepare("UPDATE lancamentos SET pessoa_id=? WHERE venda_id=? AND tipo='entrada'").run(novo.cliente_id, s.id);
      // comissão
      const descCom = `Comissão ${vend ? vend.nome : ''} – venda ${label}`;
      const c = tv.comissao;
      if (c && c.status !== 'pago') {
        if (novo.comissao_valor > 0) db.prepare('UPDATE lancamentos SET valor=?, descricao=?, vencimento=? WHERE id=?').run(novo.comissao_valor, descCom, novo.data_venda, c.id);
        else db.prepare("UPDATE lancamentos SET status='cancelado' WHERE id=?").run(c.id);
      } else if (c) db.prepare('UPDATE lancamentos SET descricao=? WHERE id=?').run(descCom, c.id);
      else if (novo.comissao_valor > 0) db.prepare(`INSERT INTO lancamentos(tipo,descricao,categoria,valor,vencimento,status,conta_id,veiculo_id,venda_id,criado_por) VALUES ('saida',?,'Comissões',?,?,'pendente',?,?,?,?)`)
        .run(descCom, novo.comissao_valor, novo.data_venda, conta, v.id, s.id, req.user.id);
      db.prepare('INSERT INTO venda_historico(venda_id,user_id,user_nome,alteracoes,motivo) VALUES (?,?,?,?,?)').run(s.id, req.user.id, req.user.nome, JSON.stringify(alt), String(b.motivo || '').trim().slice(0, 500) || null);
    })();
    res.json({ ok: true, alterou: true, alteracoes: alt, documentos: tv.documentos });
  });

  // ---------------- modelos ----------------
  api.get('/modelos', can('documentos'), (req, res) => res.json(db.prepare('SELECT * FROM modelos ORDER BY ativo DESC, nome').all()));
  api.get('/modelos/variaveis', can('documentos'), (req, res) => res.json({ variaveis: VARIAVEIS, tipos: TIPOS_DOC }));
  api.post('/modelos', can('documentos'), (req, res) => {
    const { nome, tipo, conteudo } = req.body || {};
    if (!nome || !conteudo) throw bad('Informe nome e conteúdo do modelo.');
    res.json({ id: db.prepare('INSERT INTO modelos(nome,tipo,conteudo) VALUES (?,?,?)').run(nome, tipo || 'outro', conteudo).lastInsertRowid });
  });
  api.put('/modelos/:id', can('documentos'), (req, res) => {
    const { nome, tipo, conteudo, ativo } = req.body || {};
    db.prepare("UPDATE modelos SET nome=COALESCE(?,nome), tipo=COALESCE(?,tipo), conteudo=COALESCE(?,conteudo), ativo=COALESCE(?,ativo), atualizado_em=datetime('now','localtime') WHERE id=?")
      .run(nome || null, tipo || null, conteudo || null, ativo == null ? null : ativo ? 1 : 0, req.params.id);
    res.json({ ok: true });
  });
  api.delete('/modelos/:id', can('documentos'), (req, res) => {
    db.prepare('DELETE FROM modelos WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  });

  // ---------------- documentos ----------------
  api.get('/documentos', can('documentos'), (req, res) => {
    const q = `%${req.query.q || ''}%`;
    res.json(db.prepare(`SELECT d.id,d.titulo,d.tipo,d.status,d.criado_em,d.assinado_em,d.enviado_email_em,d.enviado_whatsapp_em,d.venda_id,d.veiculo_id,
        p.nome pessoa_nome, p.telefone pessoa_telefone, p.email pessoa_email
      FROM documentos d LEFT JOIN pessoas p ON p.id=d.pessoa_id WHERE d.titulo LIKE ? OR IFNULL(p.nome,'') LIKE ? ORDER BY d.id DESC LIMIT 500`).all(q, q));
  });
  api.get('/documentos/:id', can('documentos'), (req, res) => {
    const d = db.prepare(`SELECT d.*, p.nome pessoa_nome, p.telefone pessoa_telefone, p.email pessoa_email FROM documentos d LEFT JOIN pessoas p ON p.id=d.pessoa_id WHERE d.id=?`).get(req.params.id);
    if (!d) return res.status(404).json({ error: 'Documento não encontrado.' });
    d.link_assinatura = `${baseUrl(req)}/assinar/${d.token}`;
    res.json(d);
  });
  api.post('/documentos', can('documentos'), (req, res) => {
    const { modelo_id, venda_id, veiculo_id, pessoa_id, titulo } = req.body || {};
    const m = db.prepare('SELECT * FROM modelos WHERE id=?').get(modelo_id);
    if (!m) throw bad('Selecione um modelo.');
    let vId = veiculo_id || null, pId = pessoa_id || null;
    if (venda_id) {
      const s = db.prepare('SELECT * FROM vendas WHERE id=?').get(venda_id);
      if (!s) throw bad('Venda não encontrada.');
      vId = vId || s.veiculo_id; pId = pId || s.cliente_id;
    }
    if (DOC_FORNECEDOR.includes(m.tipo) && vId && !pId) {
      const v = db.prepare('SELECT fornecedor_id FROM veiculos WHERE id=?').get(vId);
      pId = v && v.fornecedor_id;
    }
    const ctx = buildContext({ venda_id, veiculo_id: vId, pessoa_id: DOC_FORNECEDOR.includes(m.tipo) ? null : pId });
    const conteudo = renderTemplate(m.conteudo, ctx);
    const v = vId ? db.prepare('SELECT * FROM veiculos WHERE id=?').get(vId) : null;
    const t = titulo || `${m.nome}${v ? ' – ' + descVeiculo(v) : ''}`;
    const r = db.prepare('INSERT INTO documentos(modelo_id,tipo,titulo,venda_id,veiculo_id,pessoa_id,conteudo,token,criado_por) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(m.id, m.tipo, t, venda_id || null, vId, pId, conteudo, crypto.randomBytes(18).toString('base64url'), req.user.id);
    res.json({ id: r.lastInsertRowid });
  });
  api.put('/documentos/:id', can('documentos'), (req, res) => {
    const d = db.prepare('SELECT * FROM documentos WHERE id=?').get(req.params.id);
    if (!d) return res.status(404).end();
    if (d.assinado_em) throw bad('Documento assinado não pode ser alterado.');
    db.prepare('UPDATE documentos SET titulo=COALESCE(?,titulo), conteudo=COALESCE(?,conteudo) WHERE id=?').run(req.body.titulo || null, req.body.conteudo || null, d.id);
    res.json({ ok: true });
  });
  api.delete('/documentos/:id', can('documentos'), (req, res) => {
    db.prepare('DELETE FROM documentos WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  });
  api.get('/documentos/:id/pdf', can('documentos'), async (req, res) => {
    const d = db.prepare('SELECT * FROM documentos WHERE id=?').get(req.params.id);
    if (!d) return res.status(404).end();
    const buf = await documentoPDF(d, ctxDoc(d));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${d.titulo.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'documento'}.pdf"`);
    res.send(buf);
  });
  api.post('/documentos/:id/email', can('documentos'), async (req, res) => {
    const d = db.prepare('SELECT d.*, p.email pessoa_email, p.nome pessoa_nome FROM documentos d LEFT JOIN pessoas p ON p.id=d.pessoa_id WHERE d.id=?').get(req.params.id);
    if (!d) return res.status(404).end();
    const s = getSettings();
    const to = req.body.to || d.pessoa_email;
    const link = `${baseUrl(req)}/assinar/${d.token}`;
    const incluirLink = req.body.incluir_link !== false && !d.assinado_em;
    const msg = (req.body.mensagem || `Olá${d.pessoa_nome ? ', ' + d.pessoa_nome.split(' ')[0] : ''}!\n\nSegue em anexo o documento "${d.titulo}".`) + (incluirLink ? `\n\nPara assinar eletronicamente, acesse: ${link}` : '') + `\n\n${s.empresa_nome}${s.telefone ? '\n' + s.telefone : ''}`;
    const pdf = await documentoPDF(d, ctxDoc(d));
    await sendMail({ to, subject: req.body.assunto || `${d.titulo} – ${s.empresa_nome}`, text: msg, attachments: [{ filename: `documento-${d.id}.pdf`, content: pdf }] });
    db.prepare("UPDATE documentos SET enviado_email_em=datetime('now','localtime'), status=CASE WHEN status='gerado' THEN 'enviado' ELSE status END WHERE id=?").run(d.id);
    res.json({ ok: true, to });
  });
  api.post('/documentos/:id/whatsapp', can('documentos'), (req, res) => {
    const d = db.prepare('SELECT d.*, p.telefone pessoa_telefone, p.nome pessoa_nome FROM documentos d LEFT JOIN pessoas p ON p.id=d.pessoa_id WHERE d.id=?').get(req.params.id);
    if (!d) return res.status(404).end();
    const s = getSettings();
    const tel = waNumber(req.body.telefone || d.pessoa_telefone);
    const link = `${baseUrl(req)}/assinar/${d.token}`;
    const nome = d.pessoa_nome ? d.pessoa_nome.split(' ')[0] : '';
    const texto = d.assinado_em
      ? `Olá${nome ? ', ' + nome : ''}! Aqui está o seu documento "${d.titulo}" assinado: ${link}\n\n${s.empresa_nome}`
      : `Olá${nome ? ', ' + nome : ''}! Aqui é da ${s.empresa_nome}. Segue o link para ler e assinar o documento "${d.titulo}":\n${link}\n\nQualquer dúvida, é só responder esta mensagem.`;
    db.prepare("UPDATE documentos SET enviado_whatsapp_em=datetime('now','localtime'), status=CASE WHEN status='gerado' THEN 'enviado' ELSE status END WHERE id=?").run(d.id);
    res.json({ url: `https://wa.me/${tel}?text=${encodeURIComponent(texto)}`, link, telefone: tel });
  });
};
module.exports.waNumber = waNumber;
module.exports.DOC_FORNECEDOR = DOC_FORNECEDOR;

// cancela a venda: estorna os lançamentos e o veículo volta ao estoque. Usado também pelo distrato de venda.
function cancelarVenda(id, motivo, user) {
  const s = db.prepare('SELECT * FROM vendas WHERE id=?').get(id);
  if (!s || s.status === 'cancelada') throw bad('Venda não encontrada ou já cancelada.');
  db.transaction(() => {
    db.prepare("UPDATE vendas SET status='cancelada', observacoes=COALESCE(observacoes,'')||? WHERE id=?").run(`\nCancelada em ${dataBR(today())} por ${user.nome}. ${motivo || ''}`, s.id);
    db.prepare("UPDATE lancamentos SET status='cancelado' WHERE venda_id=?").run(s.id);
    db.prepare("UPDATE veiculos SET status='disponivel', data_venda=NULL WHERE id=?").run(s.veiculo_id);
  })();
  return s;
}
module.exports.cancelarVenda = cancelarVenda;
