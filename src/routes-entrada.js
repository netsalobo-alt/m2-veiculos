// Entrada do veículo: vistoria (checklist), procuração, contrato de compra/consignação, condições de pagamento,
// extrato do veículo e distratos (desfazer compra, consignação ou venda, com o contrato de distrato).
const crypto = require('crypto');
const { db } = require('./db');
const { today, brl, dataBR, dataExtenso, descVeiculo, buildContext, renderTemplate, valorExtenso, FORMAS } = require('./util');
const { bad } = require('./routes-cadastros');
const { enrich, syncCompraLancamento } = require('./routes-estoque');
const { cancelarVenda } = require('./routes-vendas');
const { vistoriaPDF } = require('./pdf-entrada');
const { relatorioPDF } = require('./pdf');

const GRUPOS = {
  carro: [
    { nome: 'Exterior', itens: ['Para-choque dianteiro', 'Para-choque traseiro', 'Capô', 'Teto', 'Tampa do porta-malas', 'Portas', 'Para-lamas', 'Retrovisores', 'Para-brisa', 'Vidros laterais', 'Faróis', 'Lanternas', 'Rodas', 'Pneus'] },
    { nome: 'Interior', itens: ['Bancos', 'Forração e carpete', 'Painel', 'Ar-condicionado', 'Som / multimídia', 'Vidros elétricos', 'Travas elétricas', 'Cintos de segurança', 'Luzes do painel'] },
    { nome: 'Mecânica', itens: ['Motor', 'Câmbio', 'Embreagem', 'Freios', 'Suspensão', 'Direção', 'Bateria'] },
    { nome: 'Acessórios e documentos', itens: ['Estepe', 'Macaco', 'Chave de roda', 'Triângulo', 'Chave reserva', 'Manual do proprietário', 'Documento (CRLV)', 'Tapetes'] },
  ],
  moto: [
    { nome: 'Exterior', itens: ['Carenagem', 'Tanque', 'Banco', 'Para-lamas', 'Retrovisores', 'Farol', 'Lanterna', 'Piscas', 'Rodas', 'Pneus', 'Escapamento'] },
    { nome: 'Mecânica', itens: ['Motor', 'Câmbio', 'Embreagem', 'Freio dianteiro', 'Freio traseiro', 'Suspensão', 'Corrente / relação', 'Bateria', 'Painel'] },
    { nome: 'Acessórios e documentos', itens: ['Chave reserva', 'Manual do proprietário', 'Documento (CRLV)', 'Capacete', 'Baú / bagageiro'] },
  ],
  bike: [
    { nome: 'Estrutura', itens: ['Quadro', 'Garfo / suspensão', 'Guidão', 'Selim', 'Rodas', 'Pneus', 'Freios', 'Transmissão / câmbio'] },
    { nome: 'Elétrica', itens: ['Bateria', 'Carregador', 'Motor', 'Display', 'Farol / lanterna'] },
    { nome: 'Acessórios e documentos', itens: ['Chave', 'Manual', 'Nota fiscal'] },
  ],
};
const grupos = (v) => GRUPOS[v.categoria] || GRUPOS.carro;
const SITUACOES = ['ok', 'avaria', 'falta', 'na'];
const COMBUSTIVEL = ['reserva', '1/4', '1/2', '3/4', 'cheio'];
const TIPOS_DISTRATO = { venda: 'Venda', compra: 'Compra', consignacao: 'Consignação', intermediacao: 'Intermediação' };
const OPERACAO = { compra: 'COMPRA DE VEÍCULO', consignacao: 'CONSIGNAÇÃO DE VEÍCULO', intermediacao: 'INTERMEDIAÇÃO DE VENDA DE VEÍCULO' };
const tipoEntrada = (origem) => (origem === 'consignado' ? 'consignacao' : origem === 'intermediacao' ? 'intermediacao' : 'compra');

