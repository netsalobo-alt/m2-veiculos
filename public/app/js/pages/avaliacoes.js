// Avaliação de veículos: lista, nova avaliação (pela placa) e a ficha completa
// (cliente e veículo → vistoria com custos → precificação → resultado → estoque)
import { api, get, post, put, del, esc, brl, dt, today, modal, field, moneyField, selectField, areaField, table, pill, icon, toast, fail, confirmDlg,
  moneyInput, parseMoney, pessoaPicker, CATEG, state } from '../core.js';
import { setCrumbs } from '../main.js';

const STATUS = { avaliacao: ['Em avaliação', 'info'], precificacao: ['Em precificação', 'warn'], concluida: ['Concluída', 'ok'] };
const RESULT = { comprado: ['Comprado', 'ok'], troca: ['Entrou na troca', 'ok'], nao_fechou: ['Não fechou', 'bad'] };
const MOTIVOS = ['Preço: cliente quer mais', 'Cliente desistiu de vender', 'Vendeu para outro', 'Restrição ou documentação', 'Estado do veículo', 'Não tem perfil para a loja', 'Outro'];
const COMBUST = ['Flex', 'Gasolina', 'Etanol', 'Diesel', 'Híbrido', 'Elétrico', 'GNV'];
const CAMBIOS = ['Manual', 'Automático', 'CVT', 'Automatizado'];

// vistoria muda conforme o tipo de veículo
const CHECK = {
  carro: ['Motor', 'Câmbio e embreagem', 'Freios', 'Suspensão', 'Direção', 'Ar-condicionado', 'Parte elétrica', 'Faróis e lanternas', 'Pneus dianteiros', 'Pneus traseiros', 'Estepe', 'Rodas', 'Lataria', 'Pintura', 'Vidros', 'Interior e bancos'],
  moto: ['Motor', 'Embreagem e câmbio', 'Freios', 'Suspensão dianteira', 'Suspensão traseira', 'Relação (corrente, coroa e pinhão)', 'Pneu dianteiro', 'Pneu traseiro', 'Rodas', 'Escapamento', 'Parte elétrica e painel', 'Carenagens', 'Pintura', 'Banco'],
  bike: ['Bateria', 'Motor', 'Controlador', 'Display e painel', 'Freios', 'Pneus', 'Rodas', 'Quadro', 'Suspensão', 'Luzes e buzina', 'Carregador', 'Banco'],
};
const AVARIAS = {
  carro: ['Capô', 'Teto', 'Tampa traseira', 'Para-choque dianteiro', 'Para-choque traseiro', 'Para-lama dianteiro esq.', 'Para-lama dianteiro dir.', 'Lateral traseira esq.', 'Lateral traseira dir.',
    'Porta dianteira esq.', 'Porta dianteira dir.', 'Porta traseira esq.', 'Porta traseira dir.', 'Para-brisa', 'Vidro traseiro', 'Farol esq.', 'Farol dir.', 'Lanterna esq.', 'Lanterna dir.', 'Grade', 'Retrovisores', 'Rodas'],
  moto: ['Tanque', 'Carenagem esq.', 'Carenagem dir.', 'Para-lama dianteiro', 'Para-lama traseiro', 'Farol', 'Lanterna', 'Retrovisores', 'Guidão', 'Manetes', 'Escapamento', 'Banco', 'Rodas'],
  bike: ['Quadro', 'Para-lamas', 'Farol', 'Lanterna', 'Guidão', 'Banco', 'Rodas', 'Bagageiro', 'Bateria (carcaça)'],
};
const ACESS = {
  carro: ['Chave reserva', 'Manual do proprietário', 'Manual de revisões', 'Macaco', 'Chave de rodas', 'Triângulo', 'Estepe', 'Tapetes'],
  moto: ['Chave reserva', 'Manual do proprietário', 'Manual de revisões', 'Kit de ferramentas'],
  bike: ['Chave reserva', 'Carregador', 'Manual do proprietário'],
};
const DEBITOS = [['ipva', 'IPVA em atraso'], ['multas', 'Multas'], ['licenciamento', 'Licenciamento'], ['outros', 'Outros débitos']];

const nomeVeic = (a) => [a.marca, a.modelo, a.versao].filter(Boolean).join(' ') || 'Veículo não informado';
const anoVeic = (a) => [a.ano_fab, a.ano_mod].filter(Boolean).join('/');
const pctTxt = (v) => `${Math.round(v)}%`;
const situacao = (a) => (a.status === 'concluida' && a.resultado ? pill(...RESULT[a.resultado]) : pill(...(STATUS[a.status] || ['—', ''])));
const wa = (t) => { const s = String(t || '').replace(/\D/g, ''); return s ? `https://wa.me/${s.length <= 11 ? '55' + s : s}` : null; };

