// Funcionários: cadastro, vales, extrato do mês (quanto falta pagar), fechamento e recibos
import { get, post, put, del, esc, brl, dt, today, table, bindRows, modal, confirmDlg, toast, fail, field, moneyField, selectField, areaField, icon, ibtn, pill, parseMoney, moneyInput, FORMAS } from '../core.js';
import { setCrumbs } from '../main.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesAtual = () => today().slice(0, 7);
const addMes = (c, n) => { const [y, m] = c.split('-').map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const mesNome = (c) => `${MESES[Number(c.slice(5, 7)) - 1]}/${c.slice(0, 4)}`;
const mesCurto = (c) => `${MESES[Number(c.slice(5, 7)) - 1].slice(0, 3)}/${c.slice(0, 4)}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const STATUS = { aberto: ['Em aberto', 'info'], fechado: ['Fechado · a pagar', 'warn'], quitado: ['Quitado', 'ok'] };

export function funcForm(f, done) {
  get('/usuarios/vendedores').catch(() => []).then((users) => modal({
    title: f ? 'Editar funcionário' : 'Novo funcionário', size: 'wide', submitLabel: f ? 'Salvar' : 'Cadastrar',
    body: `<div class="form-grid">
      ${field('Nome', 'nome', f && f.nome, { cls: 'c6', attrs: 'required maxlength="150"' })}${field('Cargo / função', 'cargo', f && f.cargo, { cls: 'c3', attrs: 'placeholder="Ex.: Vendedor, Limpeza"' })}${field('CPF', 'cpf', f && f.cpf, { cls: 'c3' })}
      ${field('Telefone', 'telefone', f && f.telefone, { cls: 'c4' })}${field('E-mail', 'email', f && f.email, { type: 'email', cls: 'c4' })}${field('Chave PIX', 'pix', f && f.pix, { cls: 'c4' })}
      ${moneyField('Salário', 'salario', f && f.salario, { cls: 'c4', hint: 'Base do extrato do mês.' })}${field('Admissão', 'admissao', f && f.admissao, { type: 'date', cls: 'c4' })}${field('Demissão', 'demissao', f && f.demissao, { type: 'date', cls: 'c4' })}
      ${selectField('Usuário do sistema', 'user_id', users.map((u) => [u.id, u.nome]), f && f.user_id, { cls: 'c12', empty: 'Nenhum (não vende pelo sistema)' }).replace('</select>', '</select><span class="hint">Se ele é vendedor, escolha o usuário dele: as comissões das vendas aparecem no extrato do mês.</span>')}
      ${areaField('Observações', 'observacoes', f && f.observacoes, { rows: 2 })}
      ${f ? `<label class="check c12"><input type="checkbox" name="ativo" ${f.ativo ? 'checked' : ''}> Funcionário ativo (aparece na lista ao lançar salários)</label>` : ''}</div>`,
    onSubmit: async (d) => {
      if (f) await put('/funcionarios/' + f.id, { ...d, ativo: d.ativo ?? 1 }); else await post('/funcionarios', d);
      toast(f ? 'Funcionário salvo.' : 'Funcionário cadastrado.'); done && done();
    },
  }));
}

export async function list(view) {
  setCrumbs('Financeiro', 'Funcionários');
  const rows = await get('/funcionarios');
  const ativos = rows.filter((f) => f.ativo);
  const m = (f, k) => (f.mes ? f.mes[k] : 0);
  view.innerHTML = `<div class="ph"><div><p class="eyebrow">FINANCEIRO</p><h1>Funcionários</h1><p>Salários, vales e quanto falta pagar a cada um em ${esc(mesNome(mesAtual()))}. Clique no funcionário para dar vale ou fechar o mês.</p></div>
    <div class="acts"><button class="btn" id="novo">${icon('plus')}Novo funcionário</button></div></div>
    <div class="grid g3">
      <div class="kpi dark"><div class="k">Folha mensal (salários cadastrados)</div><div class="v">${brl(ativos.reduce((a, f) => a + (f.salario || 0), 0))}</div><div class="s">${ativos.length} funcionário(s) ativo(s)</div></div>
      <div class="kpi"><div class="k">Vales dados em ${esc(mesCurto(mesAtual()))}</div><div class="v">${brl(ativos.reduce((a, f) => a + m(f, 'vales'), 0))}</div><div class="s">já descontados do salário</div></div>
      <div class="kpi"><div class="k">Falta pagar em ${esc(mesCurto(mesAtual()))}</div><div class="v">${brl(ativos.reduce((a, f) => a + m(f, 'falta_pagar'), 0))}</div><div class="s">salários menos vales e descontos</div></div></div>
    <div class="card" style="margin-top:18px">
    ${table([
      { label: 'Funcionário', html: (f) => `<div class="t1">${esc(f.nome)} ${f.ativo ? '' : pill('Inativo')}</div><div class="t2">${esc(f.cargo || '')}${f.telefone ? ' · ' + esc(f.telefone) : ''}</div>` },
      { label: 'Salário', num: true, html: (f) => brl(f.salario) },
      { label: 'Vales no mês', num: true, html: (f) => (m(f, 'vales') > 0.009 ? brl(m(f, 'vales')) : '–') },
      { label: 'Falta pagar no mês', num: true, html: (f) => (!f.ativo ? '–' : m(f, 'falta_pagar') > 0.009 ? `<strong class="gold">${brl(m(f, 'falta_pagar'))}</strong>` : brl(0)) },
      { label: 'Mês', html: (f) => (f.mes ? pill(...STATUS[f.mes.status]) : '–') },
      { label: 'Pago no ano', num: true, html: (f) => brl(f.pago_ano) },
    ], rows, { onRow: true, empty: 'Nenhum funcionário cadastrado.' })}</div>`;
  bindRows(view, rows, (f) => (location.hash = '#/funcionario/' + f.id));
  view.querySelector('#novo').onclick = () => funcForm(null, () => list(view).catch(fail));
}

// ------------------------------------------------------------------ ficha
const compDe = {}; // mês aberto na ficha de cada funcionário (mantém ao recarregar)

export async function detail(view, { id }) {
  const comp = compDe[id] || mesAtual();
  const f = await get(`/funcionarios/${id}?comp=${comp}`);
  setCrumbs('Funcionários', f.nome);
  const e = f.extrato, t = e.totais, aberto = e.status === 'aberto';
  const reload = () => detail(view, { id }).catch(fail);
  const pagos = f.pagamentos.filter((p) => p.status === 'pago');
  const anoPago = pagos.filter((p) => String(p.data_pagamento).slice(0, 4) === today().slice(0, 4)).reduce((a, p) => a + p.valor, 0);
  const recibo = (q) => `/api/funcionarios/${f.id}/recibo?${q}`;
  const linha = (rot, valor, { sinal = '', sub = '', acoes = '', cls = '' } = {}) => `<div class="fol-l ${cls}"><span>${rot}${sub ? `<small>${sub}</small>` : ''}</span>
    <span class="fol-v"><strong class="${sinal === '−' ? 'menos' : sinal === '+' ? 'mais' : ''}">${sinal ? sinal + ' ' : ''}${brl(valor)}</strong>${acoes ? `<span class="ib-row">${acoes}</span>` : ''}</span></div>`;
  const rmVale = (v) => (aberto ? ibtn('trash', 'Excluir vale', `data-rm-vale="${v.lancamento_id}"`, 'danger') : '');
  const lnRecibo = (q, rot) => `<a class="ib" href="${recibo(q)}" target="_blank" rel="noopener" aria-label="${rot}" data-dica="${rot}">${icon('doc')}</a>`;

  const linhas = [
    linha(`Salário de ${esc(e.nome_mes)}`, t.salario, { sub: e.folha && Math.abs(e.folha.salario - f.salario) > 0.009 ? 'valor usado no fechamento' : '' }),
    ...e.acrescimos.map((i) => linha(esc(i.descricao), i.valor, { sinal: '+', acoes: aberto ? ibtn('trash', 'Excluir acréscimo', `data-rm-item="${i.id}"`, 'danger') : '' })),
    ...e.descontos.map((i) => linha(esc(i.descricao), i.valor, { sinal: '−', sub: i.folha_origem_id ? 'veio do fechamento do mês anterior' : '', acoes: aberto && !i.folha_origem_id ? ibtn('trash', 'Excluir desconto', `data-rm-item="${i.id}"`, 'danger') : '' })),
    ...e.vales.map((v) => linha(v.parcelas > 1 ? esc(v.descricao) : `Vale de ${dt(v.data_pagamento)}`, v.valor, {
      sinal: '−', sub: v.avulso ? 'lançado no Contas a pagar' : v.parcelas > 1 ? '' : '',
      acoes: lnRecibo('lanc=' + v.lancamento_id, 'Recibo do vale') + rmVale(v),
    })),
    linha('Líquido do mês', t.liquido, { cls: 'sub' }),
    ...e.salarios.map((s) => linha(esc(s.descricao), s.valor, {
      sinal: '−', sub: s.status === 'pago' ? `pago em ${dt(s.data_pagamento)}` : `a pagar · vence ${dt(s.vencimento)} (no Contas a pagar)`, cls: s.status === 'pago' ? '' : 'pend',
    })),
  ].join('');
  const falta = t.falta_pagar;
  const negativo = t.falta_lancar < -0.009;

  view.innerHTML = `<div class="ph"><div><p class="eyebrow">FUNCIONÁRIO ${f.ativo ? '' : '· INATIVO'}</p><h1>${esc(f.nome)}</h1>
      <p>${[f.cargo, f.cpf && 'CPF ' + f.cpf, f.telefone, f.pix && 'PIX: ' + f.pix, f.admissao && 'desde ' + dt(f.admissao)].filter(Boolean).map(esc).join(' · ')}</p></div>
    <div class="acts"><button class="btn" id="vale">${icon('cash')}Dar vale</button><button class="btn ghost" id="ed">Editar</button><button class="btn danger" id="rm">Excluir</button></div></div>
    ${f.pendencias.length ? `<div class="alert warn" style="margin-bottom:16px">${f.pendencias.map((p) => `Salário de <strong>${esc(p.nome_mes)}</strong> fechado e ainda não pago: <strong>${brl(p.falta)}</strong> (está no Contas a pagar).`).join('<br>')}</div>` : ''}
    <div class="grid g4">
      <div class="kpi dark"><div class="k">Salário</div><div class="v">${brl(f.salario)}</div><div class="s">${esc(f.cargo || '')}</div></div>
      <div class="kpi"><div class="k">Vales em ${esc(mesCurto(comp))}</div><div class="v">${brl(t.vales)}</div><div class="s">${e.vales.length} vale(s)</div></div>
      <div class="kpi"><div class="k">Falta pagar em ${esc(mesCurto(comp))}</div><div class="v ${falta > 0.009 ? 'gold' : ''}">${brl(falta)}</div><div class="s">${t.comissoes_pendentes > 0.009 ? `+ ${brl(t.comissoes_pendentes)} de comissões` : e.status === 'quitado' ? 'mês quitado' : '&nbsp;'}</div></div>
      <div class="kpi"><div class="k">Pago em ${today().slice(0, 4)}</div><div class="v">${brl(anoPago)}</div><div class="s">salários, vales e comissões</div></div></div>
    ${f.observacoes ? `<div class="alert info" style="margin-top:16px;white-space:pre-wrap">${esc(f.observacoes)}</div>` : ''}

    <div class="card fol" style="margin-top:18px">
      <div class="fol-h"><h2>Extrato do mês</h2>
        <div class="fol-nav"><button type="button" class="ib" data-mes="-1" aria-label="Mês anterior" data-dica="Mês anterior">‹</button><strong>${esc(cap(e.nome_mes))}</strong><button type="button" class="ib" data-mes="1" aria-label="Próximo mês" data-dica="Próximo mês">›</button></div>
        ${pill(...STATUS[e.status])}<span class="sp"></span>
        ${comp !== mesAtual() ? `<button type="button" class="btn ghost sm" data-mes="0">Voltar para ${esc(mesCurto(mesAtual()))}</button>` : ''}</div>
      ${linhas}
      <div class="fol-l fim ${falta > 0.009 ? 'warn' : 'ok'}"><span>Falta pagar</span><span class="fol-v"><strong>${brl(falta)}</strong></span></div>
      ${negativo ? `<div class="alert warn" style="margin-top:10px">Os vales passaram o salário em <strong>${brl(-t.falta_lancar)}</strong>. Ao fechar o mês você pode descontar essa diferença em ${esc(mesNome(addMes(comp, 1)))}.</div>` : ''}
      ${e.comissoes.length ? `<div class="fol-com"><h3>Comissões das vendas de ${esc(mesCurto(comp))} <small>pagas à parte, no Contas a pagar</small></h3>
        ${e.comissoes.map((c) => linha(esc(c.descricao), c.valor, { sub: c.status === 'pago' ? `paga em ${dt(c.data_pagamento)}` : 'a pagar' })).join('')}
        ${linha('Total de comissões', t.comissoes, { cls: 'sub' })}</div>`
        : !f.user_id ? `<p class="hint" style="margin:12px 0 0">Se ${esc(f.nome.split(' ')[0])} vende pelo sistema, ligue o usuário dele em <a href="#" data-ed>Editar</a> para as comissões aparecerem aqui.</p>` : ''}
      <div class="fol-acts">
        ${aberto ? `<button type="button" class="btn ghost" id="item">${icon('plus')}Desconto ou acréscimo</button>` : ''}
        <span class="sp"></span>
        ${e.salarios.length || e.folha ? `<a class="btn ghost" href="${recibo('comp=' + comp)}" target="_blank" rel="noopener">${icon('doc')}Recibo do mês</a>` : ''}
        ${aberto ? `<button type="button" class="btn" id="fechar">${icon('check')}Fechar o mês</button>` : `<button type="button" class="btn ghost" id="reabrir">${icon('undo')}Reabrir o mês</button>`}
      </div>
      ${aberto ? '<p class="hint" style="margin:10px 0 0">Fechar o mês lança o saldo (salário menos vales e descontos) no Contas a pagar. Depois de fechado, o mês não aceita novos vales nem descontos.</p>' : ''}
    </div>

    <div class="card" style="margin-top:18px"><h2>Todos os pagamentos</h2>
    ${table([
      { label: 'Data', html: (p) => dt(p.data_pagamento || p.vencimento) },
      { label: 'Descrição', html: (p) => `<div class="t1">${esc(p.descricao)}</div><div class="t2">${esc(p.categoria || '')}${p.competencia ? ' · ref. ' + esc(mesCurto(p.competencia)) : ''}${p.conta_nome ? ' · ' + esc(p.conta_nome) : ''}</div>` },
      { label: 'Situação', html: (p) => (p.status === 'pago' ? pill('Pago', 'ok') : pill('A pagar', 'warn')) },
      { label: 'Valor', num: true, html: (p) => `<strong>${brl(p.valor)}</strong>` },
      { label: '', html: (p) => (/sal[aá]ri/i.test(p.categoria || '') ? lnRecibo('lanc=' + p.id, p.categoria === 'Adiantamento salarial' ? 'Recibo do vale' : 'Recibo do mês') : '') },
    ], f.pagamentos, { empty: 'Nenhum pagamento ainda. Use "Dar vale" ou "Fechar o mês".' })}</div>`;

  view.querySelectorAll('[data-mes]').forEach((b) => (b.onclick = () => { const n = Number(b.dataset.mes); compDe[id] = n ? addMes(comp, n) : mesAtual(); reload(); }));
  view.querySelector('#vale').onclick = () => valeForm(f, comp, aberto, reload).catch(fail);
  view.querySelectorAll('#ed,[data-ed]').forEach((b) => (b.onclick = (ev) => { ev.preventDefault(); funcForm(f, reload); }));
  view.querySelector('#rm').onclick = async () => {
    if (!(await confirmDlg(`Excluir ${f.nome}? Se já tiver pagamentos lançados, o cadastro é apenas desativado e o histórico continua.`, 'Excluir'))) return;
    try { const r = await del('/funcionarios/' + f.id); toast(r.inativado ? 'Funcionário desativado (tem pagamentos).' : 'Funcionário excluído.'); location.hash = '#/funcionarios'; } catch (err) { fail(err); }
  };
  const item = view.querySelector('#item'); if (item) item.onclick = () => itemForm(f, comp, reload);
  const fechar = view.querySelector('#fechar'); if (fechar) fechar.onclick = () => fecharForm(f, e, reload);
  const reabrir = view.querySelector('#reabrir');
  if (reabrir) reabrir.onclick = async () => {
    if (!(await confirmDlg(`Reabrir ${e.nome_mes}? O saldo lançado no Contas a pagar (se ainda não foi pago) é excluído, e o mês volta a aceitar vales e descontos.`, 'Reabrir'))) return;
    try { await del(`/funcionarios/${f.id}/folhas/${comp}`); toast('Mês reaberto.'); reload(); } catch (err) { fail(err); }
  };
  view.querySelectorAll('[data-rm-vale]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmDlg('Excluir este vale? A saída também é apagada do Contas a pagar.', 'Excluir'))) return;
    try { await del(`/funcionarios/${f.id}/vales/${b.dataset.rmVale}`); toast('Vale excluído.'); reload(); } catch (err) { fail(err); }
  }));
  view.querySelectorAll('[data-rm-item]').forEach((b) => (b.onclick = async () => {
    try { await del(`/funcionarios/${f.id}/itens/${b.dataset.rmItem}`); toast('Removido.'); reload(); } catch (err) { fail(err); }
  }));
}

// conta padrão: o primeiro banco
const contaOpts = (contas) => contas.map((c) => [c.id, c.nome]);
const contaPadrao = (contas) => (contas.find((c) => c.tipo === 'banco') || contas[0] || {}).id;

async function valeForm(f, comp, aberto, done) {
  const contas = await get('/contas');
  // sugere o mês que está na tela (ou o atual) se estiver aberto; senão, o próximo em aberto
  const fechados = new Set(f.fechados || []);
  let base = aberto ? comp : mesAtual();
  while (fechados.has(base)) base = addMes(base, 1);
  const meses = [-1, 0, 1, 2, 3, 4, 5].map((n) => addMes(base, n)).filter((c) => !fechados.has(c)).slice(0, 4);
  modal({
    title: `Dar vale para ${f.nome.split(' ')[0]}`, submitLabel: 'Lançar vale',
    body: `<div class="form-grid">
      ${moneyField('Valor', 'valor', '', { cls: 'c6', attrs: 'required autofocus' })}
      ${field('Data', 'data', today(), { type: 'date', cls: 'c6' })}
      ${selectField('Sai da conta', 'conta_id', contaOpts(contas), contaPadrao(contas), { cls: 'c6' })}
      ${selectField('Forma', 'forma', { '': '—', ...FORMAS }, 'pix', { cls: 'c6' })}
      ${selectField('Descontar do salário de', 'competencia', meses.map((c) => [c, cap(mesNome(c))]), base, { cls: 'c6' })}
      ${selectField('Descontar em', 'parcelas', [[1, '1 vez (vale)'], ...[2, 3, 4, 5, 6, 8, 10, 12].map((n) => [n, `${n} vezes (empréstimo)`])], 1, { cls: 'c6' })}
      ${field('Observação', 'observacoes', '', { cls: 'c12', attrs: 'placeholder="Opcional"' })}
      <p class="c12 hint" data-prev style="margin:0"></p></div>`,
    onOpen: (el) => {
      const prev = el.querySelector('[data-prev]');
      const upd = () => {
        const v = parseMoney(el.querySelector('[name=valor]').value) || 0, n = Number(el.querySelector('[name=parcelas]').value), c = el.querySelector('[name=competencia]').value;
        if (!v) { prev.textContent = `Sai do caixa como pago e é descontado do salário (${brl(f.salario)}).`; return; }
        prev.innerHTML = n > 1 ? `Desconto de <strong>${brl(Math.floor((v / n) * 100) / 100)}</strong> por mês, de ${esc(mesCurto(c))} a ${esc(mesCurto(addMes(c, n - 1)))}.`
          : `Do salário de ${esc(mesNome(c))} ficam <strong>${brl(Math.max(0, f.salario - v))}</strong> (antes de outros vales e descontos).`;
      };
      el.querySelectorAll('input,select').forEach((i) => i.addEventListener('input', upd)); upd();
    },
    onSubmit: async (d) => {
      let r;
      try { r = await post(`/funcionarios/${f.id}/vales`, d); } catch (err) {
        if (!/maior que o salário/.test(err.message)) throw err;
        if (!(await confirmDlg(err.message + ' Lançar mesmo assim como vale único?', 'Lançar mesmo assim'))) return false;
        r = await post(`/funcionarios/${f.id}/vales`, { ...d, confirmado: 1 });
      }
      done();
      modal({
        title: 'Vale lançado', body: `<p>${brl(d.valor)} saiu do caixa e ${Number(d.parcelas) > 1 ? `será descontado em ${d.parcelas} vezes, de ${esc(mesNome(d.competencia))} a ${esc(mesNome(addMes(d.competencia, Number(d.parcelas) - 1)))}` : `já está descontado do salário de ${esc(mesNome(d.competencia))}`}.</p>
          <p class="hint">Imprima o recibo para ${esc(f.nome.split(' ')[0])} assinar: saem duas vias, uma para a loja e outra para o funcionário.</p>
          <div class="form-actions"><button type="button" class="btn ghost" data-cancel>Agora não</button><a class="btn" href="/api/funcionarios/${f.id}/recibo?lanc=${r.id}" target="_blank" rel="noopener" data-imprimir>${icon('doc')}Imprimir recibo</a></div>`,
        onOpen: (dlg, close) => { dlg.querySelector('[data-imprimir]').addEventListener('click', () => setTimeout(close, 0)); },
      });
    },
  });
}

function itemForm(f, comp, done) {
  modal({
    title: `Desconto ou acréscimo · ${mesNome(comp)}`, submitLabel: 'Adicionar',
    body: `<div class="form-grid">
      <div class="c12 chips"><label class="chip"><input type="radio" name="tipo" value="desconto" checked>− Desconto</label><label class="chip"><input type="radio" name="tipo" value="acrescimo">+ Acréscimo</label></div>
      ${field('Do que se trata', 'descricao', '', { cls: 'c8', attrs: 'required placeholder="Ex.: falta do dia 12, hora extra, bônus"' })}
      ${moneyField('Valor', 'valor', '', { cls: 'c4', attrs: 'required' })}</div>`,
    onSubmit: async (d) => { await post(`/funcionarios/${f.id}/itens`, { ...d, competencia: comp }); toast(d.tipo === 'desconto' ? 'Desconto adicionado.' : 'Acréscimo adicionado.'); done(); },
  });
}

async function fecharForm(f, e, done) {
  const contas = await get('/contas');
  const t = e.totais, comp = e.competencia;
  const jaLancado = t.salario_pago + t.salario_pendente;
  const venc = `${addMes(comp, 1)}-05`;
  modal({
    title: `Fechar ${mesNome(comp)} · ${f.nome.split(' ')[0]}`, size: 'wide', submitLabel: 'Fechar o mês',
    body: `<div class="form-grid">
      ${moneyField('Salário do mês', 'salario', t.salario, { cls: 'c4', hint: 'Mude se for proporcional (admissão, faltas).' })}
      <div class="c8 fol-calc" data-calc></div>
      <div class="c12" data-lanc>
        <div class="form-grid">
        ${field('Vencimento', 'vencimento', venc < today() ? today() : venc, { type: 'date', cls: 'c3' })}
        ${selectField('Conta', 'conta_id', contaOpts(contas), contaPadrao(contas), { cls: 'c3' })}
        ${selectField('Forma', 'forma', { '': '—', ...FORMAS }, 'pix', { cls: 'c3' })}
        ${selectField('Situação', 'status', { pendente: 'A pagar', pago: 'Já paguei' }, 'pendente', { cls: 'c3' })}</div></div>
      <label class="check c12" data-transp hidden><input type="checkbox" name="transportar" checked> <span></span></label>
      <p class="c12 hint" data-zero hidden style="margin:0">Nada a lançar: o salário deste mês já está pago. O mês fica quitado.</p></div>`,
    onOpen: (el) => {
      const calc = el.querySelector('[data-calc]');
      const upd = () => {
        const sal = parseMoney(el.querySelector('[name=salario]').value) || 0;
        const liq = sal + t.acrescimos - t.descontos - t.vales;
        const saldo = Math.round((liq - jaLancado) * 100) / 100;
        const l = (rot, v, s = '') => `<div><span>${rot}</span><strong>${s}${brl(v)}</strong></div>`;
        calc.innerHTML = `${l('Salário', sal)}${t.acrescimos ? l('Acréscimos', t.acrescimos, '+ ') : ''}${t.descontos ? l('Descontos', t.descontos, '− ') : ''}${t.vales ? l(`Vales (${e.vales.length})`, t.vales, '− ') : ''}${jaLancado ? l('Já lançado de salário', jaLancado, '− ') : ''}
          <div class="tot"><span>${saldo >= 0 ? 'Saldo a lançar no Contas a pagar' : 'Vales acima do salário'}</span><strong>${brl(Math.abs(saldo))}</strong></div>`;
        el.querySelector('[data-lanc]').hidden = saldo <= 0.009;
        el.querySelector('[data-zero]').hidden = Math.abs(saldo) > 0.009;
        const tr = el.querySelector('[data-transp]'); tr.hidden = saldo >= -0.009;
        tr.querySelector('span').textContent = `Descontar ${brl(-saldo)} do salário de ${mesNome(addMes(comp, 1))}`;
      };
      el.querySelector('[name=salario]').addEventListener('input', upd); upd();
    },
    onSubmit: async (d) => {
      const r = await post(`/funcionarios/${f.id}/folhas`, { ...d, competencia: comp });
      toast(r.valor > 0 ? `Mês fechado. ${brl(r.valor)} ${d.status === 'pago' ? 'pago' : 'lançado no Contas a pagar'}.` : 'Mês fechado.');
      done();
    },
  });
}
