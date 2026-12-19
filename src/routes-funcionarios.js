// Funcionários: cadastro, vales, extrato do mês (salário − vales − descontos + acréscimos), fechamento e recibos
const { db, getSettings, contaPadrao } = require('./db');
const { today, brl, dataBR, dataExtenso, valorExtenso } = require('./util');
const { bad } = require('./routes-cadastros');

const CAMPOS = ['nome', 'cpf', 'cargo', 'telefone', 'email', 'pix', 'salario', 'admissao', 'demissao', 'observacoes', 'user_id'];
function dados(b) {
  const d = {};
  CAMPOS.forEach((k) => { const v = b[k]; d[k] = v === '' || v == null ? null : typeof v === 'string' ? v.trim().slice(0, k === 'observacoes' ? 1000 : 150) : v; });
  d.salario = Number(d.salario) > 0 ? Number(d.salario) : 0;
  d.user_id = Number(d.user_id) || null;
  if (!d.nome) throw bad('Informe o nome do funcionário.');
  if (d.admissao && !/^\d{4}-\d{2}-\d{2}$/.test(d.admissao)) d.admissao = null;
  if (d.demissao && !/^\d{4}-\d{2}-\d{2}$/.test(d.demissao)) d.demissao = null;
  return d;
}

// ---------- meses ----------
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const mesValido = (c) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(c || ''));
const dataValida = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const addMes = (c, n) => { const [y, m] = c.split('-').map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const mesNome = (c) => `${MESES[Number(c.slice(5, 7)) - 1]}/${c.slice(0, 4)}`;
const mesCurto = (c) => `${MESES[Number(c.slice(5, 7)) - 1].slice(0, 3)}/${c.slice(0, 4)}`;
const soma = (a) => r2(a.reduce((x, i) => x + (Number(i.valor) || 0), 0));

const getFunc = (id) => {
  const f = db.prepare('SELECT f.*, u.nome usuario_nome FROM funcionarios f LEFT JOIN users u ON u.id=f.user_id WHERE f.id=?').get(id);
  if (!f) throw bad('Funcionário não encontrado.', 404);
  return f;
};

// fechamento cujo lançamento foi excluído ou cancelado no financeiro: o mês volta a ficar aberto
function folhaDoMes(fid, comp) {
  const fo = db.prepare('SELECT * FROM folhas WHERE funcionario_id=? AND competencia=?').get(fid, comp);
  if (!fo) return null;
  if (fo.valor_lancado > 0.009) {
    const l = fo.lancamento_id && db.prepare('SELECT status FROM lancamentos WHERE id=?').get(fo.lancamento_id);
    if (!l || l.status === 'cancelado') { apagarFolha(fo); return null; }
  }
  return fo;
}
function apagarFolha(fo) {
  db.prepare('DELETE FROM folha_itens WHERE folha_origem_id=?').run(fo.id);
  db.prepare('DELETE FROM folhas WHERE id=?').run(fo.id);
}
const mesFechado = (fid, comp) => !!folhaDoMes(fid, comp);
function exigeAberto(fid, comp) {
  if (mesFechado(fid, comp)) throw bad(`O mês de ${mesNome(comp)} já foi fechado. Reabra o mês para mudar.`);
}

// salário do mês: zero antes da admissão e depois da demissão
const salarioBase = (f, comp) => ((f.admissao && f.admissao.slice(0, 7) > comp) || (f.demissao && f.demissao.slice(0, 7) < comp) ? 0 : (f.salario || 0));

function extrato(f, comp) {
  const fo = folhaDoMes(f.id, comp);
  const itens = db.prepare(`SELECT i.*, l.data_pagamento, l.status lanc_status FROM folha_itens i LEFT JOIN lancamentos l ON l.id=i.lancamento_id
    WHERE i.funcionario_id=? AND i.competencia=? AND (i.lancamento_id IS NULL OR l.status!='cancelado') ORDER BY COALESCE(l.data_pagamento, substr(i.criado_em,1,10)), i.id`).all(f.id, comp);
  // vale lançado direto no Contas a pagar (categoria Adiantamento salarial, sem passar pelo botão "Dar vale")
  const avulsos = db.prepare(`SELECT l.id lancamento_id, l.valor, l.descricao, COALESCE(l.data_pagamento,l.vencimento) data_pagamento, l.status lanc_status FROM lancamentos l
    WHERE l.funcionario_id=? AND l.categoria='Adiantamento salarial' AND l.status!='cancelado' AND NOT EXISTS (SELECT 1 FROM folha_itens i WHERE i.lancamento_id=l.id)
      AND COALESCE(l.competencia, substr(COALESCE(l.data_pagamento,l.vencimento),1,7))=?`).all(f.id, comp)
    .map((a) => ({ ...a, id: null, tipo: 'vale', avulso: true }));
  const vales = [...itens.filter((i) => i.tipo === 'vale'), ...avulsos].sort((a, b) => String(a.data_pagamento).localeCompare(String(b.data_pagamento)));
  const descontos = itens.filter((i) => i.tipo === 'desconto'), acrescimos = itens.filter((i) => i.tipo === 'acrescimo');
  const salarios = db.prepare(`SELECT l.id, l.descricao, l.valor, l.vencimento, l.data_pagamento, l.status FROM lancamentos l
    WHERE l.funcionario_id=? AND l.status!='cancelado' AND l.categoria LIKE 'Sal%' AND COALESCE(l.competencia, substr(l.vencimento,1,7))=?
    ORDER BY COALESCE(l.data_pagamento,l.vencimento), l.id`).all(f.id, comp);
  const comissoes = f.user_id ? db.prepare(`SELECT l.id, l.descricao, l.valor, l.status, l.data_pagamento, l.vencimento, s.data_venda FROM lancamentos l JOIN vendas s ON s.id=l.venda_id
    WHERE l.categoria='Comissões' AND l.tipo='saida' AND l.status!='cancelado' AND s.vendedor_id=? AND substr(s.data_venda,1,7)=? ORDER BY s.data_venda, l.id`).all(f.user_id, comp) : [];

  const t = { salario: fo ? fo.salario : salarioBase(f, comp), acrescimos: soma(acrescimos), descontos: soma(descontos), vales: soma(vales) };
  t.liquido = r2(t.salario + t.acrescimos - t.descontos - t.vales);
  t.salario_pago = soma(salarios.filter((s) => s.status === 'pago'));
  t.salario_pendente = soma(salarios.filter((s) => s.status !== 'pago'));
  t.falta_pagar = r2(Math.max(0, t.liquido - t.salario_pago));
  t.falta_lancar = r2(t.liquido - t.salario_pago - t.salario_pendente); // negativo: pagou além do salário (vale maior)
  t.comissoes = soma(comissoes);
  t.comissoes_pendentes = soma(comissoes.filter((c) => c.status !== 'pago'));
  t.recebido_mes = r2(soma(vales.filter((v) => v.lanc_status === 'pago')) + t.salario_pago + soma(comissoes.filter((c) => c.status === 'pago')));
  const status = !fo ? 'aberto' : t.salario_pendente > 0.009 || t.falta_pagar > 0.009 ? 'fechado' : 'quitado';
  return { competencia: comp, nome_mes: mesNome(comp), status, folha: fo, totais: t, vales, descontos, acrescimos, salarios, comissoes };
}

module.exports = function (api, can) {
  api.get('/funcionarios', can('financeiro'), (req, res) => {
    if (req.query.simples) return res.json(db.prepare('SELECT id,nome,cargo,salario,ativo FROM funcionarios ORDER BY ativo DESC, nome').all());
    const ano = today().slice(0, 4), mes = today().slice(0, 7);
    const rows = db.prepare(`SELECT f.*,
        (SELECT COALESCE(SUM(valor),0) FROM lancamentos l WHERE l.funcionario_id=f.id AND l.status='pago' AND substr(l.data_pagamento,1,4)=?) pago_ano,
        (SELECT MAX(data_pagamento) FROM lancamentos l WHERE l.funcionario_id=f.id AND l.status='pago') ultimo_pagamento,
        (SELECT COALESCE(SUM(valor),0) FROM lancamentos l WHERE l.funcionario_id=f.id AND l.status='pendente') a_pagar
      FROM funcionarios f ORDER BY f.ativo DESC, f.nome`).all(ano);
    rows.forEach((f) => { if (!f.ativo) return; const e = extrato(f, mes); f.mes = { status: e.status, vales: e.totais.vales, falta_pagar: e.totais.falta_pagar }; });
    res.json(rows);
  });
  api.get('/funcionarios/:id', can('financeiro'), (req, res) => {
    const f = getFunc(req.params.id);
    f.pagamentos = db.prepare(`SELECT l.id,l.descricao,l.categoria,l.valor,l.vencimento,l.data_pagamento,l.status,l.competencia,c.nome conta_nome FROM lancamentos l
      LEFT JOIN contas c ON c.id=l.conta_id WHERE l.funcionario_id=? AND l.status!='cancelado' ORDER BY COALESCE(l.data_pagamento,l.vencimento) DESC, l.id DESC LIMIT 500`).all(f.id);
    const comp = mesValido(req.query.comp) ? req.query.comp : today().slice(0, 7);
    f.extrato = extrato(f, comp);
    // meses já fechados (o formulário do vale só oferece meses em aberto)
    f.fechados = db.prepare('SELECT competencia FROM folhas WHERE funcionario_id=? ORDER BY competencia').all(f.id).map((r) => r.competencia).filter((c) => folhaDoMes(f.id, c));
    // meses anteriores fechados com saldo ainda a pagar, ou abertos com vale e sem salário
    f.pendencias = db.prepare('SELECT competencia FROM folhas WHERE funcionario_id=? AND competencia<? ORDER BY competencia DESC LIMIT 24').all(f.id, comp)
      .map((r) => extrato(f, r.competencia)).filter((e) => e.status === 'fechado').map((e) => ({ competencia: e.competencia, nome_mes: e.nome_mes, falta: e.totais.falta_pagar }));
    res.json(f);
  });
  api.get('/funcionarios/:id/extrato', can('financeiro'), (req, res) => {
    if (!mesValido(req.query.comp)) throw bad('Mês inválido.');
    res.json(extrato(getFunc(req.params.id), req.query.comp));
  });
  api.post('/funcionarios', can('financeiro'), (req, res) => {
    const d = dados(req.body || {});
    const r = db.prepare(`INSERT INTO funcionarios(${CAMPOS.join(',')}) VALUES (${CAMPOS.map(() => '?').join(',')})`).run(...CAMPOS.map((k) => d[k]));
    res.json({ id: r.lastInsertRowid });
  });
  api.put('/funcionarios/:id', can('financeiro'), (req, res) => {
    const cur = getFunc(req.params.id);
    const d = dados(req.body || {});
    const ativo = req.body.ativo === 0 || req.body.ativo === '0' ? 0 : 1;
    db.prepare(`UPDATE funcionarios SET ${CAMPOS.map((k) => k + '=?').join(',')}, ativo=? WHERE id=?`).run(...CAMPOS.map((k) => d[k]), ativo, cur.id);
    res.json({ ok: true });
  });
  api.delete('/funcionarios/:id', can('financeiro'), (req, res) => {
    const cur = db.prepare('SELECT * FROM funcionarios WHERE id=?').get(req.params.id);
    if (!cur) return res.json({ ok: true });
    // com pagamentos lançados, só desativa (o histórico continua)
    if (db.prepare('SELECT 1 FROM lancamentos WHERE funcionario_id=?').get(cur.id) || db.prepare('SELECT 1 FROM folha_itens WHERE funcionario_id=?').get(cur.id)) {
      db.prepare('UPDATE funcionarios SET ativo=0 WHERE id=?').run(cur.id);
      return res.json({ ok: true, inativado: true });
    }
    db.prepare('DELETE FROM funcionarios WHERE id=?').run(cur.id);
    res.json({ ok: true });
  });

  // ---------- vale / empréstimo: sai do caixa já pago e é descontado no(s) mês(es) ----------
  api.post('/funcionarios/:id/vales', can('financeiro'), (req, res) => {
    const f = getFunc(req.params.id), b = req.body || {};
    const valor = r2(b.valor);
    if (!(valor > 0)) throw bad('Informe o valor do vale.');
    const data = dataValida(b.data) ? b.data : today();
    const comp = mesValido(b.competencia) ? b.competencia : data.slice(0, 7);
    const n = Math.max(1, Math.min(24, Math.floor(Number(b.parcelas) || 1)));
    if (n === 1 && f.salario > 0 && valor > f.salario + 0.009 && !b.confirmado) throw bad(`O vale (${brl(valor)}) é maior que o salário (${brl(f.salario)}). Para valores altos, use "Descontar em várias vezes".`);
    let id;
    db.transaction(() => {
      for (let i = 0; i < n; i++) exigeAberto(f.id, addMes(comp, i));
      const desc = n > 1 ? `Empréstimo – ${f.nome} (desconto em ${n}x a partir de ${mesCurto(comp)})` : `Vale – ${f.nome} (salário de ${mesCurto(comp)})`;
      id = db.prepare(`INSERT INTO lancamentos(tipo,descricao,categoria,valor,vencimento,data_pagamento,status,conta_id,forma,observacoes,funcionario_id,competencia,criado_por)
        VALUES ('saida',?,'Adiantamento salarial',?,?,?,'pago',?,?,?,?,?,?)`)
        .run(desc, valor, data, data, Number(b.conta_id) || contaPadrao(), b.forma || null, String(b.observacoes || '').trim().slice(0, 500) || null, f.id, comp, req.user.id).lastInsertRowid;
      const parte = Math.floor((valor / n) * 100) / 100;
      const ins = db.prepare('INSERT INTO folha_itens(funcionario_id,competencia,tipo,descricao,valor,lancamento_id,parcela,parcelas,criado_por) VALUES (?,?,?,?,?,?,?,?,?)');
      for (let i = 0; i < n; i++) {
        const v = i === n - 1 ? r2(valor - parte * (n - 1)) : parte;
        ins.run(f.id, addMes(comp, i), 'vale', n > 1 ? `Parcela ${i + 1}/${n} do empréstimo de ${dataBR(data)}` : `Vale de ${dataBR(data)}`, v, id, i + 1, n, req.user.id);
      }
    })();
    res.json({ ok: true, id });
  });
  api.delete('/funcionarios/:id/vales/:lanc', can('financeiro'), (req, res) => {
    const f = getFunc(req.params.id);
    const l = db.prepare("SELECT * FROM lancamentos WHERE id=? AND funcionario_id=? AND categoria='Adiantamento salarial'").get(req.params.lanc, f.id);
    if (!l) return res.json({ ok: true });
    const meses = db.prepare('SELECT DISTINCT competencia FROM folha_itens WHERE lancamento_id=?').all(l.id).map((r) => r.competencia);
    if (!meses.length) meses.push(l.competencia || String(l.data_pagamento || l.vencimento).slice(0, 7));
    db.transaction(() => {
      meses.forEach((c) => exigeAberto(f.id, c));
      require('./routes-socios').desfazerPagoPorSocio(l);
      db.prepare('DELETE FROM lancamentos WHERE id=?').run(l.id);
    })();
    res.json({ ok: true });
  });

  // ---------- descontos e acréscimos do mês ----------
  api.post('/funcionarios/:id/itens', can('financeiro'), (req, res) => {
    const f = getFunc(req.params.id), b = req.body || {};
    if (!['desconto', 'acrescimo'].includes(b.tipo)) throw bad('Escolha desconto ou acréscimo.');
    if (!mesValido(b.competencia)) throw bad('Mês inválido.');
    const valor = r2(b.valor);
    if (!(valor > 0)) throw bad('Informe o valor.');
    const descricao = String(b.descricao || '').trim().slice(0, 150);
    if (!descricao) throw bad('Diga do que se trata (ex.: falta do dia 12, hora extra).');
    exigeAberto(f.id, b.competencia);
    db.prepare('INSERT INTO folha_itens(funcionario_id,competencia,tipo,descricao,valor,criado_por) VALUES (?,?,?,?,?,?)').run(f.id, b.competencia, b.tipo, descricao, valor, req.user.id);
    res.json({ ok: true });
  });
  api.delete('/funcionarios/:id/itens/:item', can('financeiro'), (req, res) => {
    const it = db.prepare("SELECT * FROM folha_itens WHERE id=? AND funcionario_id=? AND tipo!='vale'").get(req.params.item, req.params.id);
    if (!it) return res.json({ ok: true });
    if (it.folha_origem_id) throw bad('Este desconto veio do fechamento do mês anterior. Para tirar, reabra aquele mês.');
    exigeAberto(it.funcionario_id, it.competencia);
    db.prepare('DELETE FROM folha_itens WHERE id=?').run(it.id);
    res.json({ ok: true });
  });

  // ---------- fechar o mês: lança o saldo do salário no Contas a pagar ----------
  api.post('/funcionarios/:id/folhas', can('financeiro'), (req, res) => {
    const f = getFunc(req.params.id), b = req.body || {};
    const comp = b.competencia;
    if (!mesValido(comp)) throw bad('Mês inválido.');
    let out;
    db.transaction(() => {
      exigeAberto(f.id, comp);
      const e = extrato(f, comp), t = e.totais;
      const salario = b.salario != null && b.salario !== '' && Number(b.salario) >= 0 ? r2(b.salario) : t.salario;
      const liquido = r2(salario + t.acrescimos - t.descontos - t.vales);
      const valor = r2(liquido - t.salario_pago - t.salario_pendente);
      const pago = b.status === 'pago';
      const venc = dataValida(b.vencimento) ? b.vencimento : today();
      const fid = db.prepare(`INSERT INTO folhas(funcionario_id,competencia,salario,acrescimos,descontos,vales,liquido,valor_lancado,fechado_por) VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(f.id, comp, salario, t.acrescimos, t.descontos, t.vales, liquido, Math.max(0, valor), req.user.id).lastInsertRowid;
      let lancId = null;
      if (valor > 0.009) {
        const partes = [`salário ${brl(salario)}`, t.acrescimos ? `+ acréscimos ${brl(t.acrescimos)}` : '', t.descontos ? `− descontos ${brl(t.descontos)}` : '', t.vales ? `− vales ${brl(t.vales)}` : '', t.salario_pago + t.salario_pendente ? `− já lançado ${brl(t.salario_pago + t.salario_pendente)}` : ''].filter(Boolean).join(' ');
        lancId = db.prepare(`INSERT INTO lancamentos(tipo,descricao,categoria,valor,vencimento,data_pagamento,status,conta_id,forma,observacoes,funcionario_id,competencia,criado_por)
          VALUES ('saida',?,'Salários e encargos',?,?,?,?,?,?,?,?,?,?)`)
          .run(`Salário ${mesCurto(comp)} – ${f.nome}`, valor, venc, pago ? venc : null, pago ? 'pago' : 'pendente', Number(b.conta_id) || contaPadrao(), b.forma || null,
            `Fechamento do mês: ${partes}.`, f.id, comp, req.user.id).lastInsertRowid;
        db.prepare('UPDATE folhas SET lancamento_id=? WHERE id=?').run(lancId, fid);
      } else if (valor < -0.009 && b.transportar) {
        // vale maior que o salário: a diferença vira desconto no mês seguinte
        const prox = addMes(comp, 1);
        exigeAberto(f.id, prox);
        db.prepare('INSERT INTO folha_itens(funcionario_id,competencia,tipo,descricao,valor,folha_origem_id,criado_por) VALUES (?,?,?,?,?,?,?)')
          .run(f.id, prox, 'desconto', `Vale acima do salário em ${mesCurto(comp)}`, r2(-valor), fid, req.user.id);
      }
      out = { ok: true, lancamento_id: lancId, valor: Math.max(0, valor) };
    })();
    res.json(out);
  });
  api.delete('/funcionarios/:id/folhas/:comp', can('financeiro'), (req, res) => {
    const f = getFunc(req.params.id);
    const fo = folhaDoMes(f.id, req.params.comp);
    if (!fo) return res.json({ ok: true });
    const l = fo.lancamento_id && db.prepare('SELECT * FROM lancamentos WHERE id=?').get(fo.lancamento_id);
    if (l && l.status === 'pago') throw bad('O saldo deste mês já foi pago. Estorne o pagamento em Contas a pagar antes de reabrir o mês.');
    const levado = db.prepare('SELECT competencia FROM folha_itens WHERE folha_origem_id=?').get(fo.id);
    if (levado) exigeAberto(f.id, levado.competencia);
    db.transaction(() => {
      apagarFolha(fo);
      if (l) db.prepare('DELETE FROM lancamentos WHERE id=?').run(l.id);
    })();
    res.json({ ok: true });
  });

  // ---------- recibos (página para imprimir/assinar) ----------
  api.get('/funcionarios/:id/recibo', can('financeiro'), (req, res) => {
    const f = getFunc(req.params.id);
    if (req.query.lanc) {
      const l = db.prepare('SELECT * FROM lancamentos WHERE id=? AND funcionario_id=?').get(req.query.lanc, f.id);
      if (!l) return res.status(404).send('Pagamento não encontrado.');
      if (l.categoria !== 'Adiantamento salarial') return res.redirect(`recibo?comp=${l.competencia || l.vencimento.slice(0, 7)}`);
      const parc = db.prepare('SELECT competencia, valor FROM folha_itens WHERE lancamento_id=? ORDER BY competencia').all(l.id);
      return res.send(reciboVale(f, l, parc));
    }
    if (!mesValido(req.query.comp)) return res.status(400).send('Mês inválido.');
    res.send(reciboMes(f, extrato(f, req.query.comp)));
  });
};

// ---------- HTML dos recibos ----------
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cnpjFmt = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : c; };
const cpfFmt = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : c; };
const waLink = (tel, texto) => { const n = String(tel || '').replace(/\D/g, ''); return `https://wa.me/${n ? (n.length <= 11 ? '55' + n : n) : ''}?text=${encodeURIComponent(texto)}`; };

function pagina({ titulo, f, corpo, resumo, nota }) {
  const st = getSettings();
  const endereco = [st.endereco, [st.cidade, st.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ');
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${h(titulo)} · ${h(f.nome)}</title>
<link rel="icon" href="/assets/m2-favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;750&display=swap">
<link rel="stylesheet" href="/assets/tokens.css">
<style>
*{box-sizing:border-box}
body{margin:0;background:var(--bg,#f5f5f7);color:var(--ink,#111);font:14px/1.5 Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.bar{position:sticky;top:0;z-index:5;background:#111;color:#fff;padding:12px 20px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.bar .sp{flex:1}.bar small{flex-basis:100%;color:#b9b9c0;font-size:12px}
.bar a,.bar button{font:600 14px Inter,sans-serif;border-radius:10px;padding:10px 16px;border:1px solid #3a3a3f;background:transparent;color:#fff;text-decoration:none;cursor:pointer}
.bar .wa{background:#1f8f4e;border-color:#1f8f4e}.bar .pr{background:var(--gold,#d6a63d);border-color:var(--gold,#d6a63d);color:#111}
.folha{max-width:820px;margin:24px auto 48px}
.via{background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 10px 40px #00000014;break-inside:avoid}
.via+.via{margin-top:22px}
.corte{display:none}
header.top{background:#111;color:#fff;padding:18px 28px;display:flex;justify-content:space-between;align-items:center;gap:18px;border-bottom:4px solid var(--gold,#d6a63d)}
header.top img{height:36px;display:block}
.loja{font-size:12px;color:#c9c9cf;margin-top:8px;line-height:1.45}.loja strong{color:#fff;font-size:13px}
.num{text-align:right}.num span{display:block;font-size:10.5px;letter-spacing:.14em;color:var(--gold,#d6a63d);font-weight:700}.num strong{font-size:24px;font-weight:750}
main{padding:22px 28px 26px}
.qual{font-size:10.5px;letter-spacing:.14em;color:var(--muted,#626268);font-weight:700;text-transform:uppercase;margin:0 0 6px}
.txt{font-size:15px;margin:0 0 16px}
.txt strong{font-weight:700}
table{width:100%;border-collapse:collapse;margin:4px 0 6px}
td{padding:8px 4px;border-bottom:1px solid var(--line-card,#e7e7eb)}td.v{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
tr.menos td.v{color:#b42318}tr.mais td.v{color:#1d6b3a}
tr.tot td{border-bottom:0;border-top:2px solid #111;font-weight:750;font-size:16px;padding-top:10px}
tr.sub td{color:var(--muted,#626268);font-size:13px}
h2{font-size:11.5px;letter-spacing:.14em;text-transform:uppercase;margin:18px 0 4px;color:var(--muted,#626268)}
.ass{margin-top:46px;text-align:center}
.ass div{border-top:1px solid #111;padding-top:8px;max-width:360px;margin:0 auto;font-size:13px}.ass span{display:block;font-size:11.5px;color:var(--muted,#626268)}
.local{margin:18px 0 0;text-align:right;color:var(--muted,#626268);font-size:13px}
@media(max-width:700px){.folha{margin:0}.via{border-radius:0}main,header.top{padding:18px}}
@page{size:A4;margin:10mm}
@media print{body{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}.bar{display:none}.folha{margin:0;max-width:none}.via{box-shadow:none;border:1px solid #ddd}
.via+.via{margin-top:0}.corte{display:block;border-top:1px dashed #999;margin:9mm 0;position:relative}.corte span{position:absolute;top:-8px;left:50%;transform:translateX(-50%);background:#fff;padding:0 8px;font-size:10px;color:#999}.ass{margin-top:36px}}
</style></head><body>
<div class="bar">
  <a href="/sistema#/funcionario/${f.id}">Fechar</a>
  <span class="sp"></span>
  ${resumo ? `<a class="wa" href="${h(waLink(f.telefone, resumo))}" target="_blank" rel="noopener">Enviar resumo por WhatsApp</a>` : ''}
  <button class="pr" type="button" onclick="window.print()">Imprimir ou salvar em PDF</button>
  ${nota ? `<small>${h(nota)}</small>` : ''}
</div>
<div class="folha">${corpo(`<header class="top">
  <div><img src="/assets/m2-logo.svg" alt="${h(st.empresa_nome)}">
    <div class="loja"><strong>${h(st.razao_social || st.empresa_nome)}</strong>${st.cnpj ? ` · CNPJ ${h(cnpjFmt(st.cnpj))}` : ''}${endereco ? `<br>${h(endereco)}` : ''}</div></div>
  <div class="num"><span>${h(titulo.toUpperCase())}</span><strong>__VALOR__</strong></div>
</header>`, st)}</div>
</body></html>`;
}
const assinatura = (f) => `<div class="ass"><div>${h(f.nome)}<span>${f.cpf ? 'CPF ' + h(cpfFmt(f.cpf)) : 'Funcionário(a)'}</span></div></div>`;
const local = (st, data) => `<p class="local">${h([st.cidade, st.uf].filter(Boolean).join('/') || '')}${st.cidade ? ', ' : ''}${h(dataExtenso(data))}</p>`;

function reciboVale(f, l, parc) {
  const n = parc.length;
  const empresa = (st) => h(st.razao_social || st.empresa_nome);
  const ref = n > 1
    ? `a título de <strong>empréstimo</strong>, que será descontado do meu salário em <strong>${n} parcelas</strong> mensais${parc.every((p) => Math.abs(p.valor - parc[0].valor) < 0.01) ? ` de ${brl(parc[0].valor)}` : ''}, de ${mesNome(parc[0].competencia)} a ${mesNome(parc[n - 1].competencia)}`
    : `a título de <strong>adiantamento salarial (vale)</strong>, que será descontado do meu salário de <strong>${mesNome(parc[0] ? parc[0].competencia : l.competencia || l.data_pagamento.slice(0, 7))}</strong>`;
  const via = (cab, st, qual) => `<div class="via">${cab.replace('__VALOR__', brl(l.valor))}<main>
    <p class="qual">${qual}</p>
    <p class="txt">Recebi de <strong>${empresa(st)}</strong>${st.cnpj ? `, CNPJ ${h(cnpjFmt(st.cnpj))},` : ''} a importância de <strong>${brl(l.valor)}</strong> (${h(valorExtenso(l.valor))}), ${ref}.</p>
    ${l.observacoes ? `<p class="txt" style="font-size:13px;color:#626268">Obs.: ${h(l.observacoes)}</p>` : ''}
    ${local(st, l.data_pagamento || l.vencimento)}${assinatura(f)}</main></div>`;
  return pagina({
    titulo: n > 1 ? 'Recibo de empréstimo' : 'Recibo de vale', f,
    resumo: `Olá, ${f.nome.split(' ')[0]}! Registramos ${n > 1 ? 'o empréstimo' : 'o vale'} de ${brl(l.valor)} em ${dataBR(l.data_pagamento)}, ${n > 1 ? `com desconto em ${n}x a partir de ${mesNome(parc[0].competencia)}` : `que será descontado do salário de ${mesNome(parc[0] ? parc[0].competencia : l.competencia)}`}.`,
    nota: 'Saem duas vias na mesma folha: uma fica com a loja, assinada, e a outra com o funcionário.',
    corpo: (cab, st) => `${via(cab, st, 'Via da loja')}<div class="corte"><span>✂ corte aqui</span></div>${via(cab, st, 'Via do funcionário')}`,
  });
}

function reciboMes(f, e) {
  const t = e.totais;
  const valor = r2(t.salario_pago + t.salario_pendente) || Math.max(0, t.falta_lancar);
  const linha = (txt, v, cl = '') => `<tr class="${cl}"><td>${txt}</td><td class="v">${cl === 'menos' ? '− ' : cl === 'mais' ? '+ ' : ''}${brl(v)}</td></tr>`;
  const linhas = [
    linha(`Salário de ${h(e.nome_mes)}`, t.salario),
    ...e.acrescimos.map((i) => linha(h(i.descricao), i.valor, 'mais')),
    ...e.descontos.map((i) => linha(h(i.descricao), i.valor, 'menos')),
    ...e.vales.map((v) => linha(`${h(v.avulso ? v.descricao : v.descricao || 'Vale')}${v.data_pagamento && v.avulso ? ` (${dataBR(v.data_pagamento)})` : ''}`, v.valor, 'menos')),
    `<tr class="tot"><td>Líquido do salário</td><td class="v">${brl(t.liquido)}</td></tr>`,
  ];
  const diff = r2(t.liquido - valor);
  const quando = e.salarios.filter((s) => s.data_pagamento).map((s) => s.data_pagamento).sort().pop() || today();
  const comis = e.comissoes.length ? `<h2>Comissões das vendas do mês (pagas à parte)</h2><table>${e.comissoes.map((c) => linha(`${h(c.descricao)} · ${c.status === 'pago' ? 'paga' : 'a pagar'}`, c.valor)).join('')}
    <tr class="sub"><td>Total de comissões</td><td class="v">${brl(t.comissoes)}</td></tr></table>` : '';
  return pagina({
    titulo: 'Recibo de salário', f,
    resumo: `Olá, ${f.nome.split(' ')[0]}! Resumo do salário de ${e.nome_mes}: salário ${brl(t.salario)}${t.acrescimos ? `, acréscimos ${brl(t.acrescimos)}` : ''}${t.descontos ? `, descontos ${brl(t.descontos)}` : ''}${t.vales ? `, vales ${brl(t.vales)}` : ''}. Líquido: ${brl(t.liquido)}.${t.comissoes ? ` Comissões do mês: ${brl(t.comissoes)}.` : ''}`,
    corpo: (cab, st) => `<div class="via">${cab.replace('__VALOR__', brl(valor))}<main>
      <p class="txt">Recebi de <strong>${h(st.razao_social || st.empresa_nome)}</strong>${st.cnpj ? `, CNPJ ${h(cnpjFmt(st.cnpj))},` : ''} a importância de <strong>${brl(valor)}</strong> (${h(valorExtenso(valor))}), referente ao <strong>salário de ${h(e.nome_mes)}</strong>, já descontados os vales e adiantamentos que recebi no mês, conforme o demonstrativo abaixo.</p>
      <h2>Demonstrativo</h2><table>${linhas.join('')}
      ${Math.abs(diff) > 0.009 ? `<tr class="sub"><td>${diff > 0 ? 'Saldo ainda a receber' : 'Recebido além do líquido'}</td><td class="v">${brl(Math.abs(diff))}</td></tr>` : ''}</table>
      ${comis}${local(st, quando)}${assinatura(f)}</main></div>`,
  });
}

module.exports.extrato = extrato;
