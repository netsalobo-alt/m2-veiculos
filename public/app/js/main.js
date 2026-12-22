import { state, get, post, esc, icon, fail, modal, field, PERFIS, put, toast } from './core.js';

const NAV = [
  { grp: 'Geral' },
  { href: '#/', label: 'Painel', icon: 'dash', page: 'dashboard' },
  { grp: 'Comercial' },
  { href: '#/estoque', label: 'Estoque', icon: 'car', perm: 'estoque', page: 'estoque' },
  { href: '#/preparacao', label: 'Preparação', icon: 'list', perm: 'estoque', page: 'preparacao' },
  { href: '#/avaliacoes', label: 'Avaliações', icon: 'car', perm: 'estoque', page: 'avaliacoes' },
  { href: '#/vendas', label: 'Vendas', icon: 'sale', perm: 'vendas', page: 'vendas' },
  { href: '#/pessoas', label: 'Clientes e fornecedores', icon: 'users', perm: 'pessoas', page: 'pessoas' },
  { href: '#/leads', label: 'Leads do site', icon: 'lead', perm: 'leads', page: 'leads', count: 'leads' },
  { grp: 'Documentos' },
  { href: '#/documentos', label: 'Documentos', icon: 'doc', perm: 'documentos', page: 'documentos' },
  { href: '#/modelos', label: 'Modelos de contrato', icon: 'tpl', perm: 'documentos', page: 'modelos' },
  { href: '#/distratos', label: 'Distratos', icon: 'refresh', perm: 'estoque', page: 'distratos' },
  { grp: 'Financeiro' },
  { href: '#/financeiro', label: 'Fluxo de caixa', icon: 'cash', perm: 'financeiro', page: 'financeiro' },
  { href: '#/lancamentos', label: 'Contas a pagar e receber', icon: 'list', perm: 'financeiro', page: 'lancamentos' },
  { href: '#/contas-fixas', label: 'Contas fixas', icon: 'refresh', perm: 'financeiro', page: 'contasfixas' },
  { href: '#/funcionarios', label: 'Funcionários', icon: 'user', perm: 'financeiro', page: 'funcionarios' },
  { href: '#/socios', label: 'Sócios e investimentos', icon: 'users', perm: 'custos', page: 'socios' },
  { href: '#/dre', label: 'DRE gerencial', icon: 'chart', perm: 'financeiro', page: 'dre' },
  { href: '#/relatorios', label: 'Relatórios', icon: 'chart', perm: 'relatorios', page: 'relatorios' },
  { grp: 'Fiscal' },
  { href: '#/fiscal', label: 'NF-e', icon: 'doc', perm: 'fiscal', page: 'fiscal' },
  { href: '#/fiscal/operacoes', label: 'Operações fiscais', icon: 'list', perm: 'fiscal', page: 'fiscalops' },
  { grp: 'Administração' },
  { href: '#/usuarios', label: 'Usuários', icon: 'user', perm: 'usuarios', page: 'usuarios' },
  { href: '#/site', label: 'Editar site', icon: 'globe', perm: 'config', page: 'site' },
  { href: '#/config', label: 'Configurações', icon: 'cog', perm: 'config', page: 'config' },
];

// rota -> [módulo, função]
const ROUTES = [
  [/^\/?$/, 'dashboard', 'render'],
  [/^\/lucro$/, 'lucro', 'render'],
  [/^\/estoque$/, 'estoque', 'list'],
  [/^\/estoque\/novo$/, 'estoque', 'novo'],
  [/^\/preparacao$/, 'preparacao', 'render'],
  [/^\/avaliacoes$/, 'avaliacoes', 'list'],
  [/^\/avaliacao\/(\d+)$/, 'avaliacoes', 'detail'],
  [/^\/veiculo\/(\d+)$/, 'estoque', 'detail'],
  [/^\/vendas$/, 'vendas', 'list'],
  [/^\/vendas\/nova$/, 'vendas', 'nova'],
  [/^\/venda\/(\d+)$/, 'vendas', 'detail'],
  [/^\/venda\/(\d+)\/editar$/, 'vendas', 'editar'],
  [/^\/pessoas$/, 'pessoas', 'list'],
  [/^\/pessoa\/(\d+)$/, 'pessoas', 'detail'],
  [/^\/leads$/, 'leads', 'list'],
  [/^\/documentos$/, 'documentos', 'list'],
  [/^\/documento\/(\d+)$/, 'documentos', 'detail'],
  [/^\/modelos$/, 'modelos', 'list'],
  [/^\/distratos$/, 'distratos', 'list'],
  [/^\/modelo\/(\d+|novo)$/, 'modelos', 'edit'],
  [/^\/financeiro$/, 'financeiro', 'fluxo'],
  [/^\/lancamentos$/, 'financeiro', 'lancamentos'],
  [/^\/contas-fixas$/, 'contasfixas', 'render'],
  [/^\/dre$/, 'dre', 'render'],
  [/^\/fiscal$/, 'fiscal', 'list'],
  [/^\/fiscal\/operacoes$/, 'fiscal', 'operacoes'],
  [/^\/funcionarios$/, 'funcionarios', 'list'],
  [/^\/funcionario\/(\d+)$/, 'funcionarios', 'detail'],
  [/^\/relatorios$/, 'relatorios', 'render'],
  [/^\/usuarios$/, 'usuarios', 'render'],
  [/^\/config$/, 'config', 'render'],
  [/^\/site$/, 'site', 'render'],
  [/^\/socios$/, 'socios', 'list'],
  [/^\/socio\/(\d+)$/, 'socios', 'detail'],
];

