import { get, post, put, del, esc, dt, today, can, modal, confirmDlg, toast, fail, icon, field, selectField } from '../core.js';
import { setCrumbs } from '../main.js';

export const SITUACAO = { pendente: 'Pendente', andamento: 'Em andamento', feito: 'Feito', na: 'Não se aplica' };
const aberta = (i) => i.situacao === 'pendente' || i.situacao === 'andamento';
const vencida = (i, hoje) => aberta(i) && i.prazo && i.prazo < hoje;

let responsaveis = null;
async function carregarResponsaveis() {
  if (!responsaveis) responsaveis = await get('/preparacao/responsaveis');
  return responsaveis;
}

function barra(r) {
  return `<div class="prep-bar"><div class="meter"><i style="width:${r.pct}%"></i></div><span><strong>${r.feitos}/${r.total}</strong> concluída(s)${r.vencidos ? ` · <span class="neg">${r.vencidos} atrasada(s)</span>` : ''}</span></div>`;
}

// linha editável de uma etapa; cada mudança salva na hora
function linha(i, hoje, { comVeiculo = false } = {}) {
  const opts = (responsaveis || []).map((u) => `<option value="${u.id}" ${u.id === i.responsavel_id ? 'selected' : ''}>${esc(u.nome)}</option>`).join('');
  return `<tr data-id="${i.id}" class="${vencida(i, hoje) ? 'vencida' : ''} ${i.situacao === 'feito' ? 'feito' : ''}">
    <td><div class="t1">${esc(i.nome)}</div>${i.concluido_em ? `<div class="t2">concluída em ${dt(i.concluido_em)}</div>` : vencida(i, hoje) ? '<div class="t2 neg">prazo vencido</div>' : ''}</td>
    <td><select data-f="responsavel_id" aria-label="Responsável por ${esc(i.nome)}"><option value="">Sem responsável</option>${opts}</select></td>
    <td><input type="date" data-f="prazo" value="${esc(i.prazo || '')}" aria-label="Prazo de ${esc(i.nome)}"></td>
    <td><select data-f="situacao" class="sit-${i.situacao}" aria-label="Situação de ${esc(i.nome)}">${Object.entries(SITUACAO).map(([k, l]) => `<option value="${k}" ${k === i.situacao ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
    <td><input type="text" data-f="observacao" value="${esc(i.observacao || '')}" maxlength="500" placeholder="Observação" aria-label="Observação de ${esc(i.nome)}"></td>
    ${comVeiculo ? '' : `<td class="right"><button class="btn sm ghost" data-rm title="Remover esta etapa do carro" aria-label="Remover ${esc(i.nome)}">×</button></td>`}
  </tr>`;
}

const cabecalho = (comAcao) => `<thead><tr><th>Etapa</th><th style="width:19%">Responsável</th><th style="width:15%">Prazo</th><th style="width:16%">Situação</th><th>Observação</th>${comAcao ? '<th></th>' : ''}</tr></thead>`;

// liga os campos da tabela: salva cada alteração e avisa quando o carro ficou pronto
function ligar(root, aoSalvar) {
  root.querySelectorAll('tr[data-id] [data-f]').forEach((inp) => {
    inp.onchange = async () => {
      const tr = inp.closest('tr');
      try {
        const r = await put(`/preparacao/itens/${tr.dataset.id}`, { [inp.dataset.f]: inp.value });
        if (inp.dataset.f === 'situacao') inp.className = 'sit-' + inp.value;
        toast('Salvo.');
        aoSalvar && aoSalvar(r, inp.dataset.f, tr);
      } catch (e) { fail(e); }
    };
  });
}

async function talvezLiberar(veiculo, r) {
  if (!r || !r.resumo || !r.resumo.pronto || veiculo.status !== 'preparacao') return false;
  const ok = await confirmDlg('Todas as etapas de preparação deste carro foram concluídas. Marcar o veículo como "Disponível" para venda?', 'Marcar como disponível');
  if (!ok) return false;
  await put('/veiculos/' + veiculo.id, { status: 'disponivel' });
  toast('Veículo marcado como disponível.');
  return true;
}

// ------------------------------------------------------------------ aba "Preparação" na ficha do veículo
export async function checklist(el, v, reload) {
  const [r] = await Promise.all([get(`/veiculos/${v.id}/preparacao`), carregarResponsaveis()]);
  const hoje = today();
  if (!r.itens.length) {
    el.innerHTML = `<section class="card"><div class="empty">Este veículo ainda não tem checklist de preparação.<br><br>
      <button class="btn" id="pp-padrao">${icon('plus')}Usar as etapas padrão da loja</button> <button class="btn ghost" id="pp-add">Adicionar etapa avulsa</button></div></section>`;
    el.querySelector('#pp-padrao').onclick = async () => { try { await post(`/veiculos/${v.id}/preparacao`, { padrao: true }); toast('Checklist criado.'); reload(); } catch (e) { fail(e); } };
    el.querySelector('#pp-add').onclick = () => novaEtapa(v, reload);
    return;
  }
  el.innerHTML = `<section class="card"><div class="card-h" style="flex-wrap:wrap;gap:10px"><div style="flex:1;min-width:240px"><h2 style="margin:0 0 8px">Preparação do veículo</h2>${barra(r.resumo)}</div>
      <div class="acts"><button class="btn ghost sm" id="pp-add">${icon('plus')}Adicionar etapa</button><a class="btn ghost sm" href="#/preparacao">Ver todos os carros</a></div></div>
    <div class="tbl-wrap"><table class="tbl prep-tbl">${cabecalho(true)}<tbody>${r.itens.map((i) => linha(i, hoje)).join('')}</tbody></table></div>
    <p class="small" style="margin:10px 0 0">As alterações são salvas na hora. "Não se aplica" não conta no progresso.${v.status === 'preparacao' ? ' Quando tudo estiver feito, o sistema oferece marcar o carro como disponível.' : ''}</p></section>`;
  el.querySelector('#pp-add').onclick = () => novaEtapa(v, reload);
  el.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmDlg('Remover esta etapa do checklist deste carro?', 'Remover'))) return;
    try { await del(`/preparacao/itens/${b.closest('tr').dataset.id}`); toast('Etapa removida.'); reload(); } catch (e) { fail(e); }
  }));
  ligar(el, async (res, campo) => {
    if (campo !== 'situacao' && campo !== 'prazo') return;
    if (await talvezLiberar(v, res)) return reload();
    reload();
  });
}

function novaEtapa(v, reload) {
  modal({
    title: 'Adicionar etapa',
    body: `<div class="form-grid">${field('Etapa', 'nome', '', { cls: 'c12', attrs: 'required maxlength="120" placeholder="Ex.: Trocar para-brisa"' })}
      ${field('Prazo', 'prazo', '', { type: 'date', cls: 'c6' })}
      ${selectField('Responsável', 'responsavel_id', (responsaveis || []).map((u) => [u.id, u.nome]), '', { cls: 'c6', empty: 'Sem responsável' })}</div>`,
    onSubmit: async (d) => { await post(`/veiculos/${v.id}/preparacao`, d); toast('Etapa adicionada.'); reload(); },
  });
}

// ------------------------------------------------------------------ tela geral: todas as etapas dos carros no estoque
const st = { situacao: 'abertas', responsavel: '' };
export async function render(view) {
  setCrumbs('Estoque', 'Preparação');
  await carregarResponsaveis();
  const q = new URLSearchParams({ situacao: st.situacao, responsavel: st.responsavel });
  const r = await get('/preparacao?' + q);
  const k = r.indicadores;
  const seg = (nome, val, lista) => `<div class="seg" role="group" aria-label="${nome}">${lista.map(([v, l]) => `<button type="button" data-${nome}="${v}" aria-pressed="${st[nome] === v}">${l}</button>`).join('')}</div>`;
  view.innerHTML = `<div class="ph"><div><p class="eyebrow">ESTOQUE</p><h1>Preparação dos veículos</h1><p>O que falta para cada carro ficar pronto para vender: quem faz, até quando e em que pé está.</p></div>
    <div class="acts">${can('config') ? `<button class="btn ghost" id="pp-etapas">${icon('cog')}Etapas padrão</button>` : ''}<a class="btn ghost" href="#/estoque?status=preparacao">Ver no estoque</a></div></div>
  <div class="grid g4">
    <div class="kpi"><div class="k">Etapas em aberto</div><div class="v">${k.abertas}</div><div class="s">em ${k.veiculos} veículo(s)</div></div>
    <div class="kpi"><div class="k">Com prazo vencido</div><div class="v ${k.vencidas ? 'neg' : ''}">${k.vencidas}</div><div class="s">${k.vencidas ? 'Cobre os responsáveis' : 'Nada atrasado'}</div></div>
    <div class="kpi"><div class="k">Minhas etapas em aberto</div><div class="v">${k.minhas}</div><div class="s">Atribuídas a você</div></div>
    <div class="kpi"><div class="k">Em preparação sem checklist</div><div class="v">${r.sem_checklist.length}</div><div class="s">${r.sem_checklist.length ? 'Abra a ficha e crie o checklist' : 'Todos com checklist'}</div></div>
  </div>
  <section class="card" style="margin-top:18px">
    <div class="filters" style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
      ${seg('situacao', st.situacao, [['abertas', 'Em aberto'], ['vencidas', 'Atrasadas'], ['concluidas', 'Concluídas'], ['todas', 'Todas']])}
      <label style="margin:0;min-width:220px"><select id="pp-resp" aria-label="Responsável"><option value="">Todos os responsáveis</option><option value="eu" ${st.responsavel === 'eu' ? 'selected' : ''}>Minhas etapas</option><option value="sem" ${st.responsavel === 'sem' ? 'selected' : ''}>Sem responsável</option>${responsaveis.map((u) => `<option value="${u.id}" ${String(u.id) === st.responsavel ? 'selected' : ''}>${esc(u.nome)}</option>`).join('')}</select></label>
    </div>
    ${r.grupos.length ? `<div class="tbl-wrap"><table class="tbl prep-tbl">${cabecalho(false)}<tbody>
      ${r.grupos.map((g) => `<tr class="prep-veic"><td colspan="5"><div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><a class="linkbtn" href="#/veiculo/${g.veiculo_id}?tab=preparacao">${esc(g.veiculo)}</a><span class="t2">${esc(g.placa || 'sem placa')} · entrada ${dt(g.data_entrada)}</span><div style="flex:1;min-width:200px;max-width:360px;font-weight:400">${barra(g.resumo)}</div></div></td></tr>
        ${g.itens.map((i) => linha(i, r.hoje, { comVeiculo: true })).join('')}`).join('')}
    </tbody></table></div>` : `<div class="empty">${st.situacao === 'abertas' ? 'Nenhuma etapa em aberto. Estoque pronto para vender!' : 'Nenhuma etapa encontrada com esses filtros.'}</div>`}
    ${r.sem_checklist.length ? `<p class="small" style="margin:14px 0 0">Em preparação sem checklist: ${r.sem_checklist.map((v) => `<a class="linkbtn" href="#/veiculo/${v.id}?tab=preparacao">${esc(v.veiculo)}${v.placa ? ' · ' + esc(v.placa) : ''}</a>`).join(', ')}</p>` : ''}
  </section>`;
  view.querySelectorAll('[data-situacao]').forEach((b) => (b.onclick = () => { st.situacao = b.dataset.situacao; render(view).catch(fail); }));
  view.querySelector('#pp-resp').onchange = (e) => { st.responsavel = e.target.value; render(view).catch(fail); };
  const be = view.querySelector('#pp-etapas');
  if (be) be.onclick = () => etapasPadrao(() => render(view).catch(fail));
  ligar(view, async (res, campo, tr) => {
    if (campo === 'observacao') return;
    if (campo !== 'situacao') return render(view).catch(fail);
    const id = tr.dataset.id;
    const g = r.grupos.find((x) => x.itens.some((i) => String(i.id) === id));
    if (g && res.resumo.pronto && g.status === 'preparacao') await talvezLiberar({ id: g.veiculo_id, status: g.status }, res);
    render(view).catch(fail);
  });
}

// ------------------------------------------------------------------ etapas padrão da loja (usadas em cada carro novo)
async function etapasPadrao(onClose) {
  const etapas = await get('/preparacao/etapas');
  const lin = (e) => `<tr data-id="${e.id}"><td style="width:60px"><button type="button" class="btn sm ghost" data-up aria-label="Subir ${esc(e.nome)}">↑</button></td>
    <td><input data-nome value="${esc(e.nome)}" maxlength="120" aria-label="Nome da etapa"></td>
    <td style="width:130px"><input data-prazo type="number" min="0" step="1" value="${e.prazo_dias ?? ''}" placeholder="–" aria-label="Prazo em dias de ${esc(e.nome)}"></td>
    <td class="right"><button type="button" class="btn sm danger" data-rm aria-label="Remover ${esc(e.nome)}">Remover</button></td></tr>`;
  const m = modal({
    title: 'Etapas padrão da preparação', size: 'wide', submitLabel: 'Fechar',
    body: `<p class="muted" style="margin-top:0">Todo carro cadastrado como "Em preparação" ganha estas etapas. O prazo é contado a partir do cadastro do carro (deixe vazio para sem prazo). Mudanças aqui não alteram checklists já criados.</p>
      <div class="tbl-wrap"><table class="tbl prep-tbl"><thead><tr><th></th><th>Etapa</th><th>Prazo (dias)</th><th></th></tr></thead><tbody id="et-l">${etapas.map(lin).join('')}</tbody></table></div>
      <div style="display:flex;gap:8px;margin-top:12px"><input id="et-novo" maxlength="120" placeholder="Nova etapa (ex.: Martelinho de ouro)" style="flex:1"><button type="button" class="btn" id="et-add">${icon('plus')}Adicionar</button></div>`,
    onOpen: (d) => {
      const tb = d.querySelector('#et-l');
      const ordem = () => put('/preparacao/etapas-ordem', { ids: [...tb.querySelectorAll('tr')].map((t) => Number(t.dataset.id)) });
      const wire = (tr) => {
        const id = tr.dataset.id;
        tr.querySelector('[data-nome]').onchange = (e) => put(`/preparacao/etapas/${id}`, { nome: e.target.value }).then(() => toast('Salvo.')).catch(fail);
        tr.querySelector('[data-prazo]').onchange = (e) => put(`/preparacao/etapas/${id}`, { prazo_dias: e.target.value }).then(() => toast('Salvo.')).catch(fail);
        tr.querySelector('[data-rm]').onclick = async () => { try { await del(`/preparacao/etapas/${id}`); tr.remove(); toast('Etapa removida da lista padrão.'); } catch (e) { fail(e); } };
        tr.querySelector('[data-up]').onclick = () => { const p = tr.previousElementSibling; if (p) { tb.insertBefore(tr, p); ordem().catch(fail); } };
      };
      tb.querySelectorAll('tr').forEach(wire);
      const add = async () => {
        const inp = d.querySelector('#et-novo'); const nome = inp.value.trim(); if (!nome) return inp.focus();
        try {
          const r = await post('/preparacao/etapas', { nome });
          tb.insertAdjacentHTML('beforeend', lin({ id: r.id, nome, prazo_dias: null })); wire(tb.lastElementChild); inp.value = ''; inp.focus();
        } catch (e) { fail(e); }
      };
      d.querySelector('#et-add').onclick = add;
      d.querySelector('#et-novo').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    },
    onSubmit: () => { onClose && onClose(); },
  });
  return m;
}
