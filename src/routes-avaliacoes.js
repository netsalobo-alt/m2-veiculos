// Avaliação de veículos (usado oferecido para compra ou troca):
// cliente e veículo → vistoria com custos → precificação → resultado (comprado, troca, não fechou) → estoque
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { db, DATA_DIR, getSettings } = require('./db');
const { today } = require('./util');
const { bad } = require('./routes-cadastros');

db.exec(`CREATE TABLE IF NOT EXISTS avaliacoes (
  id INTEGER PRIMARY KEY,
  data TEXT, status TEXT NOT NULL DEFAULT 'avaliacao', resultado TEXT, motivo TEXT,
  finalidade TEXT DEFAULT 'compra', consultor_id INTEGER REFERENCES users(id) ON DELETE SET NULL, avaliador_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  pessoa_id INTEGER REFERENCES pessoas(id) ON DELETE SET NULL, cliente_nome TEXT, cliente_tel TEXT, cliente_email TEXT,
  proprietario INTEGER DEFAULT 1, proprietario_nome TEXT, expectativa REAL, lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  categoria TEXT DEFAULT 'carro', marca TEXT, modelo TEXT, versao TEXT, ano_fab INTEGER, ano_mod INTEGER, placa TEXT, cor TEXT,
  km INTEGER, combustivel TEXT, cambio TEXT, portas INTEGER, motor TEXT, chassi TEXT, renavam TEXT,
  fipe_valor REAL, fipe_codigo TEXT, fipe_ref TEXT, ref_webmotors REAL, ref_olx REAL, ref_outro REAL,
  preco_venda_prev REAL, margem_pct REAL DEFAULT 15, gastos_prev REAL DEFAULT 0, debitos REAL DEFAULT 0, valor_sugerido REAL, valor_final REAL,
  dados TEXT, veiculo_id INTEGER REFERENCES veiculos(id) ON DELETE SET NULL,
  criado_por INTEGER, criado_em TEXT DEFAULT (datetime('now','localtime')), atualizado_em TEXT
);
CREATE TABLE IF NOT EXISTS avaliacao_fotos (
  id INTEGER PRIMARY KEY, avaliacao_id INTEGER NOT NULL REFERENCES avaliacoes(id) ON DELETE CASCADE,
  arquivo TEXT NOT NULL, legenda TEXT, criado_em TEXT DEFAULT (datetime('now','localtime'))
);`);