// ---------------------------------------------------------------- menu lateral recolhível
const SVG_PAINEL = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/><path class="seta" d="M15.5 10 13.5 12l2 2"/></svg>';
const SVG_CHAVE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/></svg>';
const SVG_SAIR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/></svg>';
const iniciais = (n) => String(n || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const PREF_MENU = 'm2_menu';

function menuRecolhivel() {
  const shell = document.querySelector('.shell'), btn = document.getElementById('btn-side');
  // sem escolha salva, recolhe sozinho em telas menores (notebook)
  const auto = () => window.matchMedia('(max-width: 1279px)').matches;
  const aplicar = () => {
    const pref = localStorage.getItem(PREF_MENU);
    const mini = pref ? pref === 'mini' : auto();
    shell.classList.toggle('mini', mini);
    btn.setAttribute('aria-expanded', String(!mini));
    btn.setAttribute('aria-label', mini ? 'Expandir menu' : 'Recolher menu');
    btn.title = (mini ? 'Expandir menu' : 'Recolher menu') + ' ( [ )';
  };
  const alternar = () => { localStorage.setItem(PREF_MENU, shell.classList.contains('mini') ? 'cheio' : 'mini'); aplicar(); dica.hidden = true; };
  btn.onclick = alternar;
  window.matchMedia('(max-width: 1279px)').addEventListener('change', aplicar);
  document.addEventListener('keydown', (e) => {
    if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t.closest && t.closest('input,textarea,select,[contenteditable=""],[contenteditable=true],dialog')) return;
    e.preventDefault(); alternar();
  });

  // dica com o nome do item quando o menu está só com ícones
  const dica = document.createElement('div');
  dica.className = 'side-tip'; dica.hidden = true; dica.setAttribute('role', 'tooltip');
  document.body.appendChild(dica);
  const side = document.getElementById('side');
  const mostrar = (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (!el || !shell.classList.contains('mini') || window.innerWidth <= 860) return;
    const r = el.getBoundingClientRect();
    const n = el.querySelector('.count:not([hidden])');
    dica.textContent = el.dataset.tip + (n && n.textContent ? ` (${n.textContent})` : '');
    dica.style.top = `${r.top + r.height / 2}px`; dica.style.left = `${r.right + 12}px`;
    dica.hidden = false;
  };
  const esconder = () => { dica.hidden = true; };
  side.addEventListener('mouseover', mostrar); side.addEventListener('focusin', mostrar);
  side.addEventListener('mouseleave', esconder); side.addEventListener('focusout', esconder);
  side.addEventListener('scroll', esconder, { passive: true });
  aplicar();
}

