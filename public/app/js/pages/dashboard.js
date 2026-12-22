import { get, esc, brl, num, dt, can, state, barChart, MESES, CATEG, icon, today, table, fail } from '../core.js';
import { setCrumbs } from '../main.js';

// cartão do painel: com href, o cartão inteiro abre o relatório de onde o número veio
const kpi = ({ k, v, s = '', href = '', cls = '', neg = false }) => `<div class="kpi ${cls} ${href ? 'kpi-go' : ''}"><div class="k">${href ? `<a class="kpi-a" href="${esc(href)}"><span>${k}</span><i aria-hidden="true">›</i></a>` : k}</div><div class="v ${neg ? 'neg' : ''}">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;

const MES_CURTO = (m) => `${MESES[Number(m.slice(5)) - 1]}/${m.slice(2, 4)}`;
// variação contra o mês anterior, em texto curto
function delta(atual, antes, rotulo) {
  if (!antes) return atual ? `<span class="dl-up">novo</span> vs ${rotulo}` : `sem movimento em ${rotulo}`;
  const p = ((atual - antes) / Math.abs(antes)) * 100;
  const cls = p > 0.5 ? 'dl-up' : p < -0.5 ? 'dl-down' : 'dl-eq';
  return `<span class="${cls}">${p > 0 ? '▲' : p < 0 ? '▼' : '='} ${Math.abs(p).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%</span> vs ${rotulo}`;
}

export async function render(view) {
  setCrumbs('Painel');
  const d = await get('/dashboard');
  const f = d.financeiro;
  const hora = new Date().getHours();
  const saud = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  const mesNome = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const antRot = MES_CURTO(d.anterior.mes);
  const verCusto = d.mes.lucro != null;
  const margem = verCusto && d.mes.valor ? (d.mes.lucro / d.mes.valor) * 100 : null;
  const totFaixaQtd = d.estoque.faixas.reduce((a, x) => a + x.qtd, 0) || 1;
  const totFaixaInv = verCusto ? d.estoque.faixas.reduce((a, x) => a + (x.investido || 0), 0) || 1 : 1;
  const FAIXA_COR = ['f0', 'f1', 'f2', 'f3'];
  const p = d.preparacao;
  const hoje = today();
  const vendasDe = (de, ate) => (can('vendas') ? `#/vendas?de=${de}&ate=${ate}` : '');
  const vendasMes = vendasDe(hoje.slice(0, 8) + '01', hoje);
  const relEst = can('relatorios') ? '#/relatorios?aba=estoque' : can('estoque') ? '#/estoque?status=estoque' : '';
  const tv = d.tempo_vender;
  const mesHref = (m) => (verCusto ? `#/lucro?mes=${m}` : vendasDe(`${m}-01`, `${m}-${new Date(m.slice(0, 4), m.slice(5), 0).getDate()}`));
  const lucroHref = (o) => `#/lucro?${new URLSearchParams(o)}`;
  const at = d.atencao;
  const atItem = (k, titulo, dica, cls, href) => {
    const a = at[k];
    return `<details class="att-item ${a.qtd ? cls : 'zero'}" ${a.qtd ? '' : 'aria-disabled="true"'}><summary><strong>${a.qtd}</strong><span>${titulo}</span></summary>
      ${a.qtd ? `<ul>${a.itens.map((v) => `<li><a href="#/veiculo/${v.id}${href || ''}">${esc(v.descricao)}</a><span class="t2">${esc(v.placa || '')}${k === 'parados' ? ` · ${v.dias} dias` : ''}</span></li>`).join('')}</ul>
      ${a.qtd > a.itens.length ? `<p class="t2">e mais ${a.qtd - a.itens.length}. <a class="linkbtn" href="#/estoque">Ver estoque</a></p>` : ''}<p class="t2 att-dica">${dica}</p>` : ''}</details>`;
  };
  const totalAt = at.sem_foto.qtd + at.fora_site.qtd + at.sem_preco.qtd + at.parados.qtd + (p.vencidas || 0);

  view.innerHTML = `
  <div class="ph"><div><p class="eyebrow">M2 SEMINOVOS</p><h1>${saud}, ${esc(state.user.nome.split(' ')[0])}.</h1><p>Resumo da loja em ${esc(mesNome)}.</p></div>
    <div class="acts">${can('estoque') ? `<a class="btn ghost" href="#/estoque/novo">${icon('plus')}Cadastrar veículo</a>` : ''}${can('vendas') ? `<a class="btn" href="#/vendas/nova">${icon('sale')}Nova venda</a>` : ''}</div></div>

  <div class="grid g4">
    ${kpi({ k: 'Faturamento no mês', v: brl(d.mes.valor), s: delta(d.mes.valor, d.anterior.valor, antRot), href: vendasMes, cls: 'dark' })}
    ${verCusto ? kpi({ k: 'Lucro bruto no mês', v: brl(d.mes.lucro), neg: d.mes.lucro < 0, s: `${margem != null ? `Margem ${num(margem, 1)}% · ` : ''}${delta(d.mes.lucro, d.anterior.lucro, antRot)}`, href: '#/lucro' }) : ''}
    ${kpi({ k: 'Veículos vendidos no mês', v: d.mes.qtd, s: `Ticket médio ${brl(d.mes.ticket)} · ${delta(d.mes.qtd, d.anterior.qtd, antRot)}`, href: vendasMes })}
    ${kpi({ k: 'Tempo médio para vender', v: tv.vendas ? `${num(tv.dias)} dias` : '–', s: tv.vendas ? `Da entrada à venda · ${tv.vendas} venda(s) em 12 meses` : 'Sem vendas nos últimos 12 meses', href: can('relatorios') ? `#/relatorios?aba=vendas&de=${tv.de}&ate=${tv.ate}` : vendasDe(tv.de, tv.ate) })}
  </div>

  ${can('estoque') ? `<section class="card att" style="margin-top:18px"><div class="card-h"><h2>Pede atenção</h2><span class="muted">${totalAt ? 'O que está atrasando a venda dos carros. Clique para ver quais.' : 'Tudo em ordem no estoque.'}</span></div>
    <div class="att-grid">
      ${atItem('sem_foto', 'sem foto', 'Carro sem foto quase não recebe contato. Adicione na aba Fotos.', 'bad', '?tab=fotos')}
      ${atItem('fora_site', 'disponíveis fora do site', 'Estão prontos para vender, mas não aparecem no site. Marque "Publicar no site".', 'warn')}
      ${atItem('sem_preco', 'sem preço de venda', 'Sem preço o carro não pode ser anunciado.', 'warn')}
      ${atItem('parados', 'parados há mais de 60 dias', 'Capital preso. Revise o preço ou o anúncio.', 'bad')}
      <a class="att-item att-link ${p.vencidas ? 'bad' : p.abertas ? 'info' : 'zero'}" href="#/preparacao"><span class="att-sum"><strong>${p.abertas}</strong><span>etapa(s) de preparação em aberto${p.vencidas ? ` · <b class="neg">${p.vencidas} atrasada(s)</b>` : ''}${p.minhas ? ` · ${p.minhas} sua(s)` : ''}</span></span></a>
    </div></section>` : ''}

  <div class="grid g4" style="margin-top:18px">
    ${kpi({ k: 'Veículos em estoque', v: d.estoque.qtd, s: d.estoque.por_categoria.map((c) => `${c.qtd} ${CATEG[c.categoria].toLowerCase()}${c.qtd === 1 ? '' : 's'}`).join(' · ').replace('bike elétricas', 'bikes elétricas'), href: can('estoque') ? '#/estoque?status=estoque' : '' })}
    ${d.estoque.investido != null ? kpi({ k: 'Capital investido em estoque', v: brl(d.estoque.investido), s: `Compra + custos · anunciado ${brl(d.estoque.anunciado)}`, href: relEst }) : ''}
    ${kpi({ k: 'Tempo médio no pátio', v: `${num(d.estoque.tempo_medio)} dias`, s: d.parados.length ? `${at.parados.qtd} veículo(s) acima de 60 dias` : 'Nenhum veículo acima de 60 dias', href: relEst })}
    ${f ? kpi({ k: 'Saldo em caixa e bancos', v: brl(f.saldo), neg: f.saldo < 0, s: f.vencidos ? `<a class="linkbtn" href="#/lancamentos?status=vencido">${f.vencidos} lançamento(s) vencido(s)</a>` : 'Nenhum lançamento vencido', href: '#/financeiro' })
      + kpi({ k: 'A receber em 7 dias', v: brl(f.receber7), s: 'Inclui vencidos', href: `#/lancamentos?tipo=entrada&aberto=${f.ate7}` })
      + kpi({ k: 'A pagar em 7 dias', v: brl(f.pagar7), s: 'Inclui vencidos', href: `#/lancamentos?tipo=saida&aberto=${f.ate7}` }) : ''}
    ${can('leads') ? kpi({ k: 'Leads novos do site', v: d.leads_novos, s: 'Ver leads', href: '#/leads' }) : ''}
    ${kpi({ k: 'Documentos aguardando assinatura', v: d.docs_pendentes, s: 'Ver documentos', href: can('documentos') ? '#/documentos' : '' })}
  </div>

  ${can('financeiro') ? '<section class="card cg" id="cg" style="margin-top:18px"></section>' : ''}

  <div class="grid g-main" style="margin-top:18px">
    <section class="card"><div class="card-h"><h2>Faturamento dos últimos 12 meses</h2></div>
      ${barChart(d.meses.map((m) => ({ label: MESES[Number(m.mes.slice(5)) - 1], v: m.valor, tip: `${MES_CURTO(m.mes)}: ${brl(m.valor)} · ${m.qtd} venda(s)${m.lucro != null ? ' · lucro ' + brl(m.lucro) : ''}` })))}
      <details style="margin-top:14px"><summary class="muted" style="cursor:pointer;font-size:13px">Ver em tabela</summary>
        <table class="tbl" style="margin-top:10px"><thead><tr><th>Mês</th><th class="num">Vendas</th><th class="num">Faturamento</th>${verCusto ? '<th class="num">Lucro bruto</th>' : ''}</tr></thead>
        <tbody>${d.meses.map((m) => `<tr><td>${m.qtd && mesHref(m.mes) ? `<a class="linkbtn" href="${mesHref(m.mes)}">${MESES[Number(m.mes.slice(5)) - 1]}/${m.mes.slice(0, 4)}</a>` : `${MESES[Number(m.mes.slice(5)) - 1]}/${m.mes.slice(0, 4)}`}</td><td class="num">${m.qtd}</td><td class="num">${brl(m.valor)}</td>${m.lucro != null ? `<td class="num">${brl(m.lucro)}</td>` : ''}</tr>`).join('')}</tbody></table></details>
    </section>
    <section class="card"><h2>Idade do estoque</h2>
      <div class="agebar" role="img" aria-label="${esc(d.estoque.faixas.map((x) => `${x.nome}: ${x.qtd}`).join('; '))}">${d.estoque.faixas.map((x, i) => (verCusto ? x.investido : x.qtd) ? `<i class="${FAIXA_COR[i]}" style="width:${((verCusto ? x.investido : x.qtd) / (verCusto ? totFaixaInv : totFaixaQtd)) * 100}%" data-tip="${esc(x.nome)}: ${x.qtd} veículo(s)${verCusto ? ' · ' + brl(x.investido) : ''}"></i>` : '').join('')}</div>
      <table class="tbl faixas" style="margin-top:12px"><thead><tr><th>Tempo no pátio</th><th class="num">Veículos</th>${verCusto ? '<th class="num">Capital</th>' : ''}</tr></thead><tbody>
      ${d.estoque.faixas.map((x, i) => `<tr><td><span class="dot ${FAIXA_COR[i]}"></span>${esc(x.nome)}</td><td class="num">${x.qtd}</td>${verCusto ? `<td class="num">${brl(x.investido)}</td>` : ''}</tr>`).join('')}</tbody></table>
      <p class="small" style="margin:10px 0 0">${verCusto ? 'A barra mostra onde está o dinheiro: quanto mais à direita, mais capital parado em carro que não girou.' : 'Veículos parados há muito tempo prendem capital. Revise preço ou anúncio acima de 60 dias.'}</p>
    </section>
  </div>

  <div class="grid g2" style="margin-top:18px">
    <section class="card"><div class="card-h"><h2>Há mais tempo no pátio</h2><a class="linkbtn" href="#/estoque">Estoque</a></div>
      ${d.antigos.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Veículo</th><th class="num">Dias</th>${verCusto ? '<th class="num">Investido</th>' : ''}<th class="num">Preço</th></tr></thead><tbody>
      ${d.antigos.map((v) => `<tr class="click" onclick="location.hash='#/veiculo/${v.id}'"><td><div class="t1">${esc(v.descricao)}</div><div class="t2">${esc(v.placa || '')}</div></td><td class="num"><span class="pill ${v.dias > 90 ? 'bad' : v.dias > 60 ? 'warn' : ''}">${v.dias}</span></td>${verCusto ? `<td class="num">${brl(v.investido)}</td>` : ''}<td class="num">${v.preco ? brl(v.preco) : '<span class="muted">sem preço</span>'}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Nenhum veículo em estoque.</div>'}
    </section>
    <section class="card"><div class="card-h"><h2>Vendedores no mês</h2>${can('relatorios') ? '<a class="linkbtn" href="#/relatorios">Relatórios</a>' : ''}</div>
      ${d.ranking.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>#</th><th>Vendedor</th><th class="num">Vendas</th><th class="num">Faturamento</th>${verCusto ? '<th class="num">Lucro bruto</th>' : ''}</tr></thead><tbody>
      ${d.ranking.map((g, i) => `<tr><td><span class="rank r${i + 1}">${i + 1}</span></td><td>${verCusto ? `<a class="linkbtn" href="${esc(lucroHref({ mes: hoje.slice(0, 7), vendedor: g.nome }))}">${esc(g.nome)}</a>` : esc(g.nome)}</td><td class="num">${g.qtd}</td><td class="num">${brl(g.valor)}</td>${verCusto ? `<td class="num">${brl(g.lucro)}</td>` : ''}</tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Nenhuma venda com vendedor neste mês.</div>'}
    </section>
  </div>

  <div class="grid g2" style="margin-top:18px">
    <section class="card"><div class="card-h"><h2>${verCusto ? 'Modelos que mais dão lucro' : 'Modelos que mais vendem'}</h2><span class="muted">últimos 12 meses</span></div>
      ${d.modelos.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Modelo</th><th class="num">Vendidos</th>${verCusto ? '<th class="num">Lucro total</th><th class="num">Lucro médio</th>' : '<th class="num">Faturamento</th>'}<th class="num">Dias p/ vender</th></tr></thead><tbody>
      ${d.modelos.map((m) => `<tr><td>${verCusto ? `<a class="linkbtn" href="${esc(lucroHref({ de: tv.de, ate: tv.ate, modelo: m.modelo }))}">${esc(m.modelo)}</a>` : esc(m.modelo)}</td><td class="num">${m.qtd}</td>${verCusto ? `<td class="num ${m.lucro < 0 ? 'neg' : ''}">${brl(m.lucro)}</td><td class="num">${brl(m.lucro_medio)}</td>` : `<td class="num">${brl(m.valor)}</td>`}<td class="num">${m.dias}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Nenhuma venda nos últimos 12 meses.</div>'}
    </section>
    <section class="card"><div class="card-h"><h2>Últimas vendas do mês</h2>${can('vendas') ? '<a class="linkbtn" href="#/vendas">Vendas</a>' : ''}</div>
      ${d.ultimas.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Data</th><th>Veículo</th><th>Cliente</th><th class="num">Valor</th></tr></thead><tbody>
      ${d.ultimas.map((u) => `<tr class="click" onclick="location.hash='#/venda/${u.id}'"><td>${dt(u.data)}</td><td>${esc(u.veiculo)}</td><td>${esc(u.cliente)}</td><td class="num">${brl(u.valor)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Nenhuma venda registrada neste mês.</div>'}
    </section>
  </div>`;
  // barras do gráfico: abrem o mês clicado (no teclado, os mesmos links estão em "Ver em tabela")
  const graf = view.querySelector('.chart');
  if (graf) {
    graf.classList.add('go');
    graf.querySelectorAll('.col').forEach((c, i) => (c.onclick = () => { const h = mesHref(d.meses[i].mes); if (h) location.hash = h; }));
  }
  const cg = view.querySelector('#cg');
  if (cg) capitalGiro(cg).catch(fail);
}

// ------------------------------------------------------------------ capital de giro para reposição de estoque (consulta)
const MES_LONGO = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
let cgMes = null;
async function capitalGiro(el) {
  cgMes = cgMes || today().slice(0, 7);
  const r = await get('/capital-giro?mes=' + cgMes);
  const [ano, m] = cgMes.split('-').map(Number);
  const mover = (n) => { const d = new Date(ano, m - 1 + n, 1); cgMes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; capitalGiro(el).catch(fail); };
  const anos = []; const a0 = Number((r.primeiro_mes || cgMes).slice(0, 4)); for (let y = Math.min(a0, ano); y <= Math.max(Number(today().slice(0, 4)), ano); y++) anos.push(y);
  const bloco = (k, v, s, cls = '') => `<div class="cg-box ${cls}"><span class="k">${k}</span><strong class="${v < 0 ? 'neg' : ''}">${brl(v)}</strong><span class="s">${s}</span></div>`;
  const op = (x) => `<span class="cg-op" aria-hidden="true">${x}</span>`;
  const fimTxt = `${dt(r.fim)}`;
  el.innerHTML = `<div class="card-h" style="flex-wrap:wrap;gap:10px"><div><h2 style="margin:0">Capital de giro para reposição de estoque</h2>
      <p class="muted" style="margin:4px 0 0;font-size:13px">Somente consulta. Posição em ${fimTxt}: o dinheiro dos sócios, menos o que está parado em carros no pátio e o que ainda falta voltar das vendas.</p></div>
      <div class="seg cg-filtro" role="group" aria-label="Mês e ano"><button type="button" data-n="-1" aria-label="Mês anterior">←</button>
        <select id="cg-m" aria-label="Mês">${MES_LONGO.map((n, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <select id="cg-a" aria-label="Ano">${anos.map((y) => `<option ${y === ano ? 'selected' : ''}>${y}</option>`).join('')}</select>
        <button type="button" data-n="1" aria-label="Próximo mês">→</button></div></div>
    <div class="cg-eq ${r.sem_veiculo ? '' : 'cg-4'}">
      ${bloco('Aportes dos sócios', r.aportes, r.mes_aportes ? `no mês: ${brl(r.mes_aportes)}${r.aportes_socios.length ? ' · ' + r.aportes_socios.map((a) => `${esc(a.socio.split(' ')[0])} ${brl(a.valor)}`).join(' · ') : ''}` : 'total colocado pelos sócios', 'pos')}${op('−')}
      ${bloco('Parado no estoque', r.estoque, `pago dos ${r.estoque_qtd} carro(s) no pátio · custo cadastrado ${brl(r.estoque_custo)}`, 'negbox')}${op('−')}
      ${bloco('Falta voltar das vendas', r.falta_vendas, `${r.vendidos_qtd} vendido(s): custo pago ${brl(r.vendidos_pago)} · já recuperado ${brl(r.vendidos_recuperado)}`, 'negbox')}
      ${r.sem_veiculo ? `${op('−')}${bloco('Pagos sem veículo', r.sem_veiculo, 'compras ou preparação sem carro ligado: confira a categoria', 'warnbox')}` : ''}${op('=')}
      ${bloco('Capital de giro', r.saldo, `em ${fimTxt} · mês anterior: ${brl(r.saldo_anterior)}`, 'dark')}
    </div>
    <p class="small" style="margin:12px 0 0">No mês: entraram ${brl(r.mes_aportes)} de aportes, voltaram ${brl(r.mes_recuperado)} das vendas (até o custo de cada carro) e foram pagos ${brl(r.mes_pago)} em compras e preparação. Parcelas pendentes e veículos recebidos na troca não contam como dinheiro disponível.</p>
    <details style="margin-top:12px"><summary class="muted" style="cursor:pointer;font-size:13px">Ver detalhes</summary>
      <h3 style="font-size:14px;margin:14px 0 8px">Carros parados no estoque em ${fimTxt}</h3>
      ${table([
        { label: 'Veículo', html: (c) => `<a class="linkbtn" href="#/veiculo/${c.veiculo_id}">${esc(c.veiculo)}</a>${c.placa ? `<div class="t2">${esc(c.placa)}</div>` : ''}` },
        { label: 'Custo cadastrado', num: true, html: (c) => brl(c.custo) },
        { label: 'Já pago', num: true, html: (c) => `<strong>${brl(c.pago)}</strong>` },
        { label: 'Diferença', num: true, html: (c) => (Math.abs(c.custo - c.pago) < 0.01 ? '<span class="muted">—</span>' : `<span class="gold">${brl(c.custo - c.pago)}</span>`) },
      ], r.carros, { empty: 'Nenhum carro com pagamento no estoque.', foot: r.carros.length ? ['Total', brl(r.estoque_custo), brl(r.estoque), brl(r.estoque_custo - r.estoque)] : null })}
      <h3 style="font-size:14px;margin:16px 0 8px">Capital recuperado das vendas no mês</h3>
      ${table([
        { label: 'Veículo vendido', html: (v) => `<a class="linkbtn" href="#/venda/${v.venda_id}">${esc(v.veiculo)}</a><div class="t2">${esc(v.placa || '')} · venda em ${dt(v.data_venda)}</div>` },
        { label: 'Compra + preparação', num: true, html: (v) => brl(v.custo) },
        { label: 'Recebido no mês', num: true, html: (v) => brl(v.recebido_mes) },
        { label: 'Recuperado no mês', num: true, html: (v) => `<strong class="pos">${brl(v.recuperado_mes)}</strong>` },
        { label: 'Falta recuperar', num: true, html: (v) => (v.falta > 0.009 ? brl(v.falta) : '<span class="pill ok">Recuperado</span>') },
      ], r.vendas, { empty: 'Nenhum recebimento de venda neste mês.' })}
      <h3 style="font-size:14px;margin:16px 0 8px">Pagamentos de compra e preparação no mês</h3>
      ${table([
        { label: 'Data', html: (p) => dt(p.data) },
        { label: 'Descrição', html: (p) => `${esc(p.descricao)}${p.veiculo ? `<div class="t2"><a class="linkbtn" href="#/veiculo/${p.veiculo_id}">${esc(p.veiculo)}</a>${p.placa ? ' · ' + esc(p.placa) : ''}</div>` : ''}` },
        { label: 'Tipo', html: (p) => (p.categoria === 'Compra de veículos' ? 'Compra' : 'Preparação') },
        { label: 'Carro', html: (p) => (p.grupo === 'vendidos' ? '<span class="pill">Já vendido</span>' : p.grupo === 'estoque' ? '<span class="pill info">No estoque</span>' : '<span class="pill warn" title="Lançamento sem veículo ligado. Confira a categoria ou ligue ao carro.">Sem veículo</span>') },
        { label: 'Valor', num: true, html: (p) => `<strong class="neg">${brl(p.valor)}</strong>` },
      ], r.pagamentos, { empty: 'Nenhuma compra ou preparação paga neste mês.' })}
    </details>`;
  el.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => mover(Number(b.dataset.n))));
  const muda = () => { cgMes = `${el.querySelector('#cg-a').value}-${String(el.querySelector('#cg-m').value).padStart(2, '0')}`; capitalGiro(el).catch(fail); };
  el.querySelector('#cg-m').onchange = muda; el.querySelector('#cg-a').onchange = muda;
}