// ------------------------------------------------------------------ lista
const lf = { st: 'aberta', q: '' };
export async function list(view) {
  setCrumbs('Comercial', 'Avaliações');
  view.innerHTML = `<div class="ph"><div><p class="eyebrow">COMERCIAL</p><h1>Avaliações</h1><p>Usados oferecidos para compra ou troca: vistoria, preço e resultado.</p></div>
    <div class="acts"><button class="btn" id="nova">${icon('plus')}Nova avaliação</button></div></div>
    <div id="kpis" class="av-kpis"></div>
    <div class="fx-bar"><div class="seg" role="group" aria-label="Situação" id="sts"></div>
      <input type="search" id="q" placeholder="Veículo, placa ou cliente" value="${esc(lf.q)}" aria-label="Buscar" class="av-busca"></div>
    <div id="lst"></div>`;
  const all = await get('/avaliacoes');
  const mes = today().slice(0, 7);
  const abertas = all.filter((a) => a.status !== 'concluida');
  const concl = all.filter((a) => a.status === 'concluida' && (a.data || '').slice(0, 7) === mes);
  const fechou = concl.filter((a) => a.resultado === 'comprado' || a.resultado === 'troca');
  const comFipe = all.filter((a) => a.valor_final > 0 && a.fipe_valor > 0);
  const mediaFipe = comFipe.length ? comFipe.reduce((s, a) => s + a.valor_final / a.fipe_valor, 0) / comFipe.length * 100 : null;
  view.querySelector('#kpis').innerHTML = [
    ['Em aberto', abertas.length, `${abertas.filter((a) => a.status === 'precificacao').length} em precificação`],
    ['Concluídas no mês', concl.length, `${fechou.length} viraram negócio`],
    ['Taxa de fechamento', concl.length ? pctTxt((fechou.length / concl.length) * 100) : '—', 'comprado ou troca, no mês'],
    ['Avaliação média', mediaFipe ? pctTxt(mediaFipe) + ' da FIPE' : '—', `${comFipe.length} avaliação(ões) com FIPE`],
  ].map(([k, v, s]) => `<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${esc(s)}</div></div>`).join('');
  const FILTROS = [['aberta', 'Em aberto'], ['avaliacao', 'Em avaliação'], ['precificacao', 'Em precificação'], ['fechou', 'Fechadas'], ['nao_fechou', 'Não fechou'], ['todas', 'Todas']];
  const filtra = (a) => (lf.st === 'aberta' ? a.status !== 'concluida' : lf.st === 'todas' ? true : lf.st === 'fechou' ? ['comprado', 'troca'].includes(a.resultado)
    : lf.st === 'nao_fechou' ? a.resultado === 'nao_fechou' : a.status === lf.st);
  const busca = (a) => !lf.q || `${nomeVeic(a)} ${a.placa || ''} ${a.cliente || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(lf.q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  const render = () => {
    view.querySelector('#sts').innerHTML = FILTROS.map(([k, l]) => `<button type="button" data-st="${k}" aria-pressed="${lf.st === k}">${l}</button>`).join('');
    view.querySelectorAll('[data-st]').forEach((b) => (b.onclick = () => { lf.st = b.dataset.st; render(); }));
    const rows = all.filter(filtra).filter(busca);
    view.querySelector('#lst').innerHTML = table([
      { label: 'Data', html: (a) => `${dt(a.data)}<div class="t2">nº ${a.id}</div>` },
      { label: 'Veículo', html: (a) => `<div class="t1">${esc(nomeVeic(a))}</div><div class="t2">${esc([anoVeic(a), a.placa, a.km != null ? Number(a.km).toLocaleString('pt-BR') + ' km' : ''].filter(Boolean).join(' · '))}${a.fotos ? ` · ${a.fotos} foto(s)` : ''}</div>` },
      { label: 'Cliente', html: (a) => `<div class="t1">${esc(a.cliente || '—')}</div><div class="t2">${a.finalidade === 'troca' ? 'Troca' : 'Venda para a loja'}${a.lead_id ? ' · veio do site' : ''}</div>` },
      { label: 'Cliente pede', num: true, html: (a) => (a.expectativa ? brl(a.expectativa) : '<span class="muted">—</span>') },
      { label: 'Avaliação', num: true, html: (a) => (a.valor_final ? `<strong>${brl(a.valor_final)}</strong>` : a.valor_sugerido ? `<span class="muted">sug. ${brl(a.valor_sugerido)}</span>` : '<span class="muted">—</span>')
        + (a.valor_final && a.fipe_valor ? `<div class="t2">${pctTxt((a.valor_final / a.fipe_valor) * 100)} da FIPE</div>` : '') },
      { label: 'Situação', html: (a) => `${situacao(a)}${a.resultado === 'nao_fechou' && a.motivo ? `<div class="t2">${esc(a.motivo)}</div>` : ''}` },
      { label: 'Consultor', html: (a) => esc(a.consultor_nome || '—') },
      { label: '', cls: 'right', html: (a) => `<a class="btn sm ghost" href="#/avaliacao/${a.id}">Abrir</a>` },
    ], rows, { empty: all.length ? 'Nenhuma avaliação com este filtro.' : 'Nenhuma avaliação ainda. Clique em Nova avaliação.' });
    view.querySelectorAll('#lst tbody tr').forEach((tr, i) => { if (rows[i]) { tr.style.cursor = 'pointer'; tr.onclick = (e) => { if (!e.target.closest('a,button')) location.hash = `#/avaliacao/${rows[i].id}`; }; } });
  };
  let t;
  view.querySelector('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { lf.q = e.target.value.trim(); render(); }, 200); };
  view.querySelector('#nova').onclick = () => novaAvaliacao().catch(fail);
  render();
}

