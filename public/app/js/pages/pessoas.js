import { api, get, post, put, del, esc, brl, dt, modal, confirmDlg, toast, fail, field, selectField, areaField, table, bindRows, statusVeic, icon } from '../core.js';
import { setCrumbs } from '../main.js';

const UFS = ['', 'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

export function pessoaForm(p, onSaved) {
  p = p || {};
  modal({
    title: p.id ? 'Editar cadastro' : 'Novo cliente / fornecedor', size: 'xwide',
    body: `<div class="imp-bar">
      <div><strong>${icon('doc')} Preencher a partir de um documento</strong><span>A IA lê e preenche o formulário; você confere e salva.</span></div>
      <div class="menu-wrap"><button type="button" class="btn ghost" data-imp-btn aria-haspopup="true" aria-expanded="false">Importar documento ▾</button>
        <div class="menu-pop" data-imp-menu hidden role="menu">
          <button type="button" role="menuitem" data-imp="cnh"><strong>CNH</strong><span>Pessoa física · PDF da CNH digital ou foto</span></button>
          <button type="button" role="menuitem" data-imp="rg"><strong>RG / identidade</strong><span>Pessoa física · pode enviar frente e verso juntos</span></button>
          <button type="button" role="menuitem" data-imp="cnpj"><strong>Cartão CNPJ</strong><span>Empresa · PDF do comprovante da Receita</span></button>
        </div></div>
      <input type="file" data-imp-file hidden accept="application/pdf,image/jpeg,image/png,image/webp">
    </div>
    <div data-imp-res></div>
    <div class="form-grid">
      ${selectField('Tipo', 'tipo_pessoa', { PF: 'Pessoa física', PJ: 'Pessoa jurídica' }, p.tipo_pessoa || 'PF', { cls: 'c3' })}
      ${field('Nome completo / razão social', 'nome', p.nome, { cls: 'c6', attrs: 'required' })}
      ${field('CPF / CNPJ', 'cpf_cnpj', p.cpf_cnpj, { cls: 'c3', attrs: 'inputmode="numeric"' })}
      ${field('RG / IE', 'rg', p.rg, { cls: 'c3' })}
      ${field('Nascimento', 'nascimento', p.nascimento, { type: 'date', cls: 'c3' })}
      ${selectField('Estado civil', 'estado_civil', ['', 'solteiro(a)', 'casado(a)', 'divorciado(a)', 'viúvo(a)', 'união estável'], p.estado_civil, { cls: 'c3' })}
      ${field('Profissão', 'profissao', p.profissao, { cls: 'c3' })}
      ${field('Telefone / WhatsApp', 'telefone', p.telefone, { cls: 'c3', attrs: 'inputmode="tel" placeholder="(00) 00000-0000"' })}
      ${field('E-mail', 'email', p.email, { type: 'email', cls: 'c6' })}
      <p class="form-sec">Endereço</p>
      ${field('CEP', 'cep', p.cep, { cls: 'c3', attrs: 'inputmode="numeric" data-cep' })}
      ${field('Logradouro', 'endereco', p.endereco, { cls: 'c6' })}
      ${field('Número', 'numero', p.numero, { cls: 'c3' })}
      ${field('Complemento', 'complemento', p.complemento, { cls: 'c3' })}
      ${field('Bairro', 'bairro', p.bairro, { cls: 'c3' })}
      ${field('Cidade', 'cidade', p.cidade, { cls: 'c3' })}
      ${selectField('UF', 'uf', UFS, p.uf, { cls: 'c3' })}
      ${areaField('Observações', 'observacoes', p.observacoes, { rows: 2 })}
    </div>`,
    onOpen: (d, close) => {
      importarDocumento(d, close, onSaved);
      // busca CEP (ViaCEP)
      d.querySelector('[data-cep]').addEventListener('change', async (e) => {
        const cep = e.target.value.replace(/\D/g, '');
        if (cep.length !== 8) return;
        try {
          const r = await (await fetch(`https://viacep.com.br/ws/${cep}/json/`)).json();
          if (r.erro) return;
          const set = (n, v) => { const el = d.querySelector(`[name=${n}]`); if (el && !el.value) el.value = v || ''; };
          set('endereco', r.logradouro); set('bairro', r.bairro); set('cidade', r.localidade); set('uf', r.uf);
        } catch (err) { /* sem internet: preenchimento manual */ }
      });
    },
    onSubmit: async (d) => {
      let id = p.id;
      if (id) await put('/pessoas/' + id, d); else id = (await post('/pessoas', d)).id;
      toast('Cadastro salvo.');
      if (onSaved) onSaved(id);
    },
  });
}

// Importar documento (CNH, RG ou cartão CNPJ) lido por IA: preenche o formulário para o usuário conferir e salvar.
function importarDocumento(d, close, onSaved) {
  const btn = d.querySelector('[data-imp-btn]'), menu = d.querySelector('[data-imp-menu]'), arq = d.querySelector('[data-imp-file]'), out = d.querySelector('[data-imp-res]');
  const fecha = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); };
  d.addEventListener('click', (e) => { if (!e.target.closest('.menu-wrap')) fecha(); });
  menu.querySelectorAll('[data-imp]').forEach((b) => (b.onclick = () => { fecha(); arq.multiple = b.dataset.imp === 'rg'; arq.value = ''; arq.click(); }));
  arq.onchange = async () => {
    const files = [...arq.files].slice(0, 2); if (!files.length) return;
    out.innerHTML = '<div class="alert info-alert">Lendo o documento com IA… isso leva alguns segundos.</div>';
    btn.disabled = true;
    const fd = new FormData(); files.forEach((f) => fd.append('arquivo', f));
    try { aplicar(d, await api('/pessoas/importar', { method: 'POST', body: fd }), out, close, onSaved); } catch (e) { out.innerHTML = ''; fail(e); }
    btn.disabled = false;
  };
}

