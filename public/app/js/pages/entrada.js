// Aba "Entrada" da ficha do veículo: de onde veio, quanto custou, checklist de vistoria,
// documentos da entrada (contrato, procuração), condições de pagamento, extrato e distratos.
import { get, post, put, esc, brl, num, dt, dth, today, can, modal, toast, fail, field, areaField, selectField, table, bindRows, icon, pill, pessoaPicker, FORMAS, state } from '../core.js';
import { gerarDocumento } from './documentos.js';
import { extratoTroco } from './vendas.js';
import { distratoForm, TIPOS_DISTRATO } from './distratos.js';

const OPERACAO = { compra: 'Compra do veículo', consignado: 'Consignação', intermediacao: 'Intermediação', troca: 'Recebido na troca' };
const PESSOA = { compra: 'Adquirido de', consignado: 'Consignante (dono)', intermediacao: 'Dono do veículo', troca: 'Recebido de' };
const VALOR = { compra: 'Valor da compra', consignado: 'Valor líquido ao dono', intermediacao: 'Valor pedido pelo dono', troca: 'Valor da troca' };
const CRV = { verde: 'Verde', branco: 'Branco', atpv: 'ATPV-e' };
const SIT = { ok: ['OK', 'ok'], avaria: ['Avaria', 'warn'], falta: ['Falta', 'bad'], na: ['N/A', ''] };
const COMB = { reserva: 'Reserva', '1/4': '1/4', '1/2': '1/2', '3/4': '3/4', cheio: 'Cheio' };
const DOCS_ENTRADA = ['recibo_compra', 'contrato_compra', 'contrato_consignacao', 'procuracao', 'distrato_entrada'];
const gestor = () => ['admin', 'gerente'].includes(state.user.perfil);
const abrir = (url) => window.open(url, '_blank', 'noopener');

