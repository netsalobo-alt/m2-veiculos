// De onde vem o lucro bruto do painel: a conta aberta venda por venda, com atalho para corrigir cada parte
import { get, esc, brl, pct, dt, today, can, state, icon } from '../core.js';
import { setCrumbs } from '../main.js';

const MES_LONGO = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const COMPRA_ROT = { compra: 'Compra', troca: 'Recebido na troca por', consignado: 'Valor do dono (consignado)', intermediacao: 'Valor do dono (intermediação)' };
const MARGEM_ALTA = 40; // % da venda; acima disso costuma faltar compra ou custo
const mesFim = (m) => { const [a, n] = m.split('-').map(Number); return `${m}-${String(new Date(a, n, 0).getDate()).padStart(2, '0')}`; };
const mesMais = (m, x) => { const [a, n] = m.split('-').map(Number); const d = new Date(a, n - 1 + x, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const margem = (l) => (l.valor ? (l.lucro / l.valor) * 100 : null);

// o que merece conferência em cada venda
function avisos(l) {
  const a = [];
  if (!(l.compra > 0)) a.push(['bad', 'sem valor de compra: o lucro aparece maior do que é']);
  if (l.lucro < 0) a.push(['bad', 'vendido com prejuízo']);
  if (l.compra > 0 && margem(l) > MARGEM_ALTA) a.push(['warn', `margem de ${pct(margem(l))}, bem acima do comum: confira a compra e os custos`]);
  if (!l.custos_itens.length) a.push(['warn', 'nenhum custo lançado (revisão, documentação, estética…)']);
  return a;
}

export async function render(view, { params = {} } = {}) {
  setCrumbs('Painel', 'Lucro bruto');
  const hoje = today(), mesAtual = hoje.slice(0, 7);
  const ehData = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  const livre = ehData(params.de) && ehData(params.ate);
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.mes || '') ? params.mes : mesAtual;
  const de = livre ? params.de : `${mes}-01`;
  const ate = livre ? params.ate : mes === mesAtual ? hoje : mesFim(mes);
  const r = await get(`/relatorios/lucro?de=${de}&ate=${ate}`);
  const filtro = params.vendedor ? ['vendedor', params.vendedor] : params.modelo ? ['modelo', params.modelo] : null;
  const linhas = r.linhas.filter((l) => !filtro || (l[filtro[0]] || l.veiculo) === filtro[1]).reverse();
  const t = linhas.reduce((a, l) => { ['valor', 'compra', 'custos', 'comissao', 'lucro'].forEach((k) => { a[k] += l[k] || 0; }); return a; }, { valor: 0, compra: 0, custos: 0, comissao: 0, lucro: 0 });
  const perTxt = livre ? `${dt(de)} a ${dt(ate)}` : `${MES_LONGO[Number(mes.slice(5)) - 1]} de ${mes.slice(0, 4)}`;
  const semFiltro = `#/lucro?${livre ? `de=${de}&ate=${ate}` : `mes=${mes}`}`;
  const editaVenda = ['admin', 'gerente'].includes(state.user.perfil);
  const conferir = linhas.map((l) => [l, avisos(l)]).filter(([, a]) => a.length);
  const bloco = (k, v, s, cls = '') => `<div class="cg-box ${cls}"><span class="k">${k}</span><strong class="${v < 0 ? 'neg' : ''}">${brl(v)}</strong><span class="s">${s}</span></div>`;
  const op = (x) => `<span class="cg-op" aria-hidden="true">${x}</span>`;
  const kv = (l, v, cls = '') => `<div class="kv ${cls}"><span>${l}</span><strong>${v}</strong></div>`;

  const abertura = (l) => `<div class="luc-det">
      <section><h3>Venda</h3>${kv('Valor da venda', brl(l.valor))}${kv('Cliente', esc(l.cliente))}${kv('Vendedor', esc(l.vendedor || '–'))}${kv('Comissão', brl(l.comissao))}
        <a class="btn sm ghost" href="#/venda/${l.id}${editaVenda ? '/editar' : ''}">${icon(editaVenda ? 'edit' : 'sale')}${editaVenda ? 'Corrigir venda ou comissão' : 'Abrir venda'}</a></section>
      <section><h3>Compra</h3>${kv(COMPRA_ROT[l.origem] || 'Compra', brl(l.compra || 0))}${kv('Entrada no pátio', dt(l.data_entrada))}${kv('Dias até vender', l.dias)}
        <a class="btn sm ghost" href="#/veiculo/${l.veiculo_id}?tab=resumo&editar=1">${icon('edit')}Corrigir valor de compra</a></section>
      <section><h3>Custos do veículo</h3>${l.custos_itens.length ? l.custos_itens.map((c) => kv(`${esc(c.descricao || c.categoria || 'Custo')}<small>${dt(c.data)}${c.descricao && c.categoria ? ' · ' + esc(c.categoria) : ''}${c.fornecedor ? ' · ' + esc(c.fornecedor) : ''}</small>`, brl(c.valor))).join('') + kv('Total de custos', brl(l.custos), 'total') : '<p class="muted small">Nenhum custo lançado.</p>'}
        <a class="btn sm ghost" href="#/veiculo/${l.veiculo_id}?tab=custos">${icon('edit')}Lançar ou corrigir custos</a></section></div>`;

  view.innerHTML = `<div class="ph"><div><p class="eyebrow">PAINEL</p><h1>De onde vem o lucro bruto</h1><p>${esc(perTxt)} · ${linhas.length} venda(s). Clique em uma venda para abrir a conta e corrigir o que estiver errado.</p></div>
      <div class="acts"><a class="btn ghost" href="#/">Voltar ao painel</a><a class="btn black" href="/api/relatorios/vendas?de=${de}&ate=${ate}&formato=pdf" target="_blank" rel="noopener">${icon('pdf')}Gerar PDF${filtro ? ' (todas as vendas)' : ''}</a></div></div>
    <div class="filters" style="align-items:center">
      ${livre ? `<span class="pill">${esc(perTxt)}</span><a class="btn sm ghost" href="#/lucro">Ver mês atual</a>` : `<div class="seg" role="group" aria-label="Mês"><button type="button" data-mes="${mesMais(mes, -1)}" aria-label="Mês anterior">←</button><button type="button" aria-pressed="true" style="min-width:150px">${esc(perTxt)}</button><button type="button" data-mes="${mesMais(mes, 1)}" aria-label="Próximo mês" ${mes >= mesAtual ? 'disabled' : ''}>→</button></div>`}
      ${filtro ? `<span class="pill info">${filtro[0] === 'vendedor' ? 'Vendedor' : 'Modelo'}: ${esc(filtro[1])}</span><a class="btn sm ghost" href="${semFiltro}">Ver todas as vendas</a>` : ''}</div>
    <section class="card"><h2>A conta</h2><div class="cg-eq luc-eq">
      ${bloco('Faturamento', t.valor, `${linhas.length} venda(s)`)}${op('−')}
      ${bloco('Compra dos veículos', t.compra, 'quanto custaram os vendidos', 'negbox')}${op('−')}
      ${bloco('Custos dos veículos', t.custos, 'preparação, documentação, oficina…', 'negbox')}${op('−')}
      ${bloco('Comissões', t.comissao, 'dos vendedores', 'negbox')}${op('=')}
      ${bloco('Lucro bruto', t.lucro, `margem ${pct(t.valor ? (t.lucro / t.valor) * 100 : null)}`, 'dark')}</div>
      <p class="small" style="margin:12px 0 0">Despesas da loja (aluguel, salários, anúncios) não entram nesta conta.${can('financeiro') ? ' Para ver o resultado final, abra a <a class="linkbtn" href="#/dre">DRE gerencial</a>; lá a comissão aparece em linha separada, depois do lucro bruto.' : ''}</p></section>
    ${conferir.length ? `<section class="card" style="margin-top:18px"><div class="card-h"><h2>Vale conferir</h2><span class="muted">${conferir.length} venda(s) com algo fora do comum</span></div>
      <ul class="luc-conf">${conferir.map(([l, a]) => `<li><button type="button" class="linkbtn" data-ver="${l.id}">${esc(l.veiculo)}</button>${l.placa ? ` <span class="muted">${esc(l.placa)}</span>` : ''}${a.map(([c, x]) => `<span class="pill ${c}">${esc(x)}</span>`).join('')}</li>`).join('')}</ul></section>` : ''}
    <section class="card" style="margin-top:18px"><h2>Venda por venda</h2>
      ${linhas.length ? `<div class="tbl-wrap"><table class="tbl luc"><thead><tr><th>Veículo</th><th>Data</th><th class="num">Venda</th><th class="num">Compra</th><th class="num">Custos</th><th class="num">Comissão</th><th class="num">Lucro bruto</th></tr></thead><tbody>
      ${linhas.map((l) => `<tr class="click" data-lin="${l.id}"><td><button type="button" class="luc-abre" aria-expanded="false" aria-controls="det-${l.id}"><i aria-hidden="true">›</i><span><span class="t1">${esc(l.veiculo)}</span><span class="t2">${esc([l.placa, l.cliente].filter(Boolean).join(' · '))}</span></span></button></td>
        <td>${dt(l.data)}</td><td class="num">${brl(l.valor)}</td><td class="num">${l.compra > 0 ? brl(l.compra) : '<span class="pill bad">não informada</span>'}</td><td class="num">${brl(l.custos)}</td><td class="num">${brl(l.comissao)}</td>
        <td class="num"><strong class="${l.lucro < 0 ? 'neg' : 'pos'}">${brl(l.lucro)}</strong><div class="t2">${pct(margem(l))}</div></td></tr>
        <tr id="det-${l.id}" class="luc-lin" hidden><td colspan="7">${abertura(l)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td></td><td class="num">${brl(t.valor)}</td><td class="num">${brl(t.compra)}</td><td class="num">${brl(t.custos)}</td><td class="num">${brl(t.comissao)}</td><td class="num">${brl(t.lucro)}</td></tr></tfoot></table></div>`
    : '<div class="empty">Nenhuma venda concluída neste período.</div>'}</section>`;

  const abrir = (id, on) => {
    const det = view.querySelector(`#det-${id}`), b = view.querySelector(`[data-lin="${id}"] .luc-abre`);
    det.hidden = on === undefined ? !det.hidden : !on;
    b.setAttribute('aria-expanded', String(!det.hidden));
  };
  view.querySelectorAll('[data-lin]').forEach((tr) => (tr.onclick = () => abrir(tr.dataset.lin)));
  view.querySelectorAll('[data-ver]').forEach((b) => (b.onclick = () => { abrir(b.dataset.ver, true); view.querySelector(`[data-lin="${b.dataset.ver}"]`).scrollIntoView({ block: 'center' }); }));
  view.querySelectorAll('[data-mes]').forEach((b) => (b.onclick = () => {
    const q = new URLSearchParams({ mes: b.dataset.mes }); if (filtro) q.set(...filtro);
    location.hash = `#/lucro?${q}`;
  }));
}