function aplicar(d, r, out, close, onSaved) {
  const f = d.querySelector('form');
  const c = r.campos;
  const marcados = [];
  const set = (name, val) => {
    const el = f.querySelector(`[name=${name}]`);
    if (!el || val == null || val === '') return;
    if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === String(val))) return;
    if (name === 'observacoes') { if (el.value.includes(val)) return; val = el.value.trim() ? `${el.value.trim()}\n${val}` : val; }
    el.value = val; el.classList.add('imp-mark'); marcados.push(name);
  };
  f.querySelectorAll('.imp-mark').forEach((x) => x.classList.remove('imp-mark'));
  Object.entries(c).forEach(([k, v]) => set(k, v));
  const nomeDoc = { cnh: 'CNH', rg: 'RG', cnpj: 'cartão CNPJ' }[r.origem] || 'documento';
  out.innerHTML = `<div class="imp-card">
    <div><strong>${icon('doc')} Dados lidos do ${nomeDoc}</strong> · ${marcados.length} campo(s) preenchido(s), marcados em verde. Confira e clique em <b>Salvar</b>.</div>
    ${r.existente ? `<div class="alert" style="margin:10px 0 0;background:var(--danger-soft);color:var(--danger)">Já existe um cadastro com este ${c.tipo_pessoa === 'PJ' ? 'CNPJ' : 'CPF'}: <strong>${esc(r.existente.nome)}</strong> (#${r.existente.id}).
      ${onSaved ? '<button type="button" class="linkbtn" data-usar>Usar o cadastro existente</button>' : ''}</div>` : ''}
    ${r.avisos.length ? `<ul class="imp-avisos">${r.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
  </div>`;
  const usar = out.querySelector('[data-usar]');
  if (usar) usar.onclick = () => { close(); onSaved(r.existente.id); };
  // documento sem endereço: o CEP preenchido dispara a busca do endereço
  const cep = f.querySelector('[name=cep]');
  if (c.cep && !c.endereco) cep.dispatchEvent(new Event('change'));
  out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

export async function list(view) {
  setCrumbs('Clientes e fornecedores');
  view.innerHTML = `<div class="ph"><div><p class="eyebrow">COMERCIAL</p><h1>Clientes e fornecedores</h1><p>Quem compra e quem vende veículos para a loja.</p></div>
    <div class="acts"><button class="btn" id="novo">${icon('plus')}Novo cadastro</button></div></div>
    <div class="filters"><input type="search" id="q" placeholder="Buscar por nome, código, CPF/CNPJ ou telefone" aria-label="Buscar"></div><div id="lst"></div>`;
  const load = async (q = '') => {
    const rows = await get('/pessoas?q=' + encodeURIComponent(q));
    view.querySelector('#lst').innerHTML = table([
      { label: 'Cód.', html: (p) => `<span class="muted">#${p.id}</span>` },
      { label: 'Nome', html: (p) => `<div class="t1">${esc(p.nome)}</div><div class="t2">${p.tipo_pessoa === 'PJ' ? 'Pessoa jurídica' : 'Pessoa física'}</div>` },
      { label: 'CPF / CNPJ', key: 'cpf_cnpj' }, { label: 'Telefone', key: 'telefone' }, { label: 'E-mail', key: 'email' },
      { label: 'Cidade', html: (p) => esc([p.cidade, p.uf].filter(Boolean).join('/')) },
      { label: 'Compras', num: true, key: 'compras' }, { label: 'Vendeu à loja', num: true, key: 'fornecimentos' },
    ], rows, { onRow: true, empty: 'Nenhum cadastro encontrado.' });
    bindRows(view.querySelector('#lst'), rows, (p) => (location.hash = `#/pessoa/${p.id}`));
  };
  let t;
  view.querySelector('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => load(e.target.value).catch(fail), 250); };
  view.querySelector('#novo').onclick = () => pessoaForm(null, (id) => (location.hash = `#/pessoa/${id}`));
  await load();
}

