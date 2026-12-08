// Distratos: desfazer uma venda, compra, consignação ou intermediação, com o contrato de distrato.
import { get, post, put, del, esc, brl, dt, today, can, modal, toast, fail, field, moneyField, areaField, table, icon, pill, state, vdesc } from '../core.js';
import { setCrumbs } from '../main.js';

export const TIPOS_DISTRATO = { venda: 'Venda', compra: 'Compra', consignacao: 'Consignação', intermediacao: 'Intermediação' };
const gestor = () => ['admin', 'gerente'].includes(state.user.perfil);
const agora = () => new Date().toTimeString().slice(0, 5);

// veiculo: obrigatório; venda: quando é distrato de venda; distrato: quando é edição; efetivar: já vem marcado para desfazer
export function distratoForm({ veiculo: v, venda = null, distrato = null, efetivar = false, onDone }) {
  const ed = !!distrato;
  const tipo = ed ? distrato.tipo : venda ? 'venda' : v.origem === 'consignado' ? 'consignacao' : v.origem === 'intermediacao' ? 'intermediacao' : 'compra';
  const ehVenda = tipo === 'venda';
  const d = distrato || {};
  const nomeOp = TIPOS_DISTRATO[tipo].toLowerCase();
  const podeEfetivar = !ed && gestor() && (ehVenda ? venda && venda.status !== 'cancelada' : v.status !== 'vendido' && v.status !== 'devolvido');
  const explica = ehVenda
    ? 'Cancela a venda: os lançamentos dela são cancelados e o veículo volta ao estoque como disponível.'
    : `Devolve o veículo ao dono: ele sai do estoque (status Devolvido), sai do site e o lançamento da compra é cancelado no financeiro.`;
  modal({
    title: ed ? `Editar distrato de ${nomeOp}` : efetivar ? `Cancelar ${nomeOp}` : `Distrato de ${nomeOp}`, size: 'wide', submitLabel: ed ? 'Salvar e refazer contrato' : 'Gerar distrato',
    body: `<p class="muted" style="margin-top:0">${esc(vdesc(v))}${v.placa ? ` · ${esc(v.placa)}` : ''} · com <strong>${esc(ed ? d.pessoa_nome || '–' : ehVenda ? venda.cliente_nome : v.fornecedor_nome || '–')}</strong>${ehVenda && venda ? ` · venda de ${brl(venda.valor_venda)} em ${dt(venda.data_venda)}` : ''}</p>
      <div class="form-grid">
        ${field('Data do distrato', 'data', d.data || today(), { type: 'date', cls: 'c4', attrs: 'required' })}
        ${field('Hora', 'hora', d.hora || agora(), { type: 'time', cls: 'c4' })}
        ${field('Km atual do veículo', 'km', d.km ?? '', { type: 'number', cls: 'c4', attrs: 'min="0" inputmode="numeric"' })}
        ${moneyField(ehVenda ? 'Valor a devolver ao cliente' : 'Valor a restituir à loja', 'valor_devolver', d.valor_devolver ?? (ehVenda && venda ? venda.valor_venda : v.valor_compra) ?? 0, { cls: 'c6' })}
        ${moneyField('Multa / despesas descontadas', 'multa', d.multa ?? 0, { cls: 'c6' })}
        ${areaField('Motivo', 'motivo', d.motivo || '', { cls: 'c12', rows: 2, attrs: 'placeholder="Ex.: cliente desistiu dentro do prazo combinado; restrição encontrada no documento"' })}
        ${areaField('Observações (entram no contrato)', 'observacoes', d.observacoes || '', { cls: 'c12', rows: 2 })}
      </div>
      ${podeEfetivar ? `<label class="check" style="margin-top:6px"><input type="checkbox" name="efetivar" ${efetivar ? 'checked' : ''}> ${ehVenda ? 'Cancelar a venda no sistema' : `Desfazer a ${nomeOp} no sistema (devolver o veículo)`}</label><p class="hint" style="margin-top:4px">${esc(explica)} Sem marcar, só o contrato de distrato é gerado.</p>`
        : !ed && !gestor() ? '<p class="hint">Só o contrato é gerado. Para desfazer a operação no sistema, peça a um gerente.</p>' : ''}
      ${ed && d.efetivado ? `<div class="alert info" style="margin-top:10px">Este distrato já ${ehVenda ? 'cancelou a venda' : 'devolveu o veículo'}. Editar muda só os dados e o texto do contrato.</div>` : ''}`,
    actions: ed && gestor() ? '<button type="button" class="btn danger" data-del style="margin-right:auto">Excluir</button>' : '',
    onOpen: (dlg, close) => {
      const b = dlg.querySelector('[data-del]');
      if (b) b.onclick = async () => {
        if (!confirm('Excluir este distrato? O contrato gerado continua em Documentos.')) return;
        try { await del(`/distratos/${d.id}`); toast('Distrato excluído.'); close(); onDone && onDone(); } catch (e) { fail(e); }
      };
    },
    onSubmit: async (f) => {
      if (ed) {
        await put(`/distratos/${d.id}`, f);
        toast('Distrato salvo e contrato atualizado.'); onDone && onDone(); return;
      }
      if (f.efetivar && !confirm(ehVenda ? 'Confirmar o cancelamento da venda?' : `Confirmar a devolução do veículo? Ele sai do estoque e a compra é cancelada no financeiro.`)) return false;
      const r = await post('/distratos', { ...f, veiculo_id: v.id, venda_id: ehVenda && venda ? venda.id : null });
      toast(f.efetivar ? (ehVenda ? 'Venda cancelada e distrato gerado.' : 'Veículo devolvido e distrato gerado.') : 'Distrato gerado.');
      if (r.documento_id) location.hash = `#/documento/${r.documento_id}`; else onDone && onDone();
    },
  });
}