const FOTOS_DIR = path.join(DATA_DIR, 'uploads', 'avaliacoes');
fs.mkdirSync(FOTOS_DIR, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: FOTOS_DIR,
    filename: (req, file, cb) => cb(null, `a${req.params.id}-${crypto.randomBytes(6).toString('hex')}${(path.extname(file.originalname) || '.jpg').toLowerCase()}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp|heic|heif)$/.test(file.mimetype)),
});

const STATUS = ['avaliacao', 'precificacao', 'concluida'];
const RESULTADOS = ['comprado', 'troca', 'nao_fechou'];
const CAMPOS = ['data', 'status', 'resultado', 'motivo', 'finalidade', 'consultor_id', 'avaliador_id', 'pessoa_id', 'cliente_nome', 'cliente_tel', 'cliente_email',
  'proprietario', 'proprietario_nome', 'expectativa', 'categoria', 'marca', 'modelo', 'versao', 'ano_fab', 'ano_mod', 'placa', 'cor', 'km', 'combustivel', 'cambio', 'portas',
  'motor', 'chassi', 'renavam', 'fipe_valor', 'fipe_codigo', 'fipe_ref', 'ref_webmotors', 'ref_olx', 'ref_outro', 'preco_venda_prev', 'margem_pct', 'valor_final', 'veiculo_id'];
const NUM = new Set(['consultor_id', 'avaliador_id', 'pessoa_id', 'proprietario', 'expectativa', 'ano_fab', 'ano_mod', 'km', 'portas', 'fipe_valor', 'ref_webmotors', 'ref_olx', 'ref_outro',
  'preco_venda_prev', 'margem_pct', 'valor_final', 'veiculo_id']);

const n = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const soma = (o, campo = 'custo') => Object.values(o || {}).reduce((a, x) => a + (Number(x && x[campo]) || 0), 0);

// gastos (vistoria + avarias), débitos e o valor sugerido de compra
function calcular(a, dados) {
  const gastos = Math.round((soma(dados.checklist) + soma(dados.avarias)) * 100) / 100;
  const debitos = Math.round(Object.values(dados.debitos || {}).reduce((x, v) => x + (Number(v) || 0), 0) * 100) / 100;
  const refs = [a.ref_webmotors, a.ref_olx, a.ref_outro].map(Number).filter((v) => v > 0);
  const mercado = refs.length ? refs.reduce((x, v) => x + v, 0) / refs.length : 0;
  const venda = Number(a.preco_venda_prev) || mercado || Number(a.fipe_valor) || 0;
  const margem = a.margem_pct == null ? 15 : Number(a.margem_pct);
  const sugerido = venda > 0 ? Math.max(0, Math.floor((venda * (1 - margem / 100) - gastos - debitos) / 100) * 100) : null;
  return { gastos_prev: gastos, debitos, valor_sugerido: sugerido };
}

function dadosDe(a) { try { return JSON.parse(a.dados || '{}') || {}; } catch { return {}; } }

function obter(id) {
  const a = db.prepare(`SELECT a.*, c.nome consultor_nome, av.nome avaliador_nome, p.nome pessoa_nome, p.telefone pessoa_tel, p.email pessoa_email, p.cpf_cnpj pessoa_doc,
      v.status veiculo_status
    FROM avaliacoes a LEFT JOIN users c ON c.id=a.consultor_id LEFT JOIN users av ON av.id=a.avaliador_id LEFT JOIN pessoas p ON p.id=a.pessoa_id
    LEFT JOIN veiculos v ON v.id=a.veiculo_id WHERE a.id=?`).get(id);
  if (!a) return null;
  a.dados = dadosDe(a);
  a.fotos = db.prepare('SELECT id, legenda, criado_em FROM avaliacao_fotos WHERE avaliacao_id=? ORDER BY id').all(id);
  return a;
}

function gravar(id, b, userId) {
  const cur = id ? db.prepare('SELECT * FROM avaliacoes WHERE id=?').get(id) : null;
  if (id && !cur) throw bad('Avaliação não encontrada.', 404);
  const d = {};
  CAMPOS.forEach((k) => { if (b[k] !== undefined) d[k] = NUM.has(k) ? n(b[k]) : (b[k] == null || String(b[k]).trim() === '' ? null : String(b[k]).trim()); });
  if (d.placa) d.placa = d.placa.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (d.status && !STATUS.includes(d.status)) throw bad('Situação inválida.');
  if (d.resultado && !RESULTADOS.includes(d.resultado)) throw bad('Resultado inválido.');
  const dados = b.dados !== undefined ? (typeof b.dados === 'string' ? JSON.parse(b.dados || '{}') : b.dados || {}) : (cur ? dadosDe(cur) : {});
  const merged = { ...(cur || {}), ...d };
  if (merged.status === 'concluida' && !(Number(merged.valor_final) > 0) && merged.resultado !== 'nao_fechou') throw bad('Informe o valor final da avaliação para concluir.');
  if (merged.status !== 'concluida') { d.resultado = null; d.motivo = null; }
  Object.assign(d, calcular(merged, dados), { dados: JSON.stringify(dados), atualizado_em: new Date().toISOString().slice(0, 19).replace('T', ' ') });
  if (!id) {
    d.data = d.data || today(); d.criado_por = userId;
    if (d.consultor_id == null) d.consultor_id = userId;
    const ks = Object.keys(d);
    return db.prepare(`INSERT INTO avaliacoes(${ks.join(',')}) VALUES (${ks.map(() => '?').join(',')})`).run(...ks.map((k) => d[k])).lastInsertRowid;
  }
  const ks = Object.keys(d);
  db.prepare(`UPDATE avaliacoes SET ${ks.map((k) => `${k}=?`).join(',')} WHERE id=?`).run(...ks.map((k) => d[k]), id);
  return id;
}

const brl = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const dtf = (s) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—');
const ESTADO = { bom: 'Bom', regular: 'Regular', ruim: 'Ruim' };
const SIMNAO = (v) => (v === 'sim' ? 'Sim' : v === 'nao' ? 'Não' : '—');

// ---------------------------------------------------------------- laudo (página para imprimir / salvar em PDF)
const ACESS = {
  carro: ['Chave reserva', 'Manual do proprietário', 'Manual de revisões', 'Macaco', 'Chave de rodas', 'Triângulo', 'Estepe', 'Tapetes'],
  moto: ['Chave reserva', 'Manual do proprietário', 'Manual de revisões', 'Kit de ferramentas'],
  bike: ['Chave reserva', 'Carregador', 'Manual do proprietário'],
};
const h = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fone = (t) => { const d = String(t || '').replace(/\D/g, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : t || ''; };
const cnpjFmt = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : c || ''; };

function laudoHTML(a, comValor) {
  const st = getSettings();
  const d = a.dados || {}, pq = d.perguntas || {};
  const veic = [a.marca, a.modelo, a.versao].filter(Boolean).join(' ') || 'Veículo';
  const cliente = a.pessoa_nome || a.cliente_nome || '';
  const tel = a.pessoa_tel || a.cliente_tel || '';
  const ordem = { ruim: 0, regular: 1, bom: 2 };
  const itens = Object.entries(d.checklist || {}).filter(([, x]) => x && x.estado).sort((x, y) => ordem[x[1].estado] - ordem[y[1].estado]);
  const atencao = itens.filter(([, x]) => x.estado !== 'bom'), bons = itens.filter(([, x]) => x.estado === 'bom');
  const avarias = Object.entries(d.avarias || {});
  const lista = ACESS[a.categoria] || ACESS.carro;
  const acess = [...lista, ...Object.keys(d.acessorios || {}).filter((k) => !lista.includes(k))].map((k) => [k, !!(d.acessorios || {})[k]]);
  const temAcess = Object.keys(d.acessorios || {}).length > 0;
  const fotos = a.fotos || [];
  const km = a.km !== '' && a.km != null ? `${Number(a.km).toLocaleString('pt-BR')} km` : '—';
  const chassi = { ok: 'OK', remarcado: 'Remarcado', remarcar: 'Precisa remarcar' }[pq.chassi];
  const verif = [['Restrição financeira ou judicial', SIMNAO(pq.restricoes), pq.restricoes === 'sim'], ['Já foi batido', SIMNAO(pq.batido), pq.batido === 'sim'],
    ['Número do chassi', chassi || '—', pq.chassi && pq.chassi !== 'ok'], ['Cheiro de cigarro ou animal', SIMNAO(pq.cheiro), pq.cheiro === 'sim']];
  const kv = (pares) => `<div class="kv">${pares.filter(([, v]) => v !== undefined).map(([k, v, cl]) => `<div${cl ? ` class="${cl}"` : ''}><span>${h(k)}</span><strong>${h(v || '—')}</strong></div>`).join('')}</div>`;
  const sec = (t, corpo) => `<section><h2>${h(t)}</h2>${corpo}</section>`;
  const endereco = [st.endereco, [st.cidade, st.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ');
  const contato = [fone(st.telefone || st.whatsapp), st.cnpj ? `CNPJ ${cnpjFmt(st.cnpj)}` : ''].filter(Boolean).join(' · ');

  // resumo para o WhatsApp
  const resumo = [
    `*Laudo de avaliação nº ${a.id}* · ${st.empresa_nome}`,
    `${veic}${a.ano_mod ? ' ' + [a.ano_fab, a.ano_mod].filter(Boolean).join('/') : ''}${a.placa ? ' · ' + a.placa : ''} · ${km}`,
    `Vistoria em ${dtf(a.data)}: ${bons.length} item(ns) em bom estado${atencao.length ? `; atenção: ${atencao.map(([k, x]) => `${k} (${ESTADO[x.estado].toLowerCase()})`).join(', ')}` : ''}.`,
    avarias.length ? `Avarias: ${avarias.map(([k, x]) => k + (x && x.obs ? ` (${x.obs})` : '')).join(', ')}.` : 'Nenhuma avaria registrada.',
    comValor && a.valor_final > 0 ? `*Proposta: ${brl(a.valor_final)}*, válida por 7 dias, sujeita à conferência da documentação.` : '',
  ].filter(Boolean).join('\n');
  const waNum = String(tel).replace(/\D/g, '');
  const waHref = `https://wa.me/${waNum ? (waNum.length <= 11 ? '55' + waNum : waNum) : ''}?text=${encodeURIComponent(resumo)}`;

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Laudo de avaliação nº ${a.id} · ${h(veic)}</title>
<link rel="icon" href="/assets/m2-favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;750&display=swap">
<link rel="stylesheet" href="/assets/tokens.css">
<style>
*{box-sizing:border-box}
body{margin:0;background:var(--bg,#f5f5f7);color:var(--ink,#111);font:14px/1.45 Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.bar{position:sticky;top:0;z-index:5;background:#111;color:#fff;padding:12px 20px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.bar .sp{flex:1}.bar small{flex-basis:100%;color:#b9b9c0;font-size:12px}
.bar a,.bar button{font:600 14px Inter,sans-serif;border-radius:10px;padding:10px 16px;border:1px solid #3a3a3f;background:transparent;color:#fff;text-decoration:none;cursor:pointer}
.bar .wa{background:#1f8f4e;border-color:#1f8f4e}.bar .pr{background:var(--gold,#d6a63d);border-color:var(--gold,#d6a63d);color:#111}
.bar .tg{border-color:#55555c}
.folha{max-width:880px;margin:24px auto 48px;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 10px 40px #00000014}
header.top{background:#111;color:#fff;padding:26px 36px;display:flex;justify-content:space-between;align-items:center;gap:20px;border-bottom:4px solid var(--gold,#d6a63d)}
header.top img{height:46px;display:block}
.loja{font-size:12.5px;color:#c9c9cf;margin-top:10px;line-height:1.5}.loja strong{color:#fff;font-size:14px}
.num{text-align:right;border-left:1px solid #333;padding-left:22px}.num span{display:block;font-size:11px;letter-spacing:.14em;color:var(--gold,#d6a63d);font-weight:700}
.num strong{font-size:30px;font-weight:750;letter-spacing:-.02em}
main{padding:30px 36px 36px}
.eyebrow{font-size:11px;letter-spacing:.14em;color:var(--gold-text,#936918);font-weight:700;margin:0}
h1{font-size:27px;letter-spacing:-.02em;margin:4px 0 2px;font-weight:750}
.sub{color:var(--muted,#626268);margin:0 0 18px}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:8px}
.tiles div{border:1px solid var(--line-card,#e7e7eb);border-left:3px solid var(--gold,#d6a63d);border-radius:10px;padding:10px 14px}
.tiles span{display:block;font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted,#626268)}.tiles strong{font-size:17px}
section{margin-top:22px}h2{break-after:avoid}.kv,.verif,.prop,.ac,.ok-list,tr,.fotos img{break-inside:avoid}
.kv .full{grid-column:1/-1}
h2{display:flex;align-items:center;gap:10px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;margin:0 0 10px}
h2::before{content:"";width:4px;height:14px;background:var(--gold,#d6a63d);border-radius:2px}h2::after{content:"";flex:1;height:1px;background:var(--line-card,#e7e7eb)}
.kv{display:grid;grid-template-columns:repeat(4,1fr);gap:12px 16px;background:var(--bg,#f5f5f7);border-radius:12px;padding:14px 18px}
.kv span{display:block;font-size:12px;color:var(--muted,#626268)}.kv strong{font-weight:650;word-break:break-word}
.verif{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
.verif div{display:flex;justify-content:space-between;gap:10px;border:1px solid var(--line-card,#e7e7eb);border-radius:10px;padding:9px 14px}
.verif .al{border-color:#e9c46a;background:#fff8e6}
.tbl{width:100%;border-collapse:collapse}.tbl th{text-align:left;font-size:11.5px;color:var(--muted,#626268);font-weight:600;padding:6px 10px;border-bottom:1px solid var(--line,#dedee3)}
.tbl td{padding:9px 10px;border-bottom:1px solid var(--line-card,#e7e7eb);vertical-align:top}
.pill{display:inline-block;font-size:12px;font-weight:650;padding:2px 10px;border-radius:20px}
.p-ruim{background:#fdecea;color:#b42318}.p-regular{background:#fff6de;color:#7e5812}.p-bom{background:#e6f4ea;color:#1d6b3a}
.ok-list{display:flex;flex-wrap:wrap;gap:6px}.ok-list span{background:#e6f4ea;color:#1d6b3a;border-radius:20px;padding:3px 11px;font-size:12.5px;font-weight:550}
.ac{display:grid;grid-template-columns:repeat(4,1fr);gap:6px 14px}.ac div{display:flex;gap:7px;align-items:center}
.ac b{display:inline-grid;place-items:center;width:18px;height:18px;border-radius:50%;font-size:11px}.ac .s b{background:#e6f4ea;color:#1d6b3a}.ac .n{color:var(--muted,#626268)}.ac .n b{background:#f1f1f3}
.obs{background:var(--bg,#f5f5f7);border-radius:12px;padding:12px 16px;white-space:pre-wrap;margin:0}
.fotos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.fotos img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px;display:block;background:#eee}
.prop{display:flex;justify-content:space-between;align-items:center;gap:20px;background:#111;color:#fff;border-radius:14px;padding:18px 22px}
.prop span{font-size:12px;color:#c9c9cf}.prop strong{font-size:28px;font-weight:750;color:var(--gold,#d6a63d);display:block}.prop p{margin:0;font-size:12.5px;color:#c9c9cf;max-width:330px;text-align:right}
.fim{break-inside:avoid}.ass{display:grid;grid-template-columns:1fr 1fr;gap:48px;margin-top:56px;text-align:center}
.ass div{border-top:1px solid #111;padding-top:8px;font-size:13px}.ass span{display:block;font-size:11.5px;color:var(--muted,#626268)}
footer{margin-top:28px;border-top:1px solid var(--line-card,#e7e7eb);padding-top:12px;text-align:center;font-size:11.5px;color:var(--muted,#626268)}
.vazio{color:var(--muted,#626268);margin:0}
@media(max-width:700px){.tiles,.kv,.ac{grid-template-columns:repeat(2,1fr)}.verif,.fotos{grid-template-columns:1fr 1fr}.folha{margin:0;border-radius:0}main,header.top{padding:20px}.prop{flex-direction:column;align-items:flex-start}.prop p{text-align:left}}
@page{size:A4;margin:12mm}
@media print{body{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}.bar{display:none}.folha{margin:0;max-width:none;box-shadow:none;border-radius:0}main{padding:22px 4px 0}header.top{border-radius:10px}.ass{margin-top:44px}footer{margin-top:16px}}
</style></head><body>
<div class="bar">
  <a href="/sistema#/avaliacao/${a.id}">Fechar</a>
  <a class="tg" href="?${comValor ? '' : 'valor=1'}">${comValor ? 'Tirar a proposta' : 'Incluir a proposta'}</a>
  <span class="sp"></span>
  <a class="wa" href="${h(waHref)}" target="_blank" rel="noopener">Enviar resumo por WhatsApp</a>
  <button class="pr" type="button" onclick="window.print()">Imprimir ou salvar em PDF</button>
  <small>Para mandar o laudo completo, com as fotos, salve em PDF e anexe o arquivo na conversa do WhatsApp.</small>
</div>
<div class="folha">
<header class="top">
  <div><img src="/assets/m2-logo.svg" alt="${h(st.empresa_nome)}">
    <div class="loja"><strong>${h(st.razao_social || st.empresa_nome)}</strong>${endereco ? `<br>${h(endereco)}` : ''}${contato ? `<br>${h(contato)}` : ''}</div></div>
  <div class="num"><span>LAUDO DE AVALIAÇÃO</span><strong>Nº ${a.id}</strong></div>
</header>
<main>
  <p class="eyebrow">VEÍCULO AVALIADO</p>
  <h1>${h(veic)}</h1>
  <p class="sub">Avaliação realizada em ${dtf(a.data)}${a.placa ? ` · placa ${h(a.placa)}` : ''}</p>
  <div class="tiles">
    <div><span>Ano</span><strong>${h([a.ano_fab, a.ano_mod].filter(Boolean).join('/') || '—')}</strong></div>
    <div><span>Quilometragem</span><strong>${h(km)}</strong></div>
    <div><span>Câmbio</span><strong>${h(a.cambio || '—')}</strong></div>
    <div><span>Combustível</span><strong>${h(a.combustivel || '—')}</strong></div>
  </div>
  ${sec('Cliente', kv([['Nome', cliente], ['Telefone', fone(tel)], ['E-mail', a.pessoa_email || a.cliente_email], ['Proprietário do veículo', a.proprietario === 0 || a.proprietario === '0' ? a.proprietario_nome : cliente]]))}
  ${sec('Veículo', kv([['Marca', a.marca], ['Modelo', a.modelo], ['Versão', a.versao], ['Cor', a.cor], ['Placa', a.placa], ['Motor', a.motor], ['Portas', a.portas], ['Renavam', a.renavam],
    ...(a.chassi ? [['Chassi', a.chassi]] : []), ...(d.opcionais ? [['Opcionais', d.opcionais, 'full']] : [])]))}
  ${sec('Verificações', `<div class="verif">${verif.map(([k, v, al]) => `<div class="${al ? 'al' : ''}"><span>${h(k)}</span><strong>${h(v)}</strong></div>`).join('')}</div>
    ${pq.restricoes === 'sim' && pq.restricoes_det ? `<p class="sub" style="margin:8px 0 0">Restrição: ${h(pq.restricoes_det)}</p>` : ''}`)}
  ${sec('Estado geral', itens.length ? `${atencao.length ? `<table class="tbl"><thead><tr><th style="width:38%">Item</th><th style="width:16%">Estado</th><th>Observação</th></tr></thead><tbody>
      ${atencao.map(([k, x]) => `<tr><td>${h(k)}</td><td><span class="pill p-${x.estado}">${ESTADO[x.estado]}</span></td><td>${h(x.obs || '')}</td></tr>`).join('')}</tbody></table>` : ''}
      ${bons.length ? `<p class="sub" style="margin:${atencao.length ? '12px' : '0'} 0 6px">Em bom estado</p><div class="ok-list">${bons.map(([k]) => `<span>${h(k)}</span>`).join('')}</div>` : ''}`
    : '<p class="vazio">Vistoria não registrada.</p>')}
  ${sec('Avarias', avarias.length ? `<table class="tbl"><thead><tr><th style="width:38%">Peça</th><th>Observação</th></tr></thead><tbody>${avarias.map(([k, x]) => `<tr><td>${h(k)}</td><td>${h((x && x.obs) || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="vazio">Nenhuma avaria registrada.</p>')}
  ${temAcess ? sec('Acessórios', `<div class="ac">${acess.map(([k, v]) => `<div class="${v ? 's' : 'n'}"><b>${v ? '✓' : '–'}</b>${h(k)}</div>`).join('')}</div>`) : ''}
  ${d.obs_avaliacao ? sec('Observações', `<p class="obs">${h(d.obs_avaliacao)}</p>`) : ''}
  ${fotos.length ? sec(`Fotos (${fotos.length})`, `<div class="fotos">${fotos.map((f) => `<img src="/api/avaliacoes/fotos/${f.id}" alt="${h(f.legenda || 'Foto do veículo')}">`).join('')}</div>`) : ''}
  ${comValor && a.valor_final > 0 ? sec('Proposta', `<div class="prop"><div><span>Valor da avaliação</span><strong>${brl(a.valor_final)}</strong></div>
    <p>Válida por 7 dias. Sujeita à conferência da documentação e à vistoria cautelar.${a.fipe_valor ? ` Tabela FIPE: ${brl(a.fipe_valor)}.` : ''}</p></div>`) : ''}
  <div class="fim"><div class="ass"><div>${h(st.empresa_nome)}<span>${a.consultor_nome ? `Consultor: ${h(a.consultor_nome)}` : 'Loja'}</span></div><div>${h(cliente || 'Cliente')}<span>Cliente</span></div></div>
  <footer>Laudo emitido por ${h(st.empresa_nome)} em ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}${a.avaliador_nome ? ` · Avaliador: ${h(a.avaliador_nome)}` : ''}.</footer></div>
</main></div></body></html>`;
}

module.exports = function (api, can) {
  api.get('/avaliacoes', can('estoque'), (req, res) => {
    const w = ['1=1'], p = [];
    if (req.query.status === 'aberta') w.push("a.status<>'concluida'");
    else if (STATUS.includes(req.query.status)) { w.push('a.status=?'); p.push(req.query.status); }
    if (RESULTADOS.includes(req.query.resultado)) { w.push('a.resultado=?'); p.push(req.query.resultado); }
    if (req.query.de) { w.push('a.data>=?'); p.push(req.query.de); }
    if (req.query.ate) { w.push('a.data<=?'); p.push(req.query.ate); }
    if (req.query.q) {
      w.push("(IFNULL(a.marca,'')||' '||IFNULL(a.modelo,'')||' '||IFNULL(a.versao,'') LIKE ? OR IFNULL(a.placa,'') LIKE ? OR IFNULL(a.cliente_nome,'') LIKE ? OR IFNULL(p.nome,'') LIKE ?)");
      p.push(...Array(4).fill(`%${req.query.q}%`));
    }
    res.json(db.prepare(`SELECT a.id, a.data, a.status, a.resultado, a.motivo, a.finalidade, a.categoria, a.marca, a.modelo, a.versao, a.ano_fab, a.ano_mod, a.placa, a.km,
        a.expectativa, a.fipe_valor, a.preco_venda_prev, a.gastos_prev, a.debitos, a.valor_sugerido, a.valor_final, a.veiculo_id, a.lead_id,
        COALESCE(p.nome, a.cliente_nome) cliente, COALESCE(p.telefone, a.cliente_tel) telefone, c.nome consultor_nome,
        (SELECT COUNT(*) FROM avaliacao_fotos f WHERE f.avaliacao_id=a.id) fotos
      FROM avaliacoes a LEFT JOIN pessoas p ON p.id=a.pessoa_id LEFT JOIN users c ON c.id=a.consultor_id
      WHERE ${w.join(' AND ')} ORDER BY a.data DESC, a.id DESC LIMIT 2000`).all(...p));
  });

  api.get('/avaliacoes/:id', can('estoque'), (req, res) => {
    const a = obter(req.params.id);
    if (!a) return res.status(404).json({ error: 'Avaliação não encontrada.' });
    res.json(a);
  });

  // nova avaliação; com lead_id, já traz o contato do lead do site e marca o lead como "em contato"
  api.post('/avaliacoes', can('estoque'), (req, res) => {
    const b = { ...(req.body || {}) };
    const lead = b.lead_id ? db.prepare('SELECT * FROM leads WHERE id=?').get(b.lead_id) : null;
    if (lead) {
      b.cliente_nome = b.cliente_nome || lead.nome; b.cliente_tel = b.cliente_tel || lead.telefone; b.cliente_email = b.cliente_email || lead.email;
      b.dados = { ...(b.dados || {}), obs_avaliacao: lead.mensagem ? `Mensagem do site: ${lead.mensagem}` : '' };
    }
    if (!b.pessoa_id && !String(b.cliente_nome || '').trim()) throw bad('Informe o cliente.');
    const id = db.transaction(() => {
      const nid = gravar(null, b, req.user.id);
      if (lead) {
        db.prepare('UPDATE avaliacoes SET lead_id=? WHERE id=?').run(lead.id, nid);
        if (lead.status === 'novo') db.prepare("UPDATE leads SET status='em_contato' WHERE id=?").run(lead.id);
      }
      return nid;
    })();
    res.json({ id });
  });

  api.put('/avaliacoes/:id', can('estoque'), (req, res) => {
    const b = req.body || {};
    db.transaction(() => {
      gravar(Number(req.params.id), b, req.user.id);
      // comprou: o lead de origem vira "convertido"
      const a = db.prepare('SELECT lead_id, resultado FROM avaliacoes WHERE id=?').get(req.params.id);
      if (a.lead_id && ['comprado', 'troca'].includes(a.resultado)) db.prepare("UPDATE leads SET status='convertido' WHERE id=?").run(a.lead_id);
    })();
    res.json(obter(req.params.id));
  });

  api.delete('/avaliacoes/:id', can('estoque'), (req, res) => {
    const fotos = db.prepare('SELECT arquivo FROM avaliacao_fotos WHERE avaliacao_id=?').all(req.params.id);
    db.prepare('DELETE FROM avaliacoes WHERE id=?').run(req.params.id);
    fotos.forEach((f) => fs.rm(path.join(FOTOS_DIR, f.arquivo), () => {}));
    res.json({ ok: true });
  });

  // fotos (privadas: só pela API, com login)
  api.post('/avaliacoes/:id/fotos', can('estoque'), (req, res, next) => {
    if (!db.prepare('SELECT 1 FROM avaliacoes WHERE id=?').get(req.params.id)) return res.status(404).json({ error: 'Avaliação não encontrada.' });
    upload.array('fotos', 20)(req, res, (err) => {
      if (err) return next(bad(err.code === 'LIMIT_FILE_SIZE' ? 'Cada foto pode ter até 10 MB.' : 'Não foi possível enviar as fotos.'));
      const ins = db.prepare('INSERT INTO avaliacao_fotos(avaliacao_id,arquivo) VALUES (?,?)');
      (req.files || []).forEach((f) => ins.run(req.params.id, f.filename));
      res.json({ ok: true, n: (req.files || []).length });
    });
  });
  api.get('/avaliacoes/fotos/:fid', can('estoque'), (req, res) => {
    const f = db.prepare('SELECT arquivo FROM avaliacao_fotos WHERE id=?').get(req.params.fid);
    if (!f) return res.status(404).end();
    res.sendFile(path.join(FOTOS_DIR, f.arquivo), { maxAge: '7d' });
  });
  api.put('/avaliacoes/fotos/:fid', can('estoque'), (req, res) => {
    db.prepare('UPDATE avaliacao_fotos SET legenda=? WHERE id=?').run(String((req.body || {}).legenda || '').trim().slice(0, 200) || null, req.params.fid);
    res.json({ ok: true });
  });
  api.delete('/avaliacoes/fotos/:fid', can('estoque'), (req, res) => {
    const f = db.prepare('SELECT arquivo FROM avaliacao_fotos WHERE id=?').get(req.params.fid);
    if (f) { db.prepare('DELETE FROM avaliacao_fotos WHERE id=?').run(req.params.fid); fs.rm(path.join(FOTOS_DIR, f.arquivo), () => {}); }
    res.json({ ok: true });
  });

  // laudo para o cliente: página pronta para imprimir ou salvar em PDF (?valor=1 inclui a proposta)
  api.get('/avaliacoes/:id/laudo', can('estoque'), (req, res) => {
    const a = obter(req.params.id);
    if (!a) return res.status(404).send('Avaliação não encontrada.');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(laudoHTML(a, req.query.valor === '1'));
  });
};
module.exports.calcular = calcular;