export async function detail(view, { id }) {
  const p = await get('/pessoas/' + id);
  setCrumbs('Clientes e fornecedores', p.nome);
  const wa = p.telefone ? `https://wa.me/${(p.telefone.replace(/\D/g, '').length <= 11 ? '55' : '') + p.telefone.replace(/\D/g, '')}` : null;
  view.innerHTML = `<div class="ph"><div><p class="eyebrow">${p.tipo_pessoa === 'PJ' ? 'PESSOA JURÍDICA' : 'PESSOA FÍSICA'}</p><h1>${esc(p.nome)}</h1><p>Código #${p.id} · ${esc(p.cpf_cnpj || 'CPF/CNPJ não informado')}</p></div>
    <div class="acts">${wa ? `<a class="btn wa" href="${wa}" target="_blank" rel="noopener">${icon('wa')}WhatsApp</a>` : ''}<button class="btn ghost" id="ed">Editar</button><button class="btn danger" id="rm">Excluir</button></div></div>
    <div class="grid g-main"><section class="card"><h2>Dados</h2><dl class="dl">${[['Telefone', p.telefone], ['E-mail', p.email], ['RG / IE', p.rg], ['Nascimento', p.nascimento && dt(p.nascimento)], ['Estado civil', p.estado_civil], ['Profissão', p.profissao],
      ['Endereço', [p.endereco, p.numero, p.complemento].filter(Boolean).join(', ')], ['Bairro', p.bairro], ['Cidade', [p.cidade, p.uf].filter(Boolean).join('/')], ['CEP', p.cep]].map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v || '–')}</dd></div>`).join('')}</dl>
      ${p.observacoes ? `<p class="muted" style="margin:14px 0 0">${esc(p.observacoes)}</p>` : ''}</section>
    <section class="stack"><div class="card"><h2>Compras na loja</h2>${table([{ label: 'Data', html: (s) => dt(s.data_venda) }, { label: 'Veículo', key: 'veiculo' }, { label: 'Valor', num: true, html: (s) => brl(s.valor_venda) }], p.compras, { onRow: true, empty: 'Nenhuma compra.' })}</div>
      <div class="card" id="forn"><h2>Veículos vendidos à loja</h2>${table([{ label: 'Entrada', html: (v) => dt(v.data_entrada) }, { label: 'Veículo', html: (v) => esc(`${v.marca} ${v.modelo} ${v.placa || ''}`) }, { label: 'Situação', html: (v) => statusVeic(v.status) }], p.fornecimentos, { onRow: true, empty: 'Nenhum veículo.' })}</div></section></div>`;
  bindRows(view.querySelectorAll('.card')[1], p.compras, (s) => (location.hash = `#/venda/${s.id}`));
  bindRows(view.querySelector('#forn'), p.fornecimentos, (v) => (location.hash = `#/veiculo/${v.id}`));
  view.querySelector('#ed').onclick = () => pessoaForm(p, () => detail(view, { id }));
  view.querySelector('#rm').onclick = async () => {
    if (!(await confirmDlg('Excluir este cadastro?', 'Excluir'))) return;
    try { await del('/pessoas/' + id); toast('Cadastro excluído.'); location.hash = '#/pessoas'; } catch (e) { fail(e); }
  };
}