// ------------------------------------------------------------------ nova avaliação (rápida): placa, cliente, finalidade
export async function novaAvaliacao(pre = {}) {
  modal({
    title: 'Nova avaliação', size: 'wide', submitLabel: 'Começar avaliação',
    body: `<div class="form-grid">
      ${field('Placa', 'placa', pre.placa || '', { cls: 'c4', attrs: 'placeholder="ABC1D23" autocomplete="off" style="text-transform:uppercase"' })}
      <div class="c4" style="display:flex;align-items:end"><button type="button" class="btn ghost full" data-placa style="margin:0;min-height:46px">${icon('refresh')}Buscar placa (FIPE)</button></div>
      ${selectField('Tipo', 'categoria', CATEG, pre.categoria || 'carro', { cls: 'c4' })}
      <div class="c12" data-placa-res></div>
      ${field('Marca', 'marca', pre.marca || '', { cls: 'c4' })}${field('Modelo', 'modelo', pre.modelo || '', { cls: 'c4' })}${field('Versão', 'versao', pre.versao || '', { cls: 'c4' })}
      ${field('Ano fab.', 'ano_fab', '', { type: 'number', cls: 'c3' })}${field('Ano modelo', 'ano_mod', '', { type: 'number', cls: 'c3' })}
      ${field('Cor', 'cor', '', { cls: 'c3' })}${field('KM', 'km', '', { type: 'number', cls: 'c3' })}
      <div class="c12" id="na-cli"></div>
      <div class="c12" data-cli-avulso><div class="form-grid">${field('Ou só o nome do cliente', 'cliente_nome', pre.cliente_nome || '', { cls: 'c6' })}${field('Telefone / WhatsApp', 'cliente_tel', pre.cliente_tel || '', { cls: 'c6' })}</div></div>
      ${selectField('Finalidade', 'finalidade', { compra: 'Venda para a loja', troca: 'Parte do pagamento (troca)' }, 'compra', { cls: 'c6' })}
      ${moneyField('Quanto o cliente quer', 'expectativa', '', { cls: 'c6' })}
      <input type="hidden" name="combustivel"><input type="hidden" name="fipe_valor"><input type="hidden" name="fipe_codigo"><input type="hidden" name="fipe_ref">
    </div>`,
    onOpen: (d) => {
      pessoaPicker(d.querySelector('#na-cli'), { name: 'pessoa_id', value: pre.pessoa_id || null, label: 'Cliente cadastrado (opcional)', required: false })
        .then(() => { const h = d.querySelector('[name=pessoa_id]'); const sync = () => { d.querySelector('[data-cli-avulso]').hidden = !!h.value; }; new MutationObserver(sync).observe(h, { attributes: true }); d.querySelector('#na-cli').addEventListener('click', () => setTimeout(sync, 0)); sync(); });
      wirePlaca(d);
    },
    onSubmit: async (b) => {
      if (!b.pessoa_id && !b.cliente_nome) throw new Error('Escolha o cliente ou digite o nome dele.');
      if (!b.marca && !b.modelo && !b.placa) throw new Error('Informe a placa ou o veículo.');
      const r = await post('/avaliacoes', { ...b, lead_id: pre.lead_id || null, status: 'avaliacao' });
      location.hash = `#/avaliacao/${r.id}`;
    },
  });
}

// consulta por placa: preenche o veículo e oferece o preço FIPE das versões
function wirePlaca(root) {
  const btn = root.querySelector('[data-placa]'), inp = root.querySelector('[name=placa]'), out = root.querySelector('[data-placa-res]');
  const set = (k, v) => { const e = root.querySelector(`[name=${k}]`); if (e && v != null && v !== '') { if (e.tagName === 'SELECT' && ![...e.options].some((o) => o.value === String(v))) return; e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); } };
  const buscar = async () => {
    const placa = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!placa) { toast('Digite a placa.'); inp.focus(); return; }
    btn.disabled = true; const lb = btn.innerHTML; btn.textContent = 'Consultando…';
    try {
      const r = await get('/fipe/placa/' + placa);
      inp.value = r.placa || placa;
      ['categoria', 'marca', 'modelo', 'versao', 'ano_fab', 'ano_mod', 'cor', 'combustivel'].forEach((k) => set(k, r[k]));
      const fp = r.fipe || [];
      out.innerHTML = `<div class="av-fipe"><strong>${esc(`${r.marca} ${r.modelo} ${r.versao}`.trim())}</strong> · ${esc(String(r.ano_mod || ''))}${r.municipio ? ' · ' + esc(r.municipio) : ''}
        ${fp.length ? `<p class="t2" style="margin:8px 0 4px">Valor FIPE: escolha a versão</p>${fp.map((p, i) => `<label class="check"><input type="radio" name="_fp" value="${i}" ${fp.length === 1 ? 'checked' : ''}> <span>${esc(p.modelo)} <span class="muted">· ${esc(p.codigo)}</span> · <strong>${brl(p.valor)}</strong></span></label>`).join('')}` : '<p class="t2" style="margin:6px 0 0">A consulta não trouxe preço FIPE. Você pode digitar na precificação.</p>'}</div>`;
      const pick = () => { const s = out.querySelector('[name=_fp]:checked'); const p = s ? fp[Number(s.value)] : null; set('fipe_valor', p ? p.valor : ''); set('fipe_codigo', p ? p.codigo : ''); if (p) set('fipe_ref', new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })); };
      out.querySelectorAll('[name=_fp]').forEach((x) => (x.onchange = pick)); pick();
    } catch (e) { fail(e); }
    btn.disabled = false; btn.innerHTML = lb;
  };
  btn.onclick = buscar;
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } });
}