// ------------------------------------------------------------------ lista de distratos
const filtro = { tipo: '', de: '', ate: '' };
export async function list(view, { params = {} } = {}) {
  setCrumbs('Distratos');
  const veic = params.veiculo || '';
  let veiculo = null;
  if (veic) { try { veiculo = await get('/veiculos/' + veic); } catch (e) { /* veículo removido */ } }
  view.innerHTML = `<div class="ph"><div><p class="eyebrow">DOCUMENTOS</p><h1>Distratos</h1><p>Vendas, compras e consignações desfeitas, com o contrato de distrato de cada uma.</p></div></div>
    ${veiculo ? `<div class="alert info" style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">Mostrando só: <strong>${esc(vdesc(veiculo))}${veiculo.placa ? ' · ' + esc(veiculo.placa) : ''}</strong><span><a class="linkbtn" href="#/veiculo/${veiculo.id}">Abrir veículo</a> · <a class="linkbtn" href="#/distratos">Ver todos</a></span></div>` : ''}
    <div class="filters">
      <label>Tipo<select id="f-tipo"><option value="">Todos</option>${Object.entries(TIPOS_DISTRATO).filter(([k]) => k === 'venda' || can('custos')).map(([k, l]) => `<option value="${k}" ${filtro.tipo === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>De<input type="date" id="f-de" value="${filtro.de}"></label><label>Até<input type="date" id="f-ate" value="${filtro.ate}"></label>
    </div>
    <p class="hint" style="margin:-4px 0 12px">Para criar um distrato, abra o veículo, aba <strong>Entrada</strong> (compra ou consignação) ou a venda.</p>
    <div id="lst"><div class="empty">Carregando…</div></div>`;
  const load = async () => {
    const q = new URLSearchParams({ ...(filtro.tipo ? { tipo: filtro.tipo } : {}), ...(filtro.de ? { de: filtro.de } : {}), ...(filtro.ate ? { ate: filtro.ate } : {}), ...(veic ? { veiculo_id: veic } : {}) });
    const rows = await get('/distratos?' + q);
    const box = view.querySelector('#lst');
    box.innerHTML = table([
      { label: 'Data', html: (d) => `${dt(d.data)}${d.hora ? `<div class="t2">${esc(d.hora)}</div>` : ''}` },
      { label: 'Veículo', html: (d) => (d.veiculo_id ? `<a class="linkbtn" href="#/veiculo/${d.veiculo_id}">${esc(d.veiculo || '–')}</a><div class="t2">${esc(d.placa || '')}</div>` : '–') },
      { label: 'Cliente / dono', html: (d) => esc(d.pessoa_nome || '–') },
      { label: 'Tipo', html: (d) => esc(TIPOS_DISTRATO[d.tipo] || d.tipo) },
      { label: 'Situação', html: (d) => (d.efetivado ? pill(d.tipo === 'venda' ? 'Venda cancelada' : 'Veículo devolvido', 'bad') : pill('Só contrato')) + (d.assinado_em ? ' ' + pill('Assinado', 'ok') : '') },
      { label: 'A restituir', num: true, html: (d) => brl(d.valor_devolver) },
      { label: '', cls: 'nowrap right', html: (d) => `${d.documento_id ? `<a class="btn sm" href="/api/documentos/${d.documento_id}/pdf?download=1">${icon('pdf')}Baixar</a> ` : ''}<button class="btn sm ghost" data-ed="${d.id}">Editar</button>` },
    ], rows, { empty: 'Nenhum distrato encontrado.' });
    box.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = async () => {
      try {
        const d = await get('/distratos/' + b.dataset.ed);
        const v = d.veiculo_id ? await get('/veiculos/' + d.veiculo_id) : { marca: 'Veículo removido' };
        distratoForm({ veiculo: v, distrato: d, onDone: load });
      } catch (e) { fail(e); }
    }));
  };
  const on = (id, k) => { view.querySelector(id).onchange = (e) => { filtro[k] = e.target.value; load().catch(fail); }; };
  on('#f-tipo', 'tipo'); on('#f-de', 'de'); on('#f-ate', 'ate');
  load().catch(fail);
}