export async function tabEntrada(el, v, reload, editar) {
  el.innerHTML = '<div class="empty">Carregando…</div>';
  const custo = can('custos');
  const [vist, distratos, troco] = await Promise.all([get(`/veiculos/${v.id}/vistoria`), get(`/distratos?veiculo_id=${v.id}`),
    custo && v.origem === 'troca' ? get(`/vendas/troco-da-troca/${v.id}`).catch(() => null) : null]);
  const vs = vist.vistoria;
  const contagem = { ok: 0, avaria: 0, falta: 0, na: 0 };
  if (vs) Object.values(vs.itens || {}).forEach((x) => { contagem[x.s] = (contagem[x.s] || 0) + 1; });
  const totalItens = vist.grupos.reduce((a, g) => a + g.itens.length, 0);
  const marcados = vs ? Object.keys(vs.itens || {}).length : 0;
  const docs = (v.documentos || []).filter((d) => DOCS_ENTRADA.includes(d.tipo));
  const devolvido = v.status === 'devolvido';
  const o = v.origem || 'compra';
  const ehConsig = o === 'consignado';
  const nomeOp = ehConsig ? 'consignação' : o === 'intermediacao' ? 'intermediação' : 'compra';

  const campo = (k, val, extra = '') => `<div><dt>${esc(k)}</dt><dd>${val == null || val === '' ? '–' : val}${extra}</dd></div>`;
  const item = (act, ic, label, sub = '', off = false) => `<button type="button" role="menuitem" data-act="${act}" ${off ? 'disabled aria-disabled="true" style="opacity:.55;cursor:not-allowed"' : ''}><strong>${icon(ic)} ${esc(label)}</strong>${sub ? `<span>${esc(sub)}</span>` : ''}</button>`;

  el.innerHTML = `${devolvido ? `<div class="alert" style="margin-bottom:16px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span><strong>Veículo devolvido.</strong> A ${nomeOp} foi desfeita por distrato: o carro saiu do estoque e o lançamento da compra foi cancelado.</span>${gestor() ? '<button class="btn sm ghost" data-act="reativar">Reativar entrada</button>' : ''}</div>` : ''}
    <div class="grid g-main">
      <section class="card"><div class="card-h"><h2>Informações da entrada</h2>
        <div class="menu-wrap"><button type="button" class="btn sm" id="ent-btn" aria-haspopup="true" aria-expanded="false">Ações ▾</button>
          <div class="menu-pop" id="ent-menu" hidden role="menu">
            ${custo && o !== 'intermediacao' && o !== 'troca' ? item('contrato', 'doc', ehConsig ? 'Imprimir contrato de consignação' : 'Imprimir contrato de compra', 'Gera o contrato com os dados do fornecedor') : ''}
            ${custo && o === 'compra' ? item('recibo', 'doc', 'Recibo de compra', 'Fornecedor declara que recebeu o valor') : ''}
            ${custo && !devolvido && v.status !== 'vendido' ? item('cancelar', 'refresh', `Cancelar ${nomeOp}`, o === 'compra' ? 'Distrato: devolve o veículo e cancela a compra' : 'Distrato: devolve o veículo ao dono') : ''}
            ${item('distratos', 'list', 'Distratos deste veículo', distratos.length ? `${distratos.length} registrado(s)` : 'Nenhum até agora')}
            ${item('checklist', 'pdf', 'Imprimir checklist', vs ? 'Com a vistoria preenchida' : 'Em branco, para marcar à mão')}
            ${can('documentos') ? item('procuracao', 'user', 'Gerar procuração', 'Outorgante, até 3 procuradores e testemunhas') : ''}
            ${custo ? item('condicoes', 'cash', 'Condições de pagamento', 'Como a compra (e a venda) foram pagas') : ''}
            ${custo ? item('extrato', 'chart', 'Extrato do veículo', 'Entrada, custos, venda e resultado em PDF') : ''}
            ${item('editar', 'cog', 'Refazer dados da entrada', 'Corrigir operação, fornecedor, valor e CRV')}
            ${item('nfe', 'doc', 'Emitir NF-e de entrada', 'Em breve', true)}
            ${item('renave', 'link', 'Sincronizar com o Renave', 'Em breve: integração em estudo', true)}
          </div></div></div>
        <dl class="dl">
          ${campo('Tipo de operação', esc(OPERACAO[o] || o))}
          ${campo('Data da entrada', dt(v.data_entrada))}
          ${custo ? campo(PESSOA[o] || 'Adquirido de', v.fornecedor_nome ? `<a class="linkbtn" href="#/pessoa/${v.fornecedor_id}">${esc(v.fornecedor_nome)}</a>${v.fornecedor_doc ? `<div class="t2">${esc(v.fornecedor_doc)}${v.fornecedor_tel ? ' · ' + esc(v.fornecedor_tel) : ''}</div>` : ''}` : '') : ''}
          ${campo('Dias no estoque', `${num(v.dias_patio)} dia${v.dias_patio === 1 ? '' : 's'}${v.status === 'vendido' ? ' (até a venda)' : ''}`)}
          ${campo('Consultor responsável', esc(v.consultor_nome || ''))}
          ${custo ? campo(VALOR[o] || 'Valor da entrada', `<strong>${brl(v.valor_compra)}</strong>`) : ''}
          ${campo('Proprietário no documento', v.proprietario_nome ? `${esc(v.proprietario_nome)}${v.proprietario_doc ? `<div class="t2">${esc(v.proprietario_doc)}</div>` : ''}` : (custo && v.fornecedor_nome ? `<span class="t2">mesmo de quem foi adquirido</span>` : ''))}
          ${custo ? campo('Custo do veículo', `${brl(v.custo_total)}<div class="t2">entrada + ${brl(v.custos_total)} de custos</div>`) : ''}
          ${custo && o === 'compra' ? campo('Pagamento da compra', `${esc(FORMAS[v.forma_pagamento_compra] || v.forma_pagamento_compra || '–')} ${v.compra_pago ? pill('Pago', 'ok') : pill('A pagar', 'warn')}`) : ''}
          ${ehConsig ? campo('Consignado até', dt(v.consignado_ate)) : ''}
          ${campo('Condutor na entrada', esc(v.condutor_entrada || ''))}
          ${campo('Km na entrada', vs && vs.km != null ? num(vs.km) + ' km' : v.km != null ? num(v.km) + ' km' : '')}
          ${campo('CRV', esc([CRV[v.crv_tipo], v.crv_numero].filter(Boolean).join(' · ')), custo && v.crv_codigo ? `<div class="t2">código de segurança informado</div>` : '')}
          ${v.nfe_chave ? campo('NF-e de entrada', `<span class="t2" style="word-break:break-all">${esc(v.nfe_chave)}</span>`) : ''}
        </dl>
        ${troco && troco.status !== 'cancelada' ? `<div style="margin-top:18px"><div class="card-h" style="margin-bottom:6px"><h3 style="margin:0">Troco ao antigo dono${troco.cliente ? ` · ${esc(troco.cliente)}` : ''}</h3><a class="linkbtn" href="#/venda/${troco.id}">Abrir a venda nº ${troco.id} ↗</a></div>
          ${extratoTroco({ ...troco, recebido: `${v.marca} ${v.modelo}` })}</div>` : ''}</section>

      <section class="stack">
        <div class="card"><div class="card-h"><h2>Checklist de vistoria</h2></div>
          ${vs ? `<p class="t2" style="margin:-4px 0 12px">Feito em ${dt(vs.data)}${vs.responsavel ? ' por ' + esc(vs.responsavel) : ''}${vs.km != null ? ` · ${num(vs.km)} km` : ''}${vs.combustivel ? ` · tanque ${esc(COMB[vs.combustivel])}` : ''}</p>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">${pill(`${contagem.ok} OK`, 'ok')} ${contagem.avaria ? pill(`${contagem.avaria} com avaria`, 'warn') : ''} ${contagem.falta ? pill(`${contagem.falta} em falta`, 'bad') : ''} ${marcados < totalItens ? pill(`${totalItens - marcados} sem marcar`) : ''}</div>`
            : '<p class="muted" style="margin:-4px 0 14px">Ainda não foi feita a vistoria de entrada deste veículo.</p>'}
          <div class="stack" style="gap:8px">
            <button class="btn full" data-act="vistoria">${icon('list')}${vs ? 'Editar checklist' : 'Fazer checklist de entrada'}</button>
            <div style="display:flex;gap:8px"><button class="btn ghost sm" style="flex:1" data-act="checklist">${icon('pdf')}Imprimir</button><button class="btn ghost sm" style="flex:1" data-act="checklist-branco">Em branco</button></div>
          </div></div>
        <div class="card"><div class="card-h"><h2>Documentos da entrada</h2></div>
          ${docs.length ? table([{ label: 'Documento', key: 'titulo' }, { label: 'Situação', html: (d) => (d.assinado_em ? pill('Assinado', 'ok') : d.status === 'enviado' ? pill('Aguardando', 'warn') : pill('Gerado')) }], docs, { onRow: true }) : '<p class="muted" style="margin:0">Contrato, recibo e procuração gerados aqui aparecem nesta lista.</p>'}
        </div>
      </section>
    </div>
    <section class="card" style="margin-top:18px" id="ent-dist"><div class="card-h"><h2>Distratos deste veículo</h2>
      <div style="display:flex;gap:8px">${v.venda && can('vendas') ? `<button class="btn ghost sm" data-act="distrato-venda">Distrato da venda</button>` : ''}${custo && v.fornecedor_id ? `<button class="btn ghost sm" data-act="distrato-entrada">Distrato da ${nomeOp}</button>` : ''}</div></div>
      ${table([
        { label: 'Data', html: (d) => `${dt(d.data)}${d.hora ? `<div class="t2">${esc(d.hora)}</div>` : ''}` },
        { label: 'Tipo', html: (d) => esc(TIPOS_DISTRATO[d.tipo] || d.tipo) },
        { label: 'Com', html: (d) => esc(d.pessoa_nome || '–') },
        { label: 'Situação', html: (d) => (d.efetivado ? pill(d.tipo === 'venda' ? 'Venda cancelada' : 'Veículo devolvido', 'bad') : pill('Só contrato')) + (d.assinado_em ? ' ' + pill('Assinado', 'ok') : '') },
        { label: 'A restituir', num: true, html: (d) => brl(d.valor_devolver) },
        { label: '', cls: 'nowrap right', html: (d) => `${d.documento_id ? `<a class="btn sm" href="/api/documentos/${d.documento_id}/pdf" target="_blank" rel="noopener">${icon('pdf')}Contrato</a> <a class="btn sm ghost" href="#/documento/${d.documento_id}">Abrir</a>` : ''} <button class="btn sm ghost" data-edit-dist="${d.id}">Editar</button>` },
      ], distratos, { empty: 'Nenhum distrato registrado para este veículo.' })}</section>`;

  // menu de ações
  const menu = el.querySelector('#ent-menu'), mb = el.querySelector('#ent-btn');
  const fecha = () => { menu.hidden = true; mb.setAttribute('aria-expanded', 'false'); };
  mb.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; mb.setAttribute('aria-expanded', String(!menu.hidden)); };
  const fora = (e) => { if (!el.isConnected) return document.removeEventListener('click', fora); if (!e.target.closest('.menu-wrap')) fecha(); };
  document.addEventListener('click', fora);
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fecha(); mb.focus(); } });
  bindRows(el.querySelector('.stack .card:last-child'), docs, (d) => (location.hash = `#/documento/${d.id}`));

  const acoes = {
    contrato: async () => { const r = await post(`/veiculos/${v.id}/contrato-entrada`, {}); toast('Contrato gerado.'); location.hash = `#/documento/${r.id}`; },
    recibo: () => gerarDocumento({ veiculo_id: v.id, tipo: 'recibo_compra' }),
    cancelar: () => distratoForm({ veiculo: v, efetivar: true, onDone: reload }),
    'distrato-entrada': () => distratoForm({ veiculo: v, onDone: reload }),
    'distrato-venda': () => distratoForm({ veiculo: v, venda: v.venda, onDone: reload }),
    distratos: () => { location.hash = `#/distratos?veiculo=${v.id}`; },
    checklist: () => abrir(`/api/veiculos/${v.id}/vistoria/pdf${vs ? '' : '?branco=1'}`),
    'checklist-branco': () => abrir(`/api/veiculos/${v.id}/vistoria/pdf?branco=1`),
    vistoria: () => vistoriaForm(v, vist, reload),
    procuracao: () => procuracaoForm(v),
    condicoes: () => condicoes(v),
    extrato: () => abrir(`/api/veiculos/${v.id}/extrato`),
    editar: () => editar(),
    reativar: () => modal({
      title: 'Reativar entrada', submitLabel: 'Reativar',
      body: '<p>O veículo volta ao estoque como disponível e o lançamento da compra volta para o financeiro (a pagar ou pago, conforme o cadastro). O distrato continua registrado, como histórico.</p>',
      onSubmit: async () => { await post(`/veiculos/${v.id}/reativar`, {}); toast('Entrada reativada.'); reload(); },
    }),
  };
  el.querySelectorAll('[data-act]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); fecha(); if (b.disabled) return; Promise.resolve(acoes[b.dataset.act] && acoes[b.dataset.act]()).catch(fail); }));
  el.querySelectorAll('[data-edit-dist]').forEach((b) => (b.onclick = async () => {
    try { const d = await get(`/distratos/${b.dataset.editDist}`); distratoForm({ veiculo: v, distrato: d, onDone: reload }); } catch (e) { fail(e); }
  }));
}

// ------------------------------------------------------------------ checklist de vistoria
function vistoriaForm(v, vist, reload) {
  const vs = vist.vistoria || {};
  const itens = vs.itens || {};
  let n = 0;
  const linha = (it) => {
    const i = n++; const cur = itens[it] || {};
    return `<div class="vist-row" data-item="${esc(it)}"><span class="vist-nome">${esc(it)}</span>
      <div class="vist-opts" role="radiogroup" aria-label="${esc(it)}">${Object.entries(SIT).map(([k, [l]]) => `<label class="vist-opt ${k}"><input type="radio" name="it_${i}" value="${k}" ${cur.s === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <input class="vist-obs" name="obs_${i}" value="${esc(cur.obs || '')}" placeholder="Observação" maxlength="200" aria-label="Observação sobre ${esc(it)}"></div>`;
  };
  modal({
    title: 'Checklist de vistoria', size: 'xwide', submitLabel: 'Salvar checklist',
    body: `<div class="form-grid">${field('Data da vistoria', 'data', vs.data || v.data_entrada || today(), { type: 'date', cls: 'c3' })}
        ${field('Quilometragem', 'km', vs.km ?? v.km ?? '', { type: 'number', cls: 'c3', attrs: 'min="0" inputmode="numeric"' })}
        ${selectField('Combustível', 'combustivel', [['', '—'], ...vist.combustivel.map((c) => [c, COMB[c]])], vs.combustivel || '', { cls: 'c3' })}
        ${field('Responsável', 'responsavel', vs.responsavel || state.user.nome, { cls: 'c3' })}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px"><button type="button" class="btn ghost sm" id="vist-ok">Marcar o que falta como OK</button><span class="hint" style="align-self:center">Depois mude só o que tiver avaria ou falta.</span></div>
      ${vist.grupos.map((g) => `<h3 class="vist-g">${esc(g.nome)}</h3>${g.itens.map(linha).join('')}`).join('')}
      <div class="form-grid" style="margin-top:14px">${areaField('Avarias (onde e o quê)', 'avarias', vs.avarias || '', { cls: 'c6', rows: 3 })}${areaField('Observações gerais', 'observacoes', vs.observacoes || '', { cls: 'c6', rows: 3 })}</div>`,
    onOpen: (d) => {
      d.querySelector('#vist-ok').onclick = () => d.querySelectorAll('.vist-row').forEach((r) => { if (!r.querySelector('input[type=radio]:checked')) r.querySelector('input[value=ok]').checked = true; });
    },
    onSubmit: async (f, form) => {
      const out = { data: f.data, km: f.km, combustivel: f.combustivel, responsavel: f.responsavel, avarias: f.avarias, observacoes: f.observacoes, itens: {} };
      form.querySelectorAll('.vist-row').forEach((r) => {
        const s = r.querySelector('input[type=radio]:checked');
        if (s) out.itens[r.dataset.item] = { s: s.value, obs: r.querySelector('.vist-obs').value.trim() };
      });
      await put(`/veiculos/${v.id}/vistoria`, out);
      toast('Checklist salvo.'); reload();
    },
  });
}

// ------------------------------------------------------------------ procuração
function procuracaoForm(v) {
  modal({
    title: 'Gerar procuração', size: 'wide', submitLabel: 'Gerar procuração',
    body: `<p class="muted" style="margin-top:0">Quem passa a procuração (outorgante) dá poderes aos procuradores para transferir e tratar do veículo <strong>${esc([v.marca, v.modelo].join(' '))}</strong>${v.placa ? ` (${esc(v.placa)})` : ''} no DETRAN, Renave e cartórios.</p>
      <div id="pp-out" style="margin-bottom:14px"></div>
      <label class="check" style="margin-bottom:10px"><input type="checkbox" name="loja" checked> A própria loja é procuradora</label>
      <div id="pp-1" style="margin-bottom:10px"></div><div id="pp-2" style="margin-bottom:10px"></div><div id="pp-3" style="margin-bottom:14px"></div>
      <div class="form-grid">${selectField('Se houver mais de um procurador', 'modo', [['ou', 'Qualquer um pode assinar sozinho'], ['e', 'Todos precisam assinar juntos']], 'ou', { cls: 'c6' })}
      <label class="check c6" style="margin-top:38px"><input type="checkbox" name="testemunhas"> Incluir duas testemunhas</label></div>
      <p class="hint">O documento abre para revisão e pode ser enviado para assinatura eletrônica ou impresso para reconhecer firma.</p>`,
    onOpen: async (d) => {
      try {
        await pessoaPicker(d.querySelector('#pp-out'), { name: 'outorgante_id', value: v.proprietario_id || v.fornecedor_id || null, label: 'Outorgante (dono do veículo)' });
        for (const k of [1, 2, 3]) await pessoaPicker(d.querySelector(`#pp-${k}`), { name: `proc_${k}`, label: `${k}º procurador (opcional)`, required: false });
      } catch (e) { fail(e); }
    },
    onSubmit: async (f) => {
      if (!f.outorgante_id) throw new Error('Selecione o outorgante.');
      const r = await post(`/veiculos/${v.id}/procuracao`, { outorgante_id: f.outorgante_id, loja: f.loja, procuradores: [f.proc_1, f.proc_2, f.proc_3].filter(Boolean), modo: f.modo, testemunhas: f.testemunhas });
      toast('Procuração gerada.'); location.hash = `#/documento/${r.id}`;
    },
  });
}