function layout() {
  const u = state.user;
  document.body.innerHTML = `<div class="shell">
    <aside class="side" id="side">
      <a class="logo" href="#/" aria-label="M2 Seminovos — painel"><img class="logo-full" src="/assets/m2-logo.svg" alt="M2 Seminovos"><img class="logo-mini" src="/assets/m2-simbolo.svg" alt="M2 Seminovos"></a>
      <nav aria-label="Menu do sistema">${NAV.filter((n) => n.grp || !n.perm || u.perms.includes(n.perm)).map((n) => n.grp
        ? `<div class="grp">${esc(n.grp)}</div>`
        : `<a href="${n.href}" data-page="${n.page}" data-tip="${esc(n.label)}">${icon(n.icon)}<span>${esc(n.label)}</span>${n.count ? `<b class="count" data-count="${n.count}" hidden></b>` : ''}</a>`).join('')
        .replace(/<div class="grp">[^<]*<\/div>(?=<div class="grp">|$)/g, '')}</nav>
      <div class="me"><b class="me-ini" aria-hidden="true">${esc(iniciais(u.nome))}</b><strong>${esc(u.nome)}</strong><span>${esc(PERFIS[u.perfil] || u.perfil)} · ${esc(u.email)}</span>
        <div class="row"><button type="button" id="btn-senha" data-tip="Trocar senha">${SVG_CHAVE}<span>Trocar senha</span></button><button type="button" id="btn-sair" data-tip="Sair">${SVG_SAIR}<span>Sair</span></button></div></div>
    </aside>
    <div class="main">
      <header class="top"><button class="menu" type="button" aria-label="Abrir menu" id="btn-menu">☰</button>
        <button class="side-tg" type="button" id="btn-side" aria-controls="side">${SVG_PAINEL}</button>
        <div class="crumbs" id="crumbs"></div><div class="spacer"></div>
        <a class="site-link" href="/" target="_blank" rel="noopener">Ver site ↗</a></header>
      <main class="content" id="view" tabindex="-1"></main>
    </div></div>`;
  document.getElementById('btn-menu').onclick = () => document.getElementById('side').classList.toggle('open');
  menuRecolhivel();
  document.getElementById('btn-sair').onclick = async () => { await post('/logout'); location.href = '/login'; };
  document.getElementById('btn-senha').onclick = () => modal({
    title: 'Trocar senha',
    body: field('Senha atual', 'atual', '', { type: 'password', attrs: 'autocomplete="current-password" required' }) + field('Nova senha', 'nova', '', { type: 'password', attrs: 'autocomplete="new-password" minlength="6" required', hint: 'Mínimo de 6 caracteres.' }),
    onSubmit: async (d) => { await put('/me/senha', d); toast('Senha alterada.'); },
  });
}

export function setCrumbs(...parts) {
  const el = document.getElementById('crumbs');
  if (el) el.innerHTML = parts.map((p, i) => (i === parts.length - 1 ? `<strong>${esc(p)}</strong>` : esc(p))).join(' / ');
  document.title = `${parts[parts.length - 1]} · M2 Seminovos`;
}

async function route() {
  const hash = location.hash.slice(1) || '/';
  const [path, qs] = hash.split('?');
  const params = Object.fromEntries(new URLSearchParams(qs || ''));
  const view = document.getElementById('view');
  document.getElementById('side').classList.remove('open');
  for (const [re, mod, fn] of ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    document.querySelectorAll('.side a[data-page]').forEach((a) => a.toggleAttribute('aria-current', false));
    const navPage = { estoque: 'estoque', vendas: 'vendas', pessoas: 'pessoas', documentos: 'documentos', modelos: 'modelos', leads: 'leads', usuarios: 'usuarios', config: 'config', site: 'site', socios: 'socios', relatorios: 'relatorios', dashboard: 'dashboard', lucro: 'dashboard', contasfixas: 'contasfixas', funcionarios: 'funcionarios', dre: 'dre', preparacao: 'preparacao', avaliacoes: 'avaliacoes', distratos: 'distratos', fiscal: fn === 'operacoes' ? 'fiscalops' : 'fiscal' }[mod] || (fn === 'fluxo' ? 'financeiro' : 'lancamentos');
    const a = document.querySelector(`.side a[data-page="${navPage}"]`);
    if (a) a.setAttribute('aria-current', 'page');
    view.innerHTML = '<div class="empty">Carregando…</div>';
    try {
      const page = await import(`./pages/${mod}.js`);
      await page[fn](view, { id: m[1], params });
    } catch (e) {
      console.error(e);
      view.innerHTML = `<div class="alert">${esc(e.message)}</div>`;
    }
    window.scrollTo(0, 0);
    refreshCounts();
    return;
  }
  view.innerHTML = '<div class="empty">Página não encontrada.</div>';
}

async function refreshCounts() {
  if (!state.user.perms.includes('leads')) return;
  try {
    const leads = await get('/leads');
    const n = leads.filter((l) => l.status === 'novo').length;
    const b = document.querySelector('[data-count="leads"]');
    if (b) { b.textContent = n; b.hidden = !n; }
  } catch (e) { /* ignora */ }
}

(async function init() {
  try {
    state.user = await get('/me');
  } catch (e) { return; }
  layout();
  window.addEventListener('hashchange', route);
  route().catch(fail);
})();