// ------------------------------------------------------------------ ficha da avaliação
export async function detail(view, { id }) {
  const [a, vend] = await Promise.all([get('/avaliacoes/' + id), get('/usuarios/vendedores').catch(() => [])]);
  setCrumbs('Avaliações', `Avaliação nº ${a.id}`);
  const d = a.dados || {};
  // campos vazios vêm como null: no formulário viram texto vazio
  const prop0 = a.proprietario == null ? 1 : a.proprietario, margem0 = a.margem_pct == null ? 15 : a.margem_pct;
  Object.keys(a).forEach((k) => { if (a[k] === null) a[k] = ''; });
  d.checklist = d.checklist || {}; d.avarias = d.avarias || {}; d.acessorios = d.acessorios || {}; d.perguntas = d.perguntas || {}; d.debitos = d.debitos || {};
  const cat = () => view.querySelector('[name=categoria]').value || 'carro';
  const users = [['', '—'], ...vend.map((u) => [u.id, u.nome])];
  const sn = (name, val) => `<div class="seg av-sn" role="group">${[['sim', 'Sim'], ['nao', 'Não']].map(([k, l]) => `<button type="button" data-sn="${name}" data-v="${k}" aria-pressed="${val === k}">${l}</button>`).join('')}</div>`;

  view.innerHTML = `<div class="ph"><div><p class="eyebrow"><a href="#/avaliacoes">AVALIAÇÕES</a> · Nº ${a.id}</p><h1>${esc(nomeVeic(a))}</h1>
      <p>${esc([anoVeic(a), a.placa, a.pessoa_nome || a.cliente_nome].filter(Boolean).join(' · '))}</p></div>
    <div class="acts">
      <div class="menu-wrap"><button type="button" class="btn ghost" id="laudo-btn" aria-haspopup="true" aria-expanded="false">${icon('pdf')}Laudo ▾</button>
        <div class="menu-pop" id="laudo-menu" hidden role="menu">
          <a role="menuitem" href="/api/avaliacoes/${a.id}/laudo" target="_blank" rel="noopener"><strong>Laudo da vistoria</strong><span>Sem valores, para o cliente conferir</span></a>
          <a role="menuitem" href="/api/avaliacoes/${a.id}/laudo?valor=1" target="_blank" rel="noopener"><strong>Laudo com a proposta</strong><span>Inclui o valor final da avaliação</span></a>
        </div></div>
      <a class="btn ghost" id="wa" target="_blank" rel="noopener" hidden>${icon('lead')}Enviar proposta</a>
      <button class="btn ghost danger" id="rm">Excluir</button></div></div>
    <ol class="av-steps" id="steps"></ol>
    <form id="fa" novalidate class="av-grid">
      <div class="av-main">
        <section class="card av-sec"><h2>Cliente</h2><div class="form-grid">
          <div class="c6" id="av-cli"></div>
          ${field('Nome (se não for cadastrado)', 'cliente_nome', a.cliente_nome, { cls: 'c6' })}
          ${field('Telefone / WhatsApp', 'cliente_tel', a.cliente_tel, { cls: 'c4' })}${field('E-mail', 'cliente_email', a.cliente_email, { cls: 'c4', type: 'email' })}
          ${selectField('Finalidade', 'finalidade', { compra: 'Venda para a loja', troca: 'Parte do pagamento (troca)' }, a.finalidade || 'compra', { cls: 'c4' })}
          ${selectField('É o proprietário?', 'proprietario', { 1: 'Sim', 0: 'Não' }, prop0, { cls: 'c4' })}
          <span class="c8" data-prop>${field('Nome do proprietário', 'proprietario_nome', a.proprietario_nome)}</span>
          ${field('Data', 'data', a.data || today(), { type: 'date', cls: 'c4' })}
          ${selectField('Consultor', 'consultor_id', users, a.consultor_id || '', { cls: 'c4' })}${selectField('Avaliador', 'avaliador_id', users, a.avaliador_id || '', { cls: 'c4' })}
        </div></section>

        <section class="card av-sec"><h2>Veículo</h2><div class="form-grid">
          ${field('Placa', 'placa', a.placa, { cls: 'c3', attrs: 'style="text-transform:uppercase" autocomplete="off"' })}
          <div class="c3" style="display:flex;align-items:end"><button type="button" class="btn ghost full" data-placa style="margin:0;min-height:46px">${icon('refresh')}Buscar placa</button></div>
          ${selectField('Tipo', 'categoria', CATEG, a.categoria || 'carro', { cls: 'c3' })}
          ${field('KM', 'km', a.km ?? '', { type: 'number', cls: 'c3' })}
          <div class="c12" data-placa-res></div>
          ${field('Marca', 'marca', a.marca, { cls: 'c4' })}${field('Modelo', 'modelo', a.modelo, { cls: 'c4' })}${field('Versão', 'versao', a.versao, { cls: 'c4' })}
          ${field('Ano fab.', 'ano_fab', a.ano_fab ?? '', { type: 'number', cls: 'c3' })}${field('Ano modelo', 'ano_mod', a.ano_mod ?? '', { type: 'number', cls: 'c3' })}
          ${field('Cor', 'cor', a.cor, { cls: 'c3' })}${selectField('Combustível', 'combustivel', ['', ...COMBUST], a.combustivel || '', { cls: 'c3' })}
          ${selectField('Câmbio', 'cambio', ['', ...CAMBIOS], a.cambio || '', { cls: 'c3' })}${selectField('Portas', 'portas', ['', 2, 3, 4, 5], a.portas || '', { cls: 'c3' })}
          ${field('Motor', 'motor', a.motor, { cls: 'c3', attrs: 'placeholder="1.0, 2.0 turbo…"' })}${field('Renavam', 'renavam', a.renavam, { cls: 'c3' })}
          ${field('Chassi', 'chassi', a.chassi, { cls: 'c6', attrs: 'style="text-transform:uppercase"' })}
          ${field('Opcionais', '_opcionais', d.opcionais || '', { cls: 'c6', attrs: 'placeholder="Ar, direção, multimídia, couro…"' })}
        </div></section>

        <section class="card av-sec"><h2>Vistoria</h2>
          <div class="av-perg">
            <div><span>Tem restrição (alienação, bloqueio)?</span>${sn('restricoes', d.perguntas.restricoes)}</div>
            <div><span>Já foi batido?</span>${sn('batido', d.perguntas.batido)}</div>
            <div><span>Cheiro de cigarro ou animal?</span>${sn('cheiro', d.perguntas.cheiro)}</div>
            <div><span>Número do chassi</span><div class="seg av-sn" role="group">${[['ok', 'OK'], ['remarcado', 'Remarcado'], ['remarcar', 'Precisa remarcar']].map(([k, l]) => `<button type="button" data-sn="chassi" data-v="${k}" aria-pressed="${d.perguntas.chassi === k}">${l}</button>`).join('')}</div></div>
          </div>
          <label data-restr ${d.perguntas.restricoes === 'sim' ? '' : 'hidden'}>Qual restrição?<input name="_restricoes_det" value="${esc(d.perguntas.restricoes_det || '')}" placeholder="Ex.: alienado ao banco X, saldo R$ 12.000"></label>
          <div class="av-sub"><h3>Estado geral</h3><span class="t2">Regular ou ruim? Informe quanto vai custar para deixar pronto: entra na conta da oferta.</span><button type="button" class="btn ghost sm" id="todos-bom">Marcar o restante como bom</button></div>
          <div id="chk" class="av-chk"></div>
          <div class="av-sub"><h3>Avarias</h3><span class="t2">Toque nas peças com amassado, risco ou quebra.</span></div>
          <div id="avs" class="av-chips"></div><div id="avs-det" class="av-chk"></div>
          <div class="av-sub"><h3>Acessórios</h3><span class="t2">Marque o que o veículo tem.</span></div>
          <div id="acs" class="av-chips"></div>
          ${areaField('Observações da vistoria', '_obs_avaliacao', d.obs_avaliacao || '', { rows: 3 })}
        </section>

        <section class="card av-sec"><h2>Fotos <span class="t2" id="nfotos"></span></h2>
          <div class="av-fotos" id="fotos"></div>
          <label class="btn ghost" style="margin:10px 0 0;cursor:pointer">${icon('plus')}Adicionar fotos<input type="file" id="fup" hidden multiple accept="image/*" capture="environment"></label>
        </section>

        <section class="card av-sec"><h2>Precificação</h2>
          <div class="av-sub"><h3>Débitos do veículo</h3><span class="t2">O que a loja vai ter que quitar.</span></div>
          <div class="form-grid">${DEBITOS.map(([k, l]) => moneyField(l, '_deb_' + k, d.debitos[k] || '', { cls: 'c3' })).join('')}</div>
          <div class="av-sub"><h3>Referências de preço</h3><span class="t2">Quanto o carro vale para vender.</span></div>
          <div class="form-grid">
            ${moneyField('Tabela FIPE', 'fipe_valor', a.fipe_valor || '', { cls: 'c3', hint: a.fipe_codigo ? `${esc(a.fipe_codigo)}${a.fipe_ref ? ' · ' + esc(a.fipe_ref) : ''}` : '' })}
            ${moneyField('Webmotors', 'ref_webmotors', a.ref_webmotors || '', { cls: 'c3' })}${moneyField('OLX', 'ref_olx', a.ref_olx || '', { cls: 'c3' })}${moneyField('Outra referência', 'ref_outro', a.ref_outro || '', { cls: 'c3' })}
            ${moneyField('Preço de venda previsto', 'preco_venda_prev', a.preco_venda_prev || '', { cls: 'c4', hint: '<span data-pv-hint></span>' })}
            ${field('Margem desejada (%)', 'margem_pct', margem0, { type: 'number', cls: 'c4', attrs: 'min="0" max="80" step="0.5"' })}
            ${moneyField('Quanto o cliente quer', 'expectativa', a.expectativa || '', { cls: 'c4' })}
          </div>
          <div class="av-calc" id="calc"></div>
          <div class="form-grid">
            ${moneyField('Valor final da avaliação', 'valor_final', a.valor_final || '', { cls: 'c6', hint: '<button type="button" class="linkbtn" id="usar-sug">Usar o valor sugerido</button>' })}
            ${field('Observações da precificação', '_obs_preco', d.obs_preco || '', { cls: 'c6' })}
          </div>
        </section>

        <section class="card av-sec" id="res-sec"><h2>Resultado</h2>
          <p class="t2" id="res-hint" style="margin-top:0"></p>
          <div class="seg av-res" role="group" id="res">${Object.entries(RESULT).map(([k, [l]]) => `<button type="button" data-res="${k}" aria-pressed="${a.resultado === k}">${l}</button>`).join('')}</div>
          <label data-motivo hidden>Por que não fechou?<select name="motivo"><option value="">Escolha…</option>${MOTIVOS.map((m) => `<option ${a.motivo === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
          <div id="res-acao"></div>
        </section>
      </div>

      <aside class="av-side"><div class="card av-resumo" id="resumo"></div></aside>
      <div class="savebar"><span class="t2" id="sujo"></span><button class="btn" type="submit">Salvar</button></div>
    </form>`;

  const f = view.querySelector('#fa');
  const q = (s) => f.querySelector(s);
  let status = a.status, resultado = a.resultado || '';

  // cliente
  await pessoaPicker(view.querySelector('#av-cli'), { name: 'pessoa_id', value: a.pessoa_id, label: 'Cliente cadastrado', required: false });
  const prop = () => { view.querySelector('[data-prop]').hidden = q('[name=proprietario]').value === '1'; };
  q('[name=proprietario]').onchange = prop; prop();
  wirePlaca(f);

  // vistoria
  const renderChk = () => {
    const itens = CHECK[cat()] || CHECK.carro;
    view.querySelector('#chk').innerHTML = itens.map((it) => {
      const x = d.checklist[it] || {};
      return `<div class="av-it" data-it="${esc(it)}"><span class="av-it-n">${esc(it)}</span>
        <div class="seg av-est" role="group" aria-label="${esc(it)}">${[['bom', 'Bom'], ['regular', 'Regular'], ['ruim', 'Ruim']].map(([k, l]) => `<button type="button" data-est="${k}" class="e-${k}" aria-pressed="${x.estado === k}">${l}</button>`).join('')}</div>
        <div class="av-it-x" ${x.estado === 'regular' || x.estado === 'ruim' ? '' : 'hidden'}><input class="money" data-custo inputmode="decimal" placeholder="Custo para arrumar" value="${x.custo ? moneyInput(x.custo) : ''}" aria-label="Custo">
          <input data-obs placeholder="O que tem?" value="${esc(x.obs || '')}" aria-label="Observação"></div></div>`;
    }).join('');
    view.querySelectorAll('#chk [data-it]').forEach((row) => {
      const it = row.dataset.it;
      row.querySelectorAll('[data-est]').forEach((b) => (b.onclick = () => {
        const x = d.checklist[it] = d.checklist[it] || {};
        x.estado = x.estado === b.dataset.est ? '' : b.dataset.est;
        if (x.estado === 'bom' || !x.estado) { x.custo = 0; }
        renderChk(); recalc(); sujo();
      }));
      const c = row.querySelector('[data-custo]'), o = row.querySelector('[data-obs]');
      c.oninput = () => { (d.checklist[it] = d.checklist[it] || {}).custo = parseMoney(c.value); recalc(); sujo(); };
      o.oninput = () => { (d.checklist[it] = d.checklist[it] || {}).obs = o.value; sujo(); };
    });
  };
  const renderAv = () => {
    const pecas = AVARIAS[cat()] || AVARIAS.carro;
    const extras = Object.keys(d.avarias).filter((k) => !pecas.includes(k));
    view.querySelector('#avs').innerHTML = [...pecas, ...extras].map((p) => `<button type="button" class="chip" data-av="${esc(p)}" aria-pressed="${!!d.avarias[p]}">${esc(p)}</button>`).join('')
      + '<button type="button" class="chip ghost" data-av-novo>+ Outra peça</button>';
    view.querySelector('#avs-det').innerHTML = Object.entries(d.avarias).map(([p, x]) => `<div class="av-it" data-avd="${esc(p)}"><span class="av-it-n">${esc(p)}</span>
      <div class="av-it-x"><input class="money" data-custo inputmode="decimal" placeholder="Custo para arrumar" value="${x.custo ? moneyInput(x.custo) : ''}" aria-label="Custo"><input data-obs placeholder="Amassado, risco, quebrado…" value="${esc(x.obs || '')}" aria-label="Observação"></div></div>`).join('');
    view.querySelectorAll('[data-av]').forEach((b) => (b.onclick = () => { const p = b.dataset.av; if (d.avarias[p]) delete d.avarias[p]; else d.avarias[p] = { custo: 0, obs: '' }; renderAv(); recalc(); sujo(); }));
    view.querySelector('[data-av-novo]').onclick = () => { const p = prompt('Qual peça?'); if (p && p.trim()) { d.avarias[p.trim()] = { custo: 0, obs: '' }; renderAv(); sujo(); } };
    view.querySelectorAll('[data-avd]').forEach((row) => {
      const p = row.dataset.avd, c = row.querySelector('[data-custo]'), o = row.querySelector('[data-obs]');
      c.oninput = () => { d.avarias[p].custo = parseMoney(c.value); recalc(); sujo(); };
      o.oninput = () => { d.avarias[p].obs = o.value; sujo(); };
    });
  };
  const renderAc = () => {
    const lista = ACESS[cat()] || ACESS.carro;
    view.querySelector('#acs').innerHTML = lista.map((p) => `<button type="button" class="chip" data-ac="${esc(p)}" aria-pressed="${!!d.acessorios[p]}">${esc(p)}</button>`).join('');
    view.querySelectorAll('[data-ac]').forEach((b) => (b.onclick = () => { const p = b.dataset.ac; d.acessorios[p] = !d.acessorios[p]; b.setAttribute('aria-pressed', String(d.acessorios[p])); sujo(); }));
  };
  view.querySelector('#todos-bom').onclick = () => { (CHECK[cat()] || CHECK.carro).forEach((it) => { if (!d.checklist[it] || !d.checklist[it].estado) d.checklist[it] = { estado: 'bom', custo: 0 }; }); renderChk(); recalc(); sujo(); };
  f.querySelectorAll('[data-sn]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.sn; d.perguntas[k] = d.perguntas[k] === b.dataset.v ? '' : b.dataset.v;
    f.querySelectorAll(`[data-sn=${k}]`).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === d.perguntas[k])));
    view.querySelector('[data-restr]').hidden = d.perguntas.restricoes !== 'sim'; sujo();
  }));
  q('[name=categoria]').addEventListener('change', () => { renderChk(); renderAv(); renderAc(); recalc(); });

  // fotos
  const renderFotos = (fotos) => {
    view.querySelector('#nfotos').textContent = fotos.length ? `· ${fotos.length}` : '';
    view.querySelector('#fotos').innerHTML = fotos.length ? fotos.map((x) => `<figure data-fid="${x.id}"><a href="/api/avaliacoes/fotos/${x.id}" target="_blank" rel="noopener"><img src="/api/avaliacoes/fotos/${x.id}" alt="${esc(x.legenda || 'Foto da avaliação')}" loading="lazy"></a>
      <button type="button" class="av-foto-rm" aria-label="Excluir foto">×</button></figure>`).join('') : '<p class="t2" style="margin:0">Fotos da frente, traseira, laterais, painel (km), interior, pneus e avarias.</p>';
    view.querySelectorAll('[data-fid] .av-foto-rm').forEach((b) => (b.onclick = async () => {
      if (!(await confirmDlg('Excluir esta foto?', 'Excluir'))) return;
      await del('/avaliacoes/fotos/' + b.closest('[data-fid]').dataset.fid); renderFotos((await get('/avaliacoes/' + a.id)).fotos);
    }));
  };
  renderFotos(a.fotos || []);
  view.querySelector('#fup').onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    const fd = new FormData(); files.forEach((x) => fd.append('fotos', x));
    toast(`Enviando ${files.length} foto(s)…`);
    try { await api(`/avaliacoes/${a.id}/fotos`, { method: 'POST', body: fd }); renderFotos((await get('/avaliacoes/' + a.id)).fotos); } catch (err) { fail(err); }
  };

  // conta da oferta (igual à do servidor) e o resumo lateral
  let calcAtual = {};
  const recalc = () => {
    const m = (n) => parseMoney(q(`[name=${n}]`).value);
    const gastos = Object.values(d.checklist).reduce((s, x) => s + (Number(x && x.custo) || 0), 0) + Object.values(d.avarias).reduce((s, x) => s + (Number(x && x.custo) || 0), 0);
    const debitos = DEBITOS.reduce((s, [k]) => s + m('_deb_' + k), 0);
    const refs = ['ref_webmotors', 'ref_olx', 'ref_outro'].map(m).filter((v) => v > 0);
    const mercado = refs.length ? refs.reduce((s, v) => s + v, 0) / refs.length : 0;
    const fipe = m('fipe_valor');
    const venda = m('preco_venda_prev') || mercado || fipe;
    const margem = Number(q('[name=margem_pct]').value) || 0;
    const sug = venda > 0 ? Math.max(0, Math.floor((venda * (1 - margem / 100) - gastos - debitos) / 100) * 100) : 0;
    const final = m('valor_final'), exp = m('expectativa');
    calcAtual = { gastos, debitos, mercado, fipe, venda, margem, sug, final, exp };
    view.querySelector('[data-pv-hint]').textContent = m('preco_venda_prev') ? '' : venda ? `Usando ${mercado ? 'a média do mercado' : 'a FIPE'}: ${brl(venda)}` : '';
    view.querySelector('#calc').innerHTML = venda ? `<div class="ext">
      <div class="ext-l"><span>Preço de venda previsto</span><strong>${brl(venda)}</strong></div>
      <div class="ext-l"><span>(−) Margem da loja (${margem}%)</span><strong>${brl(venda * margem / 100)}</strong></div>
      <div class="ext-l"><span>(−) Gastos para deixar pronto</span><strong>${brl(gastos)}</strong></div>
      <div class="ext-l"><span>(−) Débitos do veículo</span><strong>${brl(debitos)}</strong></div>
      <div class="ext-l fim"><span>= Valor sugerido de compra</span><strong>${brl(sug)}</strong></div></div>`
      : '<p class="t2">Informe a FIPE, uma referência de mercado ou o preço de venda previsto para calcular a oferta.</p>';
    const lucro = final ? venda - final - gastos - debitos : 0;
    const linhas = [
      ['Cliente pede', exp ? brl(exp) : '—'],
      ['FIPE', fipe ? brl(fipe) : '—'],
      ['Média do mercado', mercado ? brl(mercado) : '—'],
      ['Gastos previstos', brl(gastos)],
      ['Débitos', brl(debitos)],
    ];
    view.querySelector('#resumo').innerHTML = `<p class="eyebrow" style="margin:0 0 10px">RESUMO</p>
      <div class="av-big"><span>Valor sugerido</span><strong>${sug ? brl(sug) : '—'}</strong>${sug && fipe ? `<em>${pctTxt((sug / fipe) * 100)} da FIPE</em>` : ''}</div>
      <div class="av-big final"><span>Valor final</span><strong>${final ? brl(final) : '—'}</strong>${final && fipe ? `<em>${pctTxt((final / fipe) * 100)} da FIPE</em>` : ''}</div>
      ${final && venda ? `<div class="av-lucro ${lucro < 0 ? 'neg' : ''}"><span>Lucro estimado na revenda</span><strong>${brl(lucro)}</strong><em>${pctTxt((lucro / venda) * 100)} do preço de venda</em></div>` : ''}
      ${exp && (final || sug) ? `<p class="av-gap ${exp > (final || sug) ? 'warn' : 'ok'}">${exp > (final || sug) ? `Cliente pede <strong>${brl(exp - (final || sug))}</strong> a mais que ${final ? 'o valor final' : 'o sugerido'}.` : 'O pedido do cliente cabe na oferta.'}</p>` : ''}
      <dl class="av-dl">${linhas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    const tel = a.pessoa_tel || q('[name=cliente_tel]').value;
    const w = view.querySelector('#wa');
    w.hidden = !(wa(tel) && final);
    if (!w.hidden) {
      const nome = (a.pessoa_nome || q('[name=cliente_nome]').value || '').split(' ')[0];
      w.href = `${wa(tel)}?text=${encodeURIComponent(`Olá${nome ? ', ' + nome : ''}! Aqui é da M2 Seminovos. Concluímos a avaliação do seu ${nomeVeic({ marca: q('[name=marca]').value, modelo: q('[name=modelo]').value })}${q('[name=placa]').value ? ' (' + q('[name=placa]').value + ')' : ''}: nossa proposta é de ${brl(final)}. Válida por 7 dias, sujeita à vistoria da documentação. Podemos seguir?`)}`;
    }
  };
  f.addEventListener('input', recalc);
  view.querySelector('#usar-sug').onclick = () => { if (!calcAtual.sug) { toast('Ainda não há valor sugerido.'); return; } q('[name=valor_final]').value = moneyInput(calcAtual.sug); recalc(); sujo(); };

  // etapas
  const ETAPAS = [['avaliacao', 'Vistoria'], ['precificacao', 'Precificação'], ['concluida', 'Concluída']];
  const renderSteps = () => {
    const i = ETAPAS.findIndex(([k]) => k === status);
    view.querySelector('#steps').innerHTML = ETAPAS.map(([k, l], j) => `<li class="${j < i ? 'feito' : j === i ? 'atual' : ''}"><button type="button" data-step="${k}"><b>${j < i ? '✓' : j + 1}</b>${l}</button></li>`).join('');
    view.querySelectorAll('[data-step]').forEach((b) => (b.onclick = async () => {
      const novo = b.dataset.step; if (novo === status) return;
      if (novo === 'concluida' && !parseMoney(q('[name=valor_final]').value)) { toast('Informe o valor final antes de concluir (ou marque "Não fechou").', true); view.querySelector('#res-sec').scrollIntoView({ behavior: 'smooth' }); status = 'concluida'; renderSteps(); renderRes(); return; }
      status = novo; renderSteps(); renderRes(); await salvar(true);
    }));
  };
  const renderRes = () => {
    const sec = view.querySelector('#res-sec');
    view.querySelector('#res-hint').textContent = status === 'concluida' ? 'Como terminou esta avaliação?' : 'Quando terminar a precificação, conclua a avaliação e registre o resultado.';
    view.querySelector('#res').hidden = status !== 'concluida';
    view.querySelectorAll('[data-res]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.res === resultado)));
    q('[data-motivo]').hidden = !(status === 'concluida' && resultado === 'nao_fechou');
    const acao = view.querySelector('#res-acao');
    acao.innerHTML = '';
    if (status === 'concluida' && resultado === 'comprado') {
      acao.innerHTML = a.veiculo_id ? `<div class="alert info">Veículo cadastrado no estoque. <a href="#/veiculo/${a.veiculo_id}">Abrir o veículo ↗</a></div>`
        : `<div class="alert info">Agora cadastre o veículo no estoque: os dados da avaliação já vão preenchidos (valor de compra = valor final).</div><button type="button" class="btn" id="to-estoque">${icon('car')}Cadastrar no estoque</button>`;
    } else if (status === 'concluida' && resultado === 'troca') {
      acao.innerHTML = `<div class="alert info">Na <strong>Nova venda</strong>, informe este veículo como troca pelo valor de <strong>${brl(parseMoney(q('[name=valor_final]').value))}</strong>. O carro entra no estoque pela venda.</div><a class="btn ghost" href="#/vendas/nova">Abrir Nova venda</a>`;
    }
    const te = view.querySelector('#to-estoque');
    if (te) te.onclick = async () => { if (await salvar(true)) paraEstoque(); };
    sec.classList.toggle('av-destaque', status === 'concluida');
  };
  view.querySelectorAll('[data-res]').forEach((b) => (b.onclick = () => { resultado = resultado === b.dataset.res ? '' : b.dataset.res; renderRes(); sujo(); }));

  const paraEstoque = () => {
    const v = (k) => q(`[name=${k}]`).value;
    sessionStorage.setItem('m2_prefill_veiculo', JSON.stringify({
      avaliacao_id: a.id, categoria: v('categoria'), marca: v('marca'), modelo: v('modelo'), versao: v('versao'), ano_fab: v('ano_fab'), ano_mod: v('ano_mod'), placa: v('placa'),
      cor: v('cor'), km: v('km'), combustivel: v('combustivel'), cambio: v('cambio'), portas: v('portas'), motor: v('motor'), chassi: v('chassi'), renavam: v('renavam'),
      opcionais: v('_opcionais'), origem: 'compra', fornecedor_id: v('pessoa_id') || null, valor_compra: parseMoney(v('valor_final')) || null,
      preco_venda: calcAtual.venda || null, fipe_valor: parseMoney(v('fipe_valor')) || null, fipe_codigo: a.fipe_codigo || null, data_entrada: today(),
      obs_internas: `Avaliação nº ${a.id}${calcAtual.gastos ? ` · gastos previstos ${brl(calcAtual.gastos)}` : ''}`,
    }));
    location.hash = '#/estoque/novo';
  };

  // salvar
  let alterado = false;
  const sujo = () => { alterado = true; view.querySelector('#sujo').textContent = 'Alterações não salvas'; };
  f.addEventListener('input', sujo); f.addEventListener('change', sujo);
  const coletar = () => {
    const v = (k) => q(`[name=${k}]`).value;
    const m = (k) => parseMoney(v(k)) || null;
    d.perguntas.restricoes_det = v('_restricoes_det');
    d.obs_avaliacao = v('_obs_avaliacao'); d.obs_preco = v('_obs_preco'); d.opcionais = v('_opcionais');
    d.debitos = Object.fromEntries(DEBITOS.map(([k]) => [k, m('_deb_' + k) || 0]));
    // guarda só o checklist do tipo atual
    const itens = CHECK[cat()] || CHECK.carro;
    const chk = Object.fromEntries(Object.entries(d.checklist).filter(([k, x]) => itens.includes(k) && x && x.estado));
    return {
      status, resultado: status === 'concluida' ? resultado || null : null, motivo: status === 'concluida' && resultado === 'nao_fechou' ? v('motivo') || null : null,
      pessoa_id: v('pessoa_id') || null, cliente_nome: v('cliente_nome'), cliente_tel: v('cliente_tel'), cliente_email: v('cliente_email'),
      finalidade: v('finalidade'), proprietario: v('proprietario'), proprietario_nome: v('proprietario_nome'), data: v('data'), consultor_id: v('consultor_id'), avaliador_id: v('avaliador_id'),
      placa: v('placa'), categoria: v('categoria'), km: v('km'), marca: v('marca'), modelo: v('modelo'), versao: v('versao'), ano_fab: v('ano_fab'), ano_mod: v('ano_mod'),
      cor: v('cor'), combustivel: v('combustivel'), cambio: v('cambio'), portas: v('portas'), motor: v('motor'), renavam: v('renavam'), chassi: v('chassi').toUpperCase(),
      fipe_valor: m('fipe_valor'), fipe_codigo: f.querySelector('[name=fipe_codigo]')?.value || a.fipe_codigo || null, fipe_ref: f.querySelector('[name=fipe_ref]')?.value || a.fipe_ref || null,
      ref_webmotors: m('ref_webmotors'), ref_olx: m('ref_olx'), ref_outro: m('ref_outro'),
      preco_venda_prev: m('preco_venda_prev'), margem_pct: v('margem_pct'), expectativa: m('expectativa'), valor_final: m('valor_final'),
      dados: { ...d, checklist: chk },
    };
  };
  const salvar = async (silencioso) => {
    try {
      const r = await put('/avaliacoes/' + a.id, coletar());
      Object.assign(a, { veiculo_id: r.veiculo_id, status: r.status, resultado: r.resultado });
      alterado = false; view.querySelector('#sujo').textContent = '';
      if (!silencioso) toast('Avaliação salva.');
      return true;
    } catch (e) {
      fail(e);
      if (status === 'concluida' && a.status !== 'concluida') { status = a.status; renderSteps(); renderRes(); }
      return false;
    }
  };
  f.onsubmit = (e) => { e.preventDefault(); salvar(); };
  window.addEventListener('beforeunload', (e) => { if (alterado) e.preventDefault(); }, { once: true });

  // laudo / excluir
  const lm = view.querySelector('#laudo-menu'), lb = view.querySelector('#laudo-btn');
  lb.onclick = (e) => { e.stopPropagation(); lm.hidden = !lm.hidden; lb.setAttribute('aria-expanded', String(!lm.hidden)); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu-wrap')) { lm.hidden = true; lb.setAttribute('aria-expanded', 'false'); } });
  lm.querySelectorAll('a').forEach((x) => x.addEventListener('click', async (e) => { if (alterado) { e.preventDefault(); if (await salvar(true)) window.open(x.href, '_blank', 'noopener'); } }));
  view.querySelector('#rm').onclick = async () => {
    if (!(await confirmDlg('Excluir esta avaliação e as fotos dela?', 'Excluir'))) return;
    try { await del('/avaliacoes/' + a.id); toast('Avaliação excluída.'); location.hash = '#/avaliacoes'; } catch (e) { fail(e); }
  };

  renderChk(); renderAv(); renderAc(); renderSteps(); renderRes(); recalc();
  alterado = false; view.querySelector('#sujo').textContent = '';
}