// ------------------------------------------------------------------ condições de pagamento
async function condicoes(v) {
  const c = await get(`/veiculos/${v.id}/condicoes`);
  const st = (l) => (l.status === 'pago' ? pill('Pago', 'ok') : l.status === 'cancelado' ? pill('Cancelado', 'bad') : pill('A pagar', 'warn'));
  modal({
    title: 'Condições de pagamento', size: 'wide',
    body: `<h3 style="margin:0 0 8px">Entrada (${esc(OPERACAO[c.compra.origem] || 'compra')})</h3>
      <div class="kv"><span>${esc(PESSOA[c.compra.origem] || 'Fornecedor')}</span><strong>${esc(c.compra.fornecedor || '–')}</strong></div>
      <div class="kv"><span>${esc(VALOR[c.compra.origem] || 'Valor')}</span><strong>${brl(c.compra.valor)}</strong></div>
      <div class="kv"><span>Forma</span><strong>${esc(FORMAS[c.compra.forma] || c.compra.forma || '–')}</strong></div>
      ${c.compra.lancamentos.length ? table([{ label: 'Lançamento', key: 'descricao' }, { label: 'Vencimento', html: (l) => dt(l.vencimento) }, { label: 'Pago em', html: (l) => dt(l.data_pagamento) }, { label: 'Conta', key: 'conta' }, { label: 'Situação', html: st }, { label: 'Valor', num: true, html: (l) => brl(l.valor) }], c.compra.lancamentos)
        : `<p class="muted">${c.compra.origem === 'compra' ? 'Nenhum lançamento de compra no financeiro.' : 'Consignação e intermediação não geram pagamento na entrada: o dono recebe quando o carro for vendido.'}</p>`}
      <h3 style="margin:22px 0 8px">Venda</h3>
      ${c.venda ? `<div class="kv"><span>Cliente</span><strong>${esc(c.venda.cliente)}</strong></div><div class="kv"><span>Data</span><strong>${dt(c.venda.data)}</strong></div>
        ${table([{ label: 'Forma', html: (p) => esc(FORMAS[p.forma] || p.forma) + (p.descricao ? `<div class="t2">${esc(p.descricao)}</div>` : '') }, { label: 'Vencimento', html: (p) => dt(p.vencimento) }, { label: 'Situação', html: (p) => (p.forma === 'troca' ? pill('Veículo', 'info') : p.pago ? pill('Recebido', 'ok') : pill('A receber', 'warn')) }, { label: 'Valor', num: true, html: (p) => brl(p.valor) }], c.venda.pagamentos, { foot: ['Total', '', '', brl(c.venda.valor)] })}
        <p style="margin:10px 0 0"><a class="linkbtn" href="#/venda/${c.venda.id}">Abrir a venda</a></p>` : '<p class="muted">Veículo ainda não vendido.</p>'}`,
  });
}