const veiculo = (id) => {
  const v = db.prepare('SELECT * FROM veiculos WHERE id=?').get(id);
  if (!v) throw bad('Veículo não encontrado.', 404);
  return v;
};
const vistoriaDe = (id) => {
  const r = db.prepare('SELECT * FROM veiculo_vistorias WHERE veiculo_id=?').get(id);
  if (r) { try { r.itens = JSON.parse(r.itens || '{}'); } catch (e) { r.itens = {}; } }
  return r || null;
};
const nomePessoa = (id) => (id ? (db.prepare('SELECT nome FROM pessoas WHERE id=?').get(id) || {}).nome : null);

// gera um documento a partir do modelo ativo do tipo, com variáveis extras (distrato, procuração)
function gerarDoc(tipo, { veiculo_id, venda_id, pessoa_id, extra = {}, titulo }, user) {
  const m = db.prepare('SELECT * FROM modelos WHERE tipo=? AND ativo=1 ORDER BY id LIMIT 1').get(tipo);
  if (!m) throw bad('Nenhum modelo ativo para este documento. Confira em Modelos de contrato.');
  const fornecedorAssina = ['contrato_compra', 'contrato_consignacao', 'distrato_entrada'].includes(tipo);
  const ctx = { ...buildContext({ venda_id, veiculo_id, pessoa_id: fornecedorAssina ? null : pessoa_id }), ...extra };
  const conteudo = renderTemplate(m.conteudo, ctx);
  const v = veiculo_id ? db.prepare('SELECT * FROM veiculos WHERE id=?').get(veiculo_id) : null;
  const r = db.prepare('INSERT INTO documentos(modelo_id,tipo,titulo,venda_id,veiculo_id,pessoa_id,conteudo,token,criado_por) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(m.id, m.tipo, titulo || `${m.nome}${v ? ' – ' + descVeiculo(v) : ''}`, venda_id || null, veiculo_id || null, pessoa_id || null, conteudo,
      crypto.randomBytes(18).toString('base64url'), user.id);
  return r.lastInsertRowid;
}

function ctxDistrato(d) {
  const op = OPERACAO[d.tipo] || '';
  return {
    data_extenso: dataExtenso(d.data),
    distrato: {
      data: dataBR(d.data), hora: d.hora || '____:____', km: d.km != null && d.km !== '' ? Number(d.km).toLocaleString('pt-BR') : '__________',
      motivo: d.motivo || 'Acordo entre as partes.', valor_devolver: brl(d.valor_devolver || 0), valor_devolver_extenso: valorExtenso(d.valor_devolver || 0),
      multa: brl(d.multa || 0), observacoes: d.observacoes ? `Observações: ${d.observacoes}` : ' ', operacao: op, operacao_minuscula: { compra: 'compra', consignacao: 'consignação', intermediacao: 'intermediação de venda' }[d.tipo] || '',
    },
  };
}

const lerDistrato = (b) => {
  const d = {
    data: b.data || today(), hora: String(b.hora || '').slice(0, 5) || null,
    km: b.km === '' || b.km == null ? null : Math.max(0, parseInt(b.km, 10) || 0),
    motivo: String(b.motivo || '').slice(0, 2000) || null, observacoes: String(b.observacoes || '').slice(0, 4000) || null,
    valor_devolver: Math.max(0, Number(b.valor_devolver) || 0), multa: Math.max(0, Number(b.multa) || 0),
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.data)) throw bad('Data do distrato inválida.');
  return d;
};

