// Preparação do veículo: etapas padrão da loja e checklist de cada carro (responsável, prazo, situação).
const { db } = require('./db');
const { today, descVeiculo } = require('./util');
const { bad } = require('./routes-cadastros');

const SITUACOES = ['pendente', 'andamento', 'feito', 'na'];
const ABERTA = "p.situacao IN ('pendente','andamento')";

function somaDias(n) {
  const d = new Date(); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// cria o checklist padrão para um veículo que ainda não tem nenhum item
function criarChecklist(veiculoId) {
  if (db.prepare('SELECT 1 FROM veiculo_preparacao WHERE veiculo_id=? LIMIT 1').get(veiculoId)) return 0;
  const etapas = db.prepare('SELECT * FROM prep_etapas WHERE ativo=1 ORDER BY ordem,id').all();
  const ins = db.prepare('INSERT INTO veiculo_preparacao(veiculo_id,etapa_id,nome,ordem,prazo) VALUES (?,?,?,?,?)');
  db.transaction(() => etapas.forEach((e) => ins.run(veiculoId, e.id, e.nome, e.ordem, e.prazo_dias ? somaDias(e.prazo_dias) : null)))();
  return etapas.length;
}

const itensVeiculo = (id) => db.prepare(`SELECT p.*, u.nome responsavel_nome, a.nome atualizado_por_nome FROM veiculo_preparacao p
  LEFT JOIN users u ON u.id=p.responsavel_id LEFT JOIN users a ON a.id=p.atualizado_por WHERE p.veiculo_id=? ORDER BY p.ordem, p.id`).all(id);

function resumo(itens) {
  const validos = itens.filter((i) => i.situacao !== 'na');
  const feitos = validos.filter((i) => i.situacao === 'feito').length;
  const hoje = today();
  return {
    total: validos.length, feitos,
    abertos: validos.length - feitos,
    vencidos: itens.filter((i) => (i.situacao === 'pendente' || i.situacao === 'andamento') && i.prazo && i.prazo < hoje).length,
    pct: validos.length ? Math.round((feitos / validos.length) * 100) : 0,
    pronto: itens.length > 0 && validos.length === feitos,
  };
}

// contadores para o painel
function indicadores(userId) {
  const hoje = today();
  const r = db.prepare(`SELECT COUNT(*) abertas, COALESCE(SUM(p.prazo IS NOT NULL AND p.prazo<?),0) vencidas, COALESCE(SUM(p.responsavel_id=?),0) minhas,
    COUNT(DISTINCT p.veiculo_id) veiculos FROM veiculo_preparacao p JOIN veiculos v ON v.id=p.veiculo_id WHERE v.status NOT IN ('vendido','devolvido') AND ${ABERTA}`).get(hoje, userId);
  return r;
}

function atualizarItem(id, d, userId) {
  const cur = db.prepare('SELECT * FROM veiculo_preparacao WHERE id=?').get(id);
  if (!cur) throw bad('Etapa não encontrada.');
  const set = {};
  if (d.nome !== undefined) { const n = String(d.nome || '').trim(); if (!n) throw bad('Informe o nome da etapa.'); set.nome = n.slice(0, 120); }
  if (d.responsavel_id !== undefined) set.responsavel_id = Number(d.responsavel_id) || null;
  if (d.prazo !== undefined) { if (d.prazo && !/^\d{4}-\d{2}-\d{2}$/.test(d.prazo)) throw bad('Prazo inválido.'); set.prazo = d.prazo || null; }
  if (d.observacao !== undefined) set.observacao = String(d.observacao || '').slice(0, 500) || null;
  if (d.situacao !== undefined) {
    if (!SITUACOES.includes(d.situacao)) throw bad('Situação inválida.');
    set.situacao = d.situacao;
    if (d.situacao !== cur.situacao) set.concluido_em = d.situacao === 'feito' ? today() : null;
  }
  const keys = Object.keys(set);
  if (!keys.length) return false;
  const mudou = keys.some((k) => (cur[k] ?? null) !== (set[k] ?? null));
  if (!mudou) return false;
  db.prepare(`UPDATE veiculo_preparacao SET ${keys.map((k) => k + '=?').join(',')}, atualizado_por=?, atualizado_em=datetime('now','localtime') WHERE id=?`)
    .run(...keys.map((k) => set[k]), userId, id);
  return true;
}

function rotas(api, can) {
  // pessoas que podem ser responsáveis por uma etapa
  api.get('/preparacao/responsaveis', can('estoque'), (req, res) => {
    res.json(db.prepare('SELECT id, nome FROM users WHERE ativo=1 ORDER BY nome').all());
  });

  // ----- etapas padrão da loja -----
  api.get('/preparacao/etapas', can('estoque'), (req, res) => {
    res.json(db.prepare('SELECT * FROM prep_etapas WHERE ativo=1 ORDER BY ordem,id').all());
  });
  api.post('/preparacao/etapas', can('config'), (req, res) => {
    const nome = String(req.body?.nome || '').trim();
    if (!nome) throw bad('Informe o nome da etapa.');
    const ordem = (db.prepare('SELECT MAX(ordem) m FROM prep_etapas WHERE ativo=1').get().m || 0) + 1;
    const pd = req.body?.prazo_dias === '' || req.body?.prazo_dias == null ? null : Math.max(0, Math.round(Number(req.body.prazo_dias) || 0));
    res.json({ id: db.prepare('INSERT INTO prep_etapas(nome,ordem,prazo_dias) VALUES (?,?,?)').run(nome.slice(0, 120), ordem, pd).lastInsertRowid });
  });
  api.put('/preparacao/etapas/:id', can('config'), (req, res) => {
    const e = db.prepare('SELECT * FROM prep_etapas WHERE id=? AND ativo=1').get(req.params.id);
    if (!e) throw bad('Etapa não encontrada.');
    const nome = req.body?.nome !== undefined ? String(req.body.nome || '').trim() : e.nome;
    if (!nome) throw bad('Informe o nome da etapa.');
    const pd = req.body?.prazo_dias === undefined ? e.prazo_dias : req.body.prazo_dias === '' || req.body.prazo_dias == null ? null : Math.max(0, Math.round(Number(req.body.prazo_dias) || 0));
    db.prepare('UPDATE prep_etapas SET nome=?, prazo_dias=? WHERE id=?').run(nome.slice(0, 120), pd, e.id);
    res.json({ ok: true });
  });
  api.put('/preparacao/etapas-ordem', can('config'), (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [];
    const up = db.prepare('UPDATE prep_etapas SET ordem=? WHERE id=?');
    db.transaction(() => ids.forEach((id, i) => up.run(i + 1, id)))();
    res.json({ ok: true });
  });
  // remover tira da lista padrão; checklists que já usam a etapa continuam iguais
  api.delete('/preparacao/etapas/:id', can('config'), (req, res) => {
    db.prepare('UPDATE prep_etapas SET ativo=0 WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  });

  // ----- checklist de um veículo -----
  api.get('/veiculos/:id/preparacao', can('estoque'), (req, res) => {
    const v = db.prepare('SELECT id FROM veiculos WHERE id=?').get(req.params.id);
    if (!v) return res.status(404).json({ error: 'Veículo não encontrado.' });
    const itens = itensVeiculo(v.id);
    res.json({ itens, resumo: resumo(itens) });
  });
  // {padrao:true} aplica as etapas da loja; {nome} adiciona uma etapa avulsa
  api.post('/veiculos/:id/preparacao', can('estoque'), (req, res) => {
    const v = db.prepare('SELECT id, status FROM veiculos WHERE id=?').get(req.params.id);
    if (!v) return res.status(404).json({ error: 'Veículo não encontrado.' });
    if (req.body?.padrao) {
      if (!criarChecklist(v.id)) throw bad('Este veículo já tem checklist, ou a loja não tem etapas padrão cadastradas.');
      return res.json({ ok: true });
    }
    const nome = String(req.body?.nome || '').trim();
    if (!nome) throw bad('Informe o nome da etapa.');
    const ordem = (db.prepare('SELECT MAX(ordem) m FROM veiculo_preparacao WHERE veiculo_id=?').get(v.id).m || 0) + 1;
    const prazo = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.prazo || '') ? req.body.prazo : null;
    const id = db.prepare('INSERT INTO veiculo_preparacao(veiculo_id,nome,ordem,prazo,responsavel_id,atualizado_por) VALUES (?,?,?,?,?,?)')
      .run(v.id, nome.slice(0, 120), ordem, prazo, Number(req.body?.responsavel_id) || null, req.user.id).lastInsertRowid;
    res.json({ id });
  });
  api.put('/preparacao/itens/:id', can('estoque'), (req, res) => {
    atualizarItem(Number(req.params.id), req.body || {}, req.user.id);
    const it = db.prepare('SELECT veiculo_id FROM veiculo_preparacao WHERE id=?').get(req.params.id);
    res.json({ ok: true, resumo: resumo(itensVeiculo(it.veiculo_id)) });
  });
  api.delete('/preparacao/itens/:id', can('estoque'), (req, res) => {
    db.prepare('DELETE FROM veiculo_preparacao WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  });
  // várias etapas de uma vez (tela geral de preparação)
  api.put('/preparacao/itens', can('estoque'), (req, res) => {
    const lista = Array.isArray(req.body?.itens) ? req.body.itens : [];
    if (!lista.length) throw bad('Nenhuma alteração enviada.');
    let n = 0;
    db.transaction(() => lista.forEach((d) => { if (atualizarItem(Number(d.id), d, req.user.id)) n++; }))();
    res.json({ ok: true, alteradas: n });
  });

  // ----- visão geral: etapas de todos os carros no estoque -----
  api.get('/preparacao', can('estoque'), (req, res) => {
    const hoje = today();
    const where = ["v.status NOT IN ('vendido','devolvido')"]; const params = [];
    const sit = req.query.situacao || 'abertas';
    if (sit === 'abertas') where.push(ABERTA);
    else if (sit === 'vencidas') { where.push(ABERTA, 'p.prazo IS NOT NULL AND p.prazo<?'); params.push(hoje); }
    else if (sit === 'concluidas') where.push("p.situacao IN ('feito','na')");
    const r = req.query.responsavel;
    if (r === 'eu') { where.push('p.responsavel_id=?'); params.push(req.user.id); }
    else if (r === 'sem') where.push('p.responsavel_id IS NULL');
    else if (Number(r)) { where.push('p.responsavel_id=?'); params.push(Number(r)); }
    if (Number(req.query.veiculo)) { where.push('v.id=?'); params.push(Number(req.query.veiculo)); }
    const rows = db.prepare(`SELECT p.*, u.nome responsavel_nome, v.marca, v.modelo, v.versao, v.ano_fab, v.ano_mod, v.placa, v.status veiculo_status, v.data_entrada
      FROM veiculo_preparacao p JOIN veiculos v ON v.id=p.veiculo_id LEFT JOIN users u ON u.id=p.responsavel_id
      WHERE ${where.join(' AND ')} ORDER BY v.data_entrada, v.id, p.ordem, p.id`).all(...params);
    const grupos = [];
    const porId = {};
    for (const it of rows) {
      if (!porId[it.veiculo_id]) {
        const todos = itensVeiculo(it.veiculo_id);
        porId[it.veiculo_id] = { veiculo_id: it.veiculo_id, veiculo: descVeiculo(it), placa: it.placa, status: it.veiculo_status, data_entrada: it.data_entrada, resumo: resumo(todos), itens: [] };
        grupos.push(porId[it.veiculo_id]);
      }
      const { marca, modelo, versao, ano_fab, ano_mod, placa, veiculo_status, data_entrada, ...item } = it;
      porId[it.veiculo_id].itens.push(item);
    }
    const sem = db.prepare(`SELECT v.id, v.marca, v.modelo, v.versao, v.ano_fab, v.ano_mod, v.placa FROM veiculos v
      WHERE v.status='preparacao' AND NOT EXISTS (SELECT 1 FROM veiculo_preparacao p WHERE p.veiculo_id=v.id) ORDER BY v.data_entrada`).all()
      .map((v) => ({ id: v.id, veiculo: descVeiculo(v), placa: v.placa }));
    res.json({ indicadores: indicadores(req.user.id), grupos, sem_checklist: sem, hoje });
  });
}

module.exports = { rotas, criarChecklist, indicadores, resumoVeiculo: (id) => resumo(itensVeiculo(id)) };