module.exports = function (api, can) {
  const gestor = (req) => ['admin', 'gerente'].includes(req.user.perfil);

  // ---------------- vistoria (checklist de entrada) ----------------
  api.get('/veiculos/:id/vistoria', can('estoque'), (req, res) => {
    const v = veiculo(req.params.id);
    res.json({ vistoria: vistoriaDe(v.id), grupos: grupos(v), combustivel: COMBUSTIVEL });
  });
  api.put('/veiculos/:id/vistoria', can('estoque'), (req, res) => {
    const v = veiculo(req.params.id);
    const b = req.body || {};
    const validos = new Set(grupos(v).flatMap((g) => g.itens));
    const itens = {};
    Object.entries(b.itens || {}).forEach(([k, x]) => {
      if (!validos.has(k) || !x || !SITUACOES.includes(x.s)) return;
      itens[k] = { s: x.s, ...(x.obs ? { obs: String(x.obs).slice(0, 200) } : {}) };
    });
    const km = b.km === '' || b.km == null ? null : Math.max(0, parseInt(b.km, 10) || 0);
    const vals = [b.data || today(), km, COMBUSTIVEL.includes(b.combustivel) ? b.combustivel : null, JSON.stringify(itens),
      String(b.avarias || '').slice(0, 2000) || null, String(b.observacoes || '').slice(0, 2000) || null, String(b.responsavel || req.user.nome).slice(0, 120), req.user.id];
    db.prepare(`INSERT INTO veiculo_vistorias(veiculo_id,data,km,combustivel,itens,avarias,observacoes,responsavel,atualizado_por) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(veiculo_id) DO UPDATE SET data=excluded.data, km=excluded.km, combustivel=excluded.combustivel, itens=excluded.itens, avarias=excluded.avarias,
      observacoes=excluded.observacoes, responsavel=excluded.responsavel, atualizado_por=excluded.atualizado_por, atualizado_em=datetime('now','localtime')`).run(v.id, ...vals);
    if (km != null && !v.km) db.prepare('UPDATE veiculos SET km=? WHERE id=?').run(km, v.id);
    res.json({ ok: true });
  });
  api.get('/veiculos/:id/vistoria/pdf', can('estoque'), async (req, res) => {
    const v = veiculo(req.params.id);
    const branco = req.query.branco === '1';
    const buf = await vistoriaPDF({ veiculo: v, vistoria: vistoriaDe(v.id), grupos: grupos(v), branco, proprietario: nomePessoa(v.proprietario_id) || nomePessoa(v.fornecedor_id) });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="checklist-${(v.placa || v.id)}.pdf"`);
    res.send(buf);
  });

  // ---------------- contrato da entrada (compra ou consignação) ----------------
  api.post('/veiculos/:id/contrato-entrada', can('documentos'), (req, res) => {
    const v = veiculo(req.params.id);
    if (!req.user.perms.includes('custos')) throw bad('Sem permissão para ver os valores da entrada.', 403);
    if (!v.fornecedor_id) throw bad('Informe em "Editar dados" de quem o veículo foi adquirido.');
    const tipo = v.origem === 'consignado' ? 'contrato_consignacao' : 'contrato_compra';
    res.json({ id: gerarDoc(tipo, { veiculo_id: v.id, pessoa_id: v.fornecedor_id }, req.user) });
  });

  // ---------------- procuração ----------------
  api.post('/veiculos/:id/procuracao', can('documentos'), (req, res) => {
    const v = veiculo(req.params.id);
    const b = req.body || {};
    const outorgante = Number(b.outorgante_id) || null;
    if (!outorgante || !nomePessoa(outorgante)) throw bad('Selecione o outorgante (quem passa a procuração).');
    const lista = [];
    if (b.loja) {
      const s = buildContext({}).empresa;
      lista.push(`**${s.razao_social}**, CNPJ ${s.cnpj || '________________'}, com sede em ${s.endereco_completo || '________________'}`);
    }
    (Array.isArray(b.procuradores) ? b.procuradores : []).map(Number).filter(Boolean).slice(0, 3).forEach((pid) => {
      const p = db.prepare('SELECT * FROM pessoas WHERE id=?').get(pid);
      if (!p) return;
      const end = require('./util').enderecoCompleto(p);
      lista.push(`**${p.nome}**${p.cpf_cnpj ? `, CPF/CNPJ ${p.cpf_cnpj}` : ''}${p.rg ? `, RG ${p.rg}` : ''}${end ? `, residente em ${end}` : ''}`);
    });
    if (!lista.length) throw bad('Informe ao menos um procurador.');
    const conjunto = b.modo === 'e';
    const extra = { procuracao: { procuradores: lista.map((x, i) => `${i + 1}. ${x}`).join('\n'), modo: lista.length === 1 ? 'podendo agir sozinho' : conjunto ? 'devendo agir sempre em conjunto' : 'podendo agir em conjunto ou separadamente, um na falta do outro' } };
    let id = gerarDoc('procuracao', { veiculo_id: v.id, pessoa_id: outorgante, extra, titulo: `Procuração – ${descVeiculo(v)} – ${nomePessoa(outorgante)}` }, req.user);
    if (!b.testemunhas) { // sem testemunhas: tira o bloco
      const d = db.prepare('SELECT conteudo FROM documentos WHERE id=?').get(id);
      db.prepare('UPDATE documentos SET conteudo=? WHERE id=?').run(d.conteudo.replace(/\n*\{\{\s*testemunhas\s*\}\}\s*$/, ''), id);
    }
    res.json({ id });
  });

  // ---------------- condições de pagamento (compra e venda) ----------------
  api.get('/veiculos/:id/condicoes', can('custos'), (req, res) => {
    const v = veiculo(req.params.id);
    const compra = db.prepare(`SELECT l.id,l.descricao,l.valor,l.vencimento,l.data_pagamento,l.status,l.forma,c.nome conta FROM lancamentos l LEFT JOIN contas c ON c.id=l.conta_id
      WHERE l.veiculo_id=? AND l.categoria='Compra de veículos' AND (l.venda_id IS NULL OR l.status<>'cancelado') ORDER BY l.vencimento`).all(v.id);
    const venda = db.prepare("SELECT s.*, p.nome cliente_nome FROM vendas s JOIN pessoas p ON p.id=s.cliente_id WHERE s.veiculo_id=? AND s.status='concluida'").get(v.id);
    res.json({
      compra: { valor: v.valor_compra, forma: v.forma_pagamento_compra, pago: !!v.compra_pago, fornecedor: nomePessoa(v.fornecedor_id), origem: v.origem, lancamentos: compra },
      venda: venda ? { id: venda.id, valor: venda.valor_venda, data: venda.data_venda, cliente: venda.cliente_nome, pagamentos: db.prepare('SELECT * FROM venda_pagamentos WHERE venda_id=? ORDER BY id').all(venda.id) } : null,
    });
  });

  // ---------------- extrato do veículo (PDF) ----------------
  api.get('/veiculos/:id/extrato', can('custos'), async (req, res) => {
    const v = enrich(veiculo(req.params.id));
    const custos = db.prepare('SELECT * FROM veiculo_custos WHERE veiculo_id=? ORDER BY data, id').all(v.id);
    const venda = db.prepare("SELECT s.*, p.nome cliente_nome FROM vendas s JOIN pessoas p ON p.id=s.cliente_id WHERE s.veiculo_id=? AND s.status='concluida'").get(v.id);
    const distratos = db.prepare('SELECT * FROM distratos WHERE veiculo_id=? ORDER BY data').all(v.id);
    const ORIG = { compra: 'Compra', consignado: 'Consignação', intermediacao: 'Intermediação', troca: 'Troca' };
    const secoes = [
      { titulo: 'Entrada', resumo: [['Operação', ORIG[v.origem] || v.origem || '–'], ['Data de entrada', dataBR(v.data_entrada)], ['Adquirido de', nomePessoa(v.fornecedor_id) || '–'], ['Valor da entrada', brl(v.valor_compra)],
        ['Forma de pagamento', FORMAS[v.forma_pagamento_compra] || v.forma_pagamento_compra || '–'], ['Situação', v.compra_pago ? 'Paga' : 'A pagar'], ['Dias no estoque', String(v.dias_patio)], ['Km na entrada', v.km != null ? Number(v.km).toLocaleString('pt-BR') : '–']] },
      { titulo: 'Custos de preparação', colunas: [{ label: 'Data', w: 1 }, { label: 'Categoria', w: 2 }, { label: 'Descrição', w: 4 }, { label: 'Fornecedor', w: 2 }, { label: 'Valor', w: 1.3, align: 'right' }],
        linhas: custos.map((c) => [dataBR(c.data), c.categoria || '', c.descricao || '', c.fornecedor || '', brl(c.valor)]), total: ['', '', '', 'Total', brl(v.custos_total)] },
      { titulo: 'Resultado', resumo: [['Custo total', brl(v.custo_total)], ['Preço anunciado', brl(v.preco_venda)], ...(venda ? [['Vendido por', brl(venda.valor_venda)], ['Cliente', venda.cliente_nome], ['Data da venda', dataBR(venda.data_venda)], ['Comissão', brl(venda.comissao_valor || 0)], ['Lucro', brl(venda.valor_venda - v.custo_total - (venda.comissao_valor || 0))]] : [['Margem prevista', v.margem != null ? brl(v.margem) : '–']])] },
    ];
    if (distratos.length) secoes.push({ titulo: 'Distratos', colunas: [{ label: 'Data', w: 1 }, { label: 'Tipo', w: 1.4 }, { label: 'Motivo', w: 5 }, { label: 'Valor a restituir', w: 1.4, align: 'right' }], linhas: distratos.map((d) => [dataBR(d.data), TIPOS_DISTRATO[d.tipo], d.motivo || '', brl(d.valor_devolver)]) });
    const buf = await relatorioPDF({ titulo: `Extrato do veículo – ${descVeiculo(v)}`, subtitulo: [v.placa, v.ano_fab || v.ano_mod ? `${v.ano_fab || ''}/${v.ano_mod || ''}` : '', v.cor, `emitido em ${dataBR(today())}`].filter(Boolean).join(' · '), secoes });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="extrato-${v.placa || v.id}.pdf"`);
    res.send(buf);
  });

  // ---------------- distratos ----------------
  api.get('/distratos', can('estoque'), (req, res) => {
    const where = [], p = [];
    if (TIPOS_DISTRATO[req.query.tipo]) { where.push('d.tipo=?'); p.push(req.query.tipo); }
    if (!req.user.perms.includes('custos')) where.push("d.tipo='venda'"); // valores de entrada são restritos
    if (req.query.veiculo_id) { where.push('d.veiculo_id=?'); p.push(req.query.veiculo_id); }
    if (req.query.de) { where.push('d.data>=?'); p.push(req.query.de); }
    if (req.query.ate) { where.push('d.data<=?'); p.push(req.query.ate); }
    const rows = db.prepare(`SELECT d.*, pe.nome pessoa_nome, v.marca, v.modelo, v.versao, v.placa, u.nome criado_por_nome, doc.assinado_em
      FROM distratos d LEFT JOIN pessoas pe ON pe.id=d.pessoa_id LEFT JOIN veiculos v ON v.id=d.veiculo_id LEFT JOIN users u ON u.id=d.criado_por LEFT JOIN documentos doc ON doc.id=d.documento_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.data DESC, d.id DESC LIMIT 500`).all(...p);
    res.json(rows.map((r) => ({ ...r, veiculo: r.marca ? descVeiculo(r) : '' })));
  });
  api.get('/distratos/:id', can('estoque'), (req, res) => {
    const d = db.prepare('SELECT d.*, pe.nome pessoa_nome FROM distratos d LEFT JOIN pessoas pe ON pe.id=d.pessoa_id WHERE d.id=?').get(req.params.id);
    if (!d) throw bad('Distrato não encontrado.', 404);
    if (d.tipo !== 'venda' && !req.user.perms.includes('custos')) throw bad('Sem permissão.', 403);
    res.json(d);
  });

  // cria o distrato e o contrato; com "efetivar", desfaz a operação no sistema
  api.post('/distratos', can('estoque'), (req, res) => {
    const b = req.body || {};
    const d = lerDistrato(b);
    const efetivar = !!b.efetivar && b.efetivar !== '0';
    let tipo, v, venda = null, pessoa;
    if (b.venda_id) {
      venda = db.prepare('SELECT * FROM vendas WHERE id=?').get(b.venda_id);
      if (!venda) throw bad('Venda não encontrada.');
      if (!req.user.perms.includes('vendas')) throw bad('Sem permissão para vendas.', 403);
      tipo = 'venda'; v = veiculo(venda.veiculo_id); pessoa = venda.cliente_id;
      if (efetivar && venda.status === 'cancelada') throw bad('Esta venda já está cancelada. Desmarque "cancelar a venda" para só gerar o contrato.');
    } else {
      v = veiculo(b.veiculo_id);
      if (!req.user.perms.includes('custos')) throw bad('Sem permissão para desfazer entradas.', 403);
      tipo = tipoEntrada(v.origem); pessoa = v.fornecedor_id;
      if (!pessoa) throw bad('Informe em "Editar dados" de quem o veículo foi adquirido antes de gerar o distrato.');
      if (efetivar && v.status === 'vendido') throw bad('Veículo vendido: faça primeiro o distrato da venda.');
      if (efetivar && v.status === 'devolvido') throw bad('Este veículo já foi devolvido.');
    }
    if (efetivar && !gestor(req)) throw bad('Apenas administradores ou gerentes podem desfazer a operação.', 403);
    const id = db.transaction(() => {
      const r = db.prepare('INSERT INTO distratos(tipo,veiculo_id,venda_id,pessoa_id,data,hora,km,motivo,valor_devolver,multa,observacoes,efetivado,criado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(tipo, v.id, venda ? venda.id : null, pessoa, d.data, d.hora, d.km, d.motivo, d.valor_devolver, d.multa, d.observacoes, efetivar ? 1 : 0, req.user.id);
      const doc = gerarDoc(tipo === 'venda' ? 'distrato_venda' : 'distrato_entrada', { veiculo_id: v.id, venda_id: venda && venda.id, pessoa_id: pessoa, extra: ctxDistrato({ ...d, tipo }),
        titulo: `Distrato de ${TIPOS_DISTRATO[tipo].toLowerCase()} – ${descVeiculo(v)}` }, req.user);
      db.prepare('UPDATE distratos SET documento_id=? WHERE id=?').run(doc, r.lastInsertRowid);
      if (efetivar && venda) cancelarVenda(venda.id, `Distrato nº ${r.lastInsertRowid}. ${d.motivo || ''}`, req.user);
      if (efetivar && !venda) {
        db.prepare("UPDATE veiculos SET status='devolvido', publicado=0, destaque=0, obs_internas=TRIM(COALESCE(obs_internas,'')||?) WHERE id=?")
          .run(`\nDevolvido em ${dataBR(d.data)} (distrato nº ${r.lastInsertRowid}) por ${req.user.nome}.`, v.id);
        syncCompraLancamento(db.prepare('SELECT * FROM veiculos WHERE id=?').get(v.id), req.user.id);
      }
      if (efetivar && d.km != null && venda) db.prepare('UPDATE veiculos SET km=? WHERE id=? AND (km IS NULL OR km<?)').run(d.km, v.id, d.km);
      return r.lastInsertRowid;
    })();
    if (efetivar && !venda) require('./routes-olx').aoVender(v.id);
    const out = db.prepare('SELECT * FROM distratos WHERE id=?').get(id);
    res.json(out);
  });

  // editar: atualiza os dados e refaz o texto do contrato (se ainda não foi assinado)
  api.put('/distratos/:id', can('estoque'), (req, res) => {
    const cur = db.prepare('SELECT * FROM distratos WHERE id=?').get(req.params.id);
    if (!cur) throw bad('Distrato não encontrado.', 404);
    if (cur.tipo !== 'venda' && !req.user.perms.includes('custos')) throw bad('Sem permissão.', 403);
    const d = lerDistrato(req.body || {});
    const doc = cur.documento_id ? db.prepare('SELECT * FROM documentos WHERE id=?').get(cur.documento_id) : null;
    if (doc && doc.assinado_em) throw bad('O contrato deste distrato já foi assinado e não pode mudar.');
    db.transaction(() => {
      db.prepare('UPDATE distratos SET data=?,hora=?,km=?,motivo=?,valor_devolver=?,multa=?,observacoes=? WHERE id=?')
        .run(d.data, d.hora, d.km, d.motivo, d.valor_devolver, d.multa, d.observacoes, cur.id);
      if (doc) {
        const m = db.prepare('SELECT * FROM modelos WHERE id=?').get(doc.modelo_id) || db.prepare('SELECT * FROM modelos WHERE tipo=? AND ativo=1 ORDER BY id LIMIT 1').get(doc.tipo);
        if (m) {
          const ctx = { ...buildContext({ venda_id: cur.venda_id, veiculo_id: cur.veiculo_id, pessoa_id: cur.tipo === 'venda' ? cur.pessoa_id : null }), ...ctxDistrato({ ...d, tipo: cur.tipo }) };
          db.prepare('UPDATE documentos SET conteudo=? WHERE id=?').run(renderTemplate(m.conteudo, ctx), doc.id);
        }
      }
    })();
    res.json({ ok: true });
  });

  api.delete('/distratos/:id', can('estoque'), (req, res) => {
    if (!gestor(req)) throw bad('Apenas administradores ou gerentes podem excluir distratos.', 403);
    const d = db.prepare('SELECT * FROM distratos WHERE id=?').get(req.params.id);
    if (!d) throw bad('Distrato não encontrado.', 404);
    if (d.efetivado && d.tipo !== 'venda') {
      const v = d.veiculo_id && db.prepare('SELECT status FROM veiculos WHERE id=?').get(d.veiculo_id);
      if (v && v.status === 'devolvido') throw bad('Este distrato devolveu o veículo. Use "Reativar entrada" no veículo antes de excluir.');
    }
    db.prepare('DELETE FROM distratos WHERE id=?').run(d.id);
    res.json({ ok: true });
  });

  // desfaz a devolução: o veículo volta ao estoque e a compra volta para o financeiro
  api.post('/veiculos/:id/reativar', can('custos'), (req, res) => {
    if (!gestor(req)) throw bad('Apenas administradores ou gerentes podem reativar a entrada.', 403);
    const v = veiculo(req.params.id);
    if (v.status !== 'devolvido') throw bad('Este veículo não está devolvido.');
    db.transaction(() => {
      db.prepare("UPDATE veiculos SET status='disponivel', obs_internas=TRIM(COALESCE(obs_internas,'')||?) WHERE id=?").run(`\nEntrada reativada em ${dataBR(today())} por ${req.user.nome}.`, v.id);
      db.prepare("UPDATE lancamentos SET status='pendente' WHERE veiculo_id=? AND categoria='Compra de veículos' AND venda_id IS NULL AND status='cancelado'").run(v.id);
      syncCompraLancamento(db.prepare('SELECT * FROM veiculos WHERE id=?').get(v.id), req.user.id);
      db.prepare("UPDATE distratos SET efetivado=0 WHERE veiculo_id=? AND tipo!='venda' AND efetivado=1").run(v.id);
    })();
    res.json({ ok: true });
  });
};
module.exports.GRUPOS = GRUPOS;
