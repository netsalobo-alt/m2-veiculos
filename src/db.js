const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const { DEFAULT_TEMPLATES } = require('./templates-default');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const db = new Database(path.join(DATA_DIR, 'm2.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  perfil TEXT NOT NULL DEFAULT 'vendedor',
  telefone TEXT,
  comissao_pct REAL DEFAULT 0,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expira_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS pessoas (
  id INTEGER PRIMARY KEY,
  tipo_pessoa TEXT DEFAULT 'PF',
  nome TEXT NOT NULL,
  cpf_cnpj TEXT, rg TEXT, nascimento TEXT, profissao TEXT, estado_civil TEXT,
  telefone TEXT, email TEXT,
  cep TEXT, endereco TEXT, numero TEXT, complemento TEXT, bairro TEXT, cidade TEXT, uf TEXT,
  observacoes TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS veiculos (
  id INTEGER PRIMARY KEY,
  categoria TEXT NOT NULL DEFAULT 'carro',
  marca TEXT, modelo TEXT, versao TEXT,
  ano_fab INTEGER, ano_mod INTEGER,
  placa TEXT, renavam TEXT, chassi TEXT, cor TEXT,
  km INTEGER, combustivel TEXT, cambio TEXT, portas INTEGER, motor TEXT,
  autonomia TEXT, bateria TEXT,
  opcionais TEXT, descricao TEXT,
  data_entrada TEXT, fornecedor_id INTEGER REFERENCES pessoas(id),
  origem TEXT DEFAULT 'compra',
  valor_compra REAL DEFAULT 0, compra_pago INTEGER DEFAULT 1, forma_pagamento_compra TEXT,
  preco_venda REAL DEFAULT 0, preco_minimo REAL DEFAULT 0,
  fipe_tipo TEXT, fipe_marca TEXT, fipe_modelo TEXT, fipe_ano TEXT,
  fipe_codigo TEXT, fipe_valor REAL, fipe_referencia TEXT, fipe_atualizado_em TEXT,
  status TEXT NOT NULL DEFAULT 'preparacao',
  publicado INTEGER DEFAULT 0, destaque INTEGER DEFAULT 0,
  data_venda TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS veiculo_fotos (
  id INTEGER PRIMARY KEY,
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id) ON DELETE CASCADE,
  arquivo TEXT NOT NULL, ordem INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS veiculo_custos (
  id INTEGER PRIMARY KEY,
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id) ON DELETE CASCADE,
  data TEXT, categoria TEXT, descricao TEXT, fornecedor TEXT,
  valor REAL NOT NULL DEFAULT 0,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS fipe_historico (
  id INTEGER PRIMARY KEY,
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id) ON DELETE CASCADE,
  data TEXT DEFAULT (datetime('now','localtime')), valor REAL, referencia TEXT, origem TEXT
);
CREATE TABLE IF NOT EXISTS placa_consultas (
  placa TEXT PRIMARY KEY, resposta TEXT NOT NULL,
  consultado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS vendas (
  id INTEGER PRIMARY KEY,
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id),
  cliente_id INTEGER NOT NULL REFERENCES pessoas(id),
  vendedor_id INTEGER REFERENCES users(id),
  data_venda TEXT NOT NULL,
  valor_venda REAL NOT NULL,
  valor_troca REAL DEFAULT 0, veiculo_troca_id INTEGER REFERENCES veiculos(id),
  financeira TEXT,
  comissao_valor REAL DEFAULT 0,
  garantia_dias INTEGER DEFAULT 90,
  observacoes TEXT,
  status TEXT NOT NULL DEFAULT 'concluida',
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS venda_pagamentos (
  id INTEGER PRIMARY KEY,
  venda_id INTEGER NOT NULL REFERENCES vendas(id) ON DELETE CASCADE,
  forma TEXT NOT NULL, valor REAL NOT NULL, vencimento TEXT, pago INTEGER DEFAULT 0,
  descricao TEXT
);

CREATE TABLE IF NOT EXISTS contas (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, tipo TEXT DEFAULT 'banco',
  saldo_inicial REAL DEFAULT 0, ativo INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS lancamentos (
  id INTEGER PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada','saida')),
  descricao TEXT NOT NULL, categoria TEXT,
  valor REAL NOT NULL,
  vencimento TEXT NOT NULL, data_pagamento TEXT,
  status TEXT NOT NULL DEFAULT 'pendente',
  conta_id INTEGER REFERENCES contas(id),
  forma TEXT,
  veiculo_id INTEGER REFERENCES veiculos(id) ON DELETE SET NULL,
  venda_id INTEGER REFERENCES vendas(id) ON DELETE SET NULL,
  pessoa_id INTEGER REFERENCES pessoas(id) ON DELETE SET NULL,
  custo_id INTEGER REFERENCES veiculo_custos(id) ON DELETE CASCADE,
  observacoes TEXT,
  criado_por INTEGER REFERENCES users(id),
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS modelos (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, tipo TEXT NOT NULL,
  conteudo TEXT NOT NULL, ativo INTEGER DEFAULT 1,
  atualizado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS documentos (
  id INTEGER PRIMARY KEY,
  modelo_id INTEGER REFERENCES modelos(id) ON DELETE SET NULL,
  tipo TEXT, titulo TEXT NOT NULL,
  venda_id INTEGER REFERENCES vendas(id) ON DELETE SET NULL,
  veiculo_id INTEGER REFERENCES veiculos(id) ON DELETE SET NULL,
  pessoa_id INTEGER REFERENCES pessoas(id) ON DELETE SET NULL,
  conteudo TEXT NOT NULL,
  token TEXT UNIQUE,
  status TEXT DEFAULT 'gerado',
  enviado_email_em TEXT, enviado_whatsapp_em TEXT,
  assinado_em TEXT, assinatura_nome TEXT, assinatura_doc TEXT, assinatura_img TEXT,
  assinatura_ip TEXT, assinatura_hash TEXT,
  criado_por INTEGER REFERENCES users(id),
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY, tipo TEXT DEFAULT 'interesse',
  nome TEXT, telefone TEXT, email TEXT, mensagem TEXT,
  veiculo_id INTEGER REFERENCES veiculos(id) ON DELETE SET NULL,
  status TEXT DEFAULT 'novo',
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_lanc_venc ON lancamentos(vencimento);
CREATE INDEX IF NOT EXISTS ix_veic_status ON veiculos(status);
`);

// ---------- sócios e capital por veículo ----------
db.exec(`
CREATE TABLE IF NOT EXISTS socios (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL, cpf_cnpj TEXT, telefone TEXT, email TEXT, pix TEXT, observacoes TEXT,
  loja INTEGER NOT NULL DEFAULT 0,          -- 1 = "Caixa da loja" (capital da própria empresa)
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS veiculo_aportes (
  id INTEGER PRIMARY KEY,
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id) ON DELETE CASCADE,
  socio_id INTEGER NOT NULL REFERENCES socios(id),
  referente TEXT NOT NULL DEFAULT 'compra',  -- compra | custo | outro
  custo_id INTEGER REFERENCES veiculo_custos(id) ON DELETE CASCADE,
  valor REAL NOT NULL, data TEXT, descricao TEXT,
  criado_por INTEGER REFERENCES users(id),
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_aportes_veic ON veiculo_aportes(veiculo_id);
CREATE INDEX IF NOT EXISTS ix_aportes_socio ON veiculo_aportes(socio_id);
`);
// arquivos anexados ao veículo (CRLV, nota, laudo...). Ficam em uploads/anexos, que não é público: download só logado
db.exec(`CREATE TABLE IF NOT EXISTS veiculo_anexos (
  id INTEGER PRIMARY KEY,
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id) ON DELETE CASCADE,
  nome TEXT NOT NULL, arquivo TEXT NOT NULL, mime TEXT, tamanho INTEGER,
  criado_por INTEGER REFERENCES users(id),
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_anexos_veic ON veiculo_anexos(veiculo_id);`);
if (!db.prepare('PRAGMA table_info(veiculo_anexos)').all().some((c) => c.name === 'descricao')) db.exec('ALTER TABLE veiculo_anexos ADD COLUMN descricao TEXT');
// notas fiscais (NF-e) emitidas pela Notavia. O sistema guarda o pedido, o andamento e os arquivos (XML/DANFE)
db.exec(`CREATE TABLE IF NOT EXISTS notas_fiscais (
  id INTEGER PRIMARY KEY,
  venda_id INTEGER REFERENCES vendas(id) ON DELETE SET NULL,
  veiculo_id INTEGER REFERENCES veiculos(id) ON DELETE SET NULL,
  pessoa_id INTEGER REFERENCES pessoas(id) ON DELETE SET NULL,
  natureza TEXT, operacao_codigo TEXT, ambiente TEXT NOT NULL DEFAULT 'homologacao',
  referencia TEXT NOT NULL UNIQUE, job_id TEXT,
  status TEXT NOT NULL DEFAULT 'pendente',   -- pendente | processando | autorizada | rejeitada | falha | cancelada
  numero INTEGER, serie INTEGER, chave TEXT, protocolo TEXT, cstat INTEGER, motivo TEXT,
  valor REAL, destinatario TEXT, cpf_cnpj TEXT,
  xml_arquivo TEXT, danfe_arquivo TEXT, payload TEXT, resposta TEXT,
  tentativas INTEGER DEFAULT 0,
  criado_por INTEGER REFERENCES users(id),
  criado_em TEXT DEFAULT (datetime('now','localtime')),
  atualizado_em TEXT, autorizada_em TEXT
);
CREATE INDEX IF NOT EXISTS ix_nf_venda ON notas_fiscais(venda_id);
CREATE INDEX IF NOT EXISTS ix_nf_status ON notas_fiscais(status);`);
{ // edição de venda: cada forma de pagamento ligada ao seu lançamento, e histórico das alterações
  const cp = db.prepare('PRAGMA table_info(venda_pagamentos)').all().map((c) => c.name);
  if (!cp.includes('lancamento_id')) {
    db.exec('ALTER TABLE venda_pagamentos ADD COLUMN lancamento_id INTEGER REFERENCES lancamentos(id) ON DELETE SET NULL');
    // vendas antigas: liga pela forma e valor (de preferência o mesmo vencimento), na ordem em que foram criados
    db.transaction(() => {
      const usados = new Set();
      const pags = db.prepare("SELECT * FROM venda_pagamentos WHERE forma<>'troca' ORDER BY venda_id, id").all();
      const cand = db.prepare("SELECT id, vencimento FROM lancamentos WHERE venda_id=? AND tipo='entrada' AND IFNULL(forma,'')=? AND ABS(valor-?)<0.01 ORDER BY id");
      const upd = db.prepare('UPDATE venda_pagamentos SET lancamento_id=? WHERE id=?');
      for (const pg of pags) {
        const ls = cand.all(pg.venda_id, pg.forma, pg.valor).filter((l) => !usados.has(l.id));
        const l = ls.find((x) => x.vencimento === pg.vencimento) || ls[0];
        if (l) { usados.add(l.id); upd.run(l.id, pg.id); }
      }
    })();
  }
}
db.exec(`CREATE TABLE IF NOT EXISTS venda_historico (
  id INTEGER PRIMARY KEY,
  venda_id INTEGER NOT NULL REFERENCES vendas(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, user_nome TEXT,
  alteracoes TEXT NOT NULL, motivo TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_vh_venda ON venda_historico(venda_id);`);
{ // cancelamento da NF-e (evento na SEFAZ; a venda não muda)
  const cn = db.prepare('PRAGMA table_info(notas_fiscais)').all().map((c) => c.name);
  for (const [c, t] of [['cancel_status', 'TEXT'], ['cancel_job_id', 'TEXT'], ['cancel_referencia', 'TEXT'], ['cancel_justificativa', 'TEXT'], ['cancel_motivo', 'TEXT'], ['cancel_protocolo', 'TEXT'], ['cancel_resposta', 'TEXT'], ['cancel_por', 'INTEGER'], ['cancelada_em', 'TEXT']])
    if (!cn.includes(c)) db.exec(`ALTER TABLE notas_fiscais ADD COLUMN ${c} ${t}`);
}
{ // dados fiscais extras: código IBGE do município do cliente e NCM próprio do veículo (opcional)
  const cp = db.prepare('PRAGMA table_info(pessoas)').all().map((c) => c.name);
  if (!cp.includes('municipio_ibge')) db.exec('ALTER TABLE pessoas ADD COLUMN municipio_ibge TEXT');
  if (!cp.includes('inscricao_estadual')) db.exec('ALTER TABLE pessoas ADD COLUMN inscricao_estadual TEXT');
  const cv = db.prepare('PRAGMA table_info(veiculos)').all().map((c) => c.name);
  if (!cv.includes('ncm')) db.exec('ALTER TABLE veiculos ADD COLUMN ncm TEXT');
  // condição para a NF-e: 'novo' ou 'usado'; vazio = padrão do tipo (bike elétrica: novo; carro e moto: usado)
  if (!cv.includes('condicao')) db.exec('ALTER TABLE veiculos ADD COLUMN condicao TEXT');
  // cadastro completo (seções Preço e site, Características, Documentação e Anúncio)
  [['esconde_preco', 'INTEGER DEFAULT 0'], ['carroceria', 'TEXT'], ['caracteristicas', 'TEXT'], ['numero_motor', 'TEXT'], ['envelope', 'TEXT'],
    ['video_url', 'TEXT'], ['obs_internas', 'TEXT'], ['nfe_chave', 'TEXT'],
    // entrada: proprietário no documento (se não for quem trouxe), consultor, condutor, CRV e prazo da consignação
    ['proprietario_id', 'INTEGER REFERENCES pessoas(id)'], ['consultor_id', 'INTEGER REFERENCES users(id)'], ['condutor_entrada', 'TEXT'],
    ['crv_tipo', 'TEXT'], ['crv_numero', 'TEXT'], ['crv_codigo', 'TEXT'], ['consignado_ate', 'TEXT']].forEach(([c, t]) => { if (!cv.includes(c)) db.exec(`ALTER TABLE veiculos ADD COLUMN ${c} ${t}`); });
}
{ // troca que vale mais que a venda: a diferença ("troco") é devolvida ao cliente, parte na hora e parte depois
  const cs = db.prepare('PRAGMA table_info(vendas)').all().map((c) => c.name);
  if (!cs.includes('troco_valor')) db.exec('ALTER TABLE vendas ADD COLUMN troco_valor REAL DEFAULT 0');
  // conta a pagar que vence quando o veículo dela (veiculo_id) for vendido
  const cl = db.prepare('PRAGMA table_info(lancamentos)').all().map((c) => c.name);
  if (!cl.includes('pagar_ao_vender')) db.exec('ALTER TABLE lancamentos ADD COLUMN pagar_ao_vender INTEGER DEFAULT 0');
  // nº do documento (nota, boleto) e juros/multa pagos (o valor do lançamento já inclui os juros)
  if (!cl.includes('documento')) db.exec('ALTER TABLE lancamentos ADD COLUMN documento TEXT');
  if (!cl.includes('juros')) db.exec('ALTER TABLE lancamentos ADD COLUMN juros REAL DEFAULT 0');
}
// funcionários da loja (salários são lançados no financeiro ligados a eles)
db.exec(`CREATE TABLE IF NOT EXISTS funcionarios (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL, cpf TEXT, cargo TEXT, telefone TEXT, email TEXT, pix TEXT,
  salario REAL DEFAULT 0, admissao TEXT, demissao TEXT, observacoes TEXT,
  ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT DEFAULT (datetime('now','localtime'))
);`);
// usuário do sistema ligado ao funcionário (as comissões das vendas dele entram no extrato do mês)
if (!db.prepare('PRAGMA table_info(funcionarios)').all().some((c) => c.name === 'user_id')) db.exec('ALTER TABLE funcionarios ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
// extrato mensal do funcionário: vales (um por mês de desconto), descontos e acréscimos, por competência (AAAA-MM)
db.exec(`CREATE TABLE IF NOT EXISTS folha_itens (
  id INTEGER PRIMARY KEY,
  funcionario_id INTEGER NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  competencia TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('vale','desconto','acrescimo')),
  descricao TEXT, valor REAL NOT NULL,
  lancamento_id INTEGER REFERENCES lancamentos(id) ON DELETE CASCADE,
  parcela INTEGER, parcelas INTEGER,
  folha_origem_id INTEGER, -- desconto que veio do fechamento de outro mês (vale maior que o salário)
  criado_por INTEGER REFERENCES users(id), criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_folha_itens ON folha_itens(funcionario_id, competencia);
CREATE TABLE IF NOT EXISTS folhas (
  id INTEGER PRIMARY KEY,
  funcionario_id INTEGER NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  competencia TEXT NOT NULL,
  salario REAL NOT NULL DEFAULT 0, acrescimos REAL DEFAULT 0, descontos REAL DEFAULT 0, vales REAL DEFAULT 0,
  liquido REAL DEFAULT 0, valor_lancado REAL DEFAULT 0,
  lancamento_id INTEGER REFERENCES lancamentos(id) ON DELETE SET NULL,
  fechado_por INTEGER REFERENCES users(id), fechado_em TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE (funcionario_id, competencia)
);`);
// contas fixas (aluguel, luz, salários...): geram uma conta a pagar por mês
db.exec(`CREATE TABLE IF NOT EXISTS contas_fixas (
  id INTEGER PRIMARY KEY,
  descricao TEXT NOT NULL, categoria TEXT, valor REAL NOT NULL DEFAULT 0,
  dia INTEGER NOT NULL DEFAULT 10, conta_id INTEGER REFERENCES contas(id), forma TEXT, pessoa_id INTEGER REFERENCES pessoas(id),
  inicio TEXT NOT NULL, fim TEXT, observacoes TEXT, ativo INTEGER NOT NULL DEFAULT 1,
  criado_por INTEGER REFERENCES users(id), criado_em TEXT DEFAULT (datetime('now','localtime'))
);`);
// colunas novas no caixa: de qual sócio é o lançamento e de qual aporte ele nasceu
const colsLanc = db.prepare('PRAGMA table_info(lancamentos)').all().map((c) => c.name);
if (!colsLanc.includes('socio_id')) db.exec('ALTER TABLE lancamentos ADD COLUMN socio_id INTEGER REFERENCES socios(id)');
if (!colsLanc.includes('aporte_id')) db.exec('ALTER TABLE lancamentos ADD COLUMN aporte_id INTEGER REFERENCES veiculo_aportes(id) ON DELETE CASCADE');
// conta paga com dinheiro de um sócio: quem pagou, como trata (aporte | restituir) e o vínculo dos lançamentos gerados
if (!colsLanc.includes('pago_socio_id')) db.exec('ALTER TABLE lancamentos ADD COLUMN pago_socio_id INTEGER REFERENCES socios(id)');
if (!colsLanc.includes('pago_socio_modo')) db.exec('ALTER TABLE lancamentos ADD COLUMN pago_socio_modo TEXT');
if (!colsLanc.includes('funcionario_id')) db.exec('ALTER TABLE lancamentos ADD COLUMN funcionario_id INTEGER REFERENCES funcionarios(id) ON DELETE SET NULL');
if (!colsLanc.includes('conta_fixa_id')) db.exec('ALTER TABLE lancamentos ADD COLUMN conta_fixa_id INTEGER REFERENCES contas_fixas(id) ON DELETE SET NULL');
if (!colsLanc.includes('competencia')) db.exec('ALTER TABLE lancamentos ADD COLUMN competencia TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_lanc_fixa_mes ON lancamentos(conta_fixa_id, competencia) WHERE conta_fixa_id IS NOT NULL');
if (!colsLanc.includes('origem_id')) db.exec('ALTER TABLE lancamentos ADD COLUMN origem_id INTEGER REFERENCES lancamentos(id) ON DELETE CASCADE');
const colsAp = db.prepare('PRAGMA table_info(veiculo_aportes)').all().map((c) => c.name);
if (!colsAp.includes('lancamento_id')) db.exec('ALTER TABLE veiculo_aportes ADD COLUMN lancamento_id INTEGER REFERENCES lancamentos(id) ON DELETE CASCADE');
if (!db.prepare('SELECT 1 FROM socios WHERE loja=1').get()) db.prepare("INSERT INTO socios(nome,loja) VALUES ('Caixa da loja',1)").run();

// ---------- seed básico ----------
const DEFAULT_SETTINGS = {
  empresa_nome: 'M2 Seminovos',
  razao_social: '',
  cnpj: '',
  ie: '',
  endereco: '',
  cidade: '',
  uf: '',
  cep: '',
  telefone: '',
  whatsapp: '',
  email: '',
  horario: 'Seg a Sex 8h às 18h · Sáb 8h às 13h',
  sobre: 'A M2 Seminovos vende carros, motos e bikes elétricas seminovos com atendimento próximo, claro e confiável.',
  site_url: '',
  smtp_host: '', smtp_port: '587', smtp_secure: '0', smtp_user: '', smtp_pass: '', smtp_from: '',
  garantia_padrao_dias: '90',
  foro: '',
  fipe_token: '',
  openai_api_key: '',
  notavia_api_key: '', notavia_url: 'https://app.notavia.com.br', notavia_ambiente: 'homologacao', notavia_cnpj: '', notavia_serie: '',
  notavia_op_venda: '', notavia_op_venda_carro: '', notavia_op_venda_moto: '', notavia_op_venda_bike: '', notavia_ncm_carro: '', notavia_ncm_moto: '', notavia_ncm_bike: '', notavia_cest_carro: '', notavia_cest_moto: '', notavia_cest_bike: '',
  openai_modelo: '',
};
const insSetting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES (?,?)');
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insSetting.run(k, v);

if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  const email = process.env.ADMIN_EMAIL || 'admin@m2seminovos.com.br';
  const senha = process.env.ADMIN_PASSWORD || 'm2admin123';
  db.prepare('INSERT INTO users(nome,email,senha_hash,perfil) VALUES (?,?,?,?)')
    .run('Administrador', email, bcrypt.hashSync(senha, 10), 'admin');
  console.log(`[M2] Usuário admin criado: ${email} / ${senha} (troque a senha após o primeiro acesso)`);
}
if (!db.prepare('SELECT 1 FROM contas LIMIT 1').get()) {
  db.prepare("INSERT INTO contas(nome,tipo,saldo_inicial) VALUES ('Caixa da loja','caixa',0),('Conta bancária','banco',0)").run();
}
if (!db.prepare('SELECT 1 FROM modelos LIMIT 1').get()) {
  const ins = db.prepare('INSERT INTO modelos(nome,tipo,conteudo) VALUES (?,?,?)');
  for (const t of DEFAULT_TEMPLATES) ins.run(t.nome, t.tipo, t.conteudo);
}
// modelos que surgiram depois (contrato de compra, consignação, distratos, procuração): entram uma única vez
if (!db.prepare("SELECT 1 FROM settings WHERE key='modelos_entrada_v1'").get()) {
  const tem = new Set(db.prepare('SELECT DISTINCT tipo FROM modelos').all().map((r) => r.tipo));
  const ins = db.prepare('INSERT INTO modelos(nome,tipo,conteudo) VALUES (?,?,?)');
  const novos = DEFAULT_TEMPLATES.filter((t) => !tem.has(t.tipo));
  db.transaction(() => {
    novos.forEach((t) => ins.run(t.nome, t.tipo, t.conteudo));
    db.prepare("INSERT INTO settings(key,value) VALUES ('modelos_entrada_v1',?)").run(`${new Date().toISOString()} · ${novos.length} modelo(s)`);
  })();
}

// contratos de venda já salvos ganham a cláusula do veículo dado na troca, logo após a lista de pagamentos
if (!db.prepare("SELECT 1 FROM settings WHERE key='modelo_venda_troca_v1'").get()) {
  db.transaction(() => {
    const r = db.prepare(`UPDATE modelos SET conteudo=REPLACE(conteudo,'{{venda.pagamentos}}','{{venda.pagamentos}}' || char(10) || char(10) || '{{venda.troca}}')
      WHERE tipo='contrato_venda' AND conteudo LIKE '%{{venda.pagamentos}}%' AND conteudo NOT LIKE '%{{venda.troca}}%'`).run();
    db.prepare("INSERT INTO settings(key,value) VALUES ('modelo_venda_troca_v1',?)").run(`${new Date().toISOString()} · ${r.changes} modelo(s)`);
  })();
}

// conta padrão de todos os lançamentos automáticos e dos formulários: a primeira conta bancária ativa (ou a primeira ativa)
function contaPadrao() {
  const r = db.prepare("SELECT id FROM contas WHERE ativo=1 AND tipo='banco' ORDER BY id LIMIT 1").get() || db.prepare('SELECT id FROM contas WHERE ativo=1 ORDER BY id LIMIT 1').get();
  return r ? r.id : null;
}

// preparação do veículo: etapas padrão da loja + checklist de cada carro
db.exec(`
CREATE TABLE IF NOT EXISTS prep_etapas (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  ordem INTEGER DEFAULT 0,
  prazo_dias INTEGER,
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS veiculo_preparacao (
  id INTEGER PRIMARY KEY,
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id) ON DELETE CASCADE,
  etapa_id INTEGER REFERENCES prep_etapas(id) ON DELETE SET NULL,
  nome TEXT NOT NULL,
  ordem INTEGER DEFAULT 0,
  responsavel_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  prazo TEXT,
  situacao TEXT NOT NULL DEFAULT 'pendente', -- pendente | andamento | feito | na
  observacao TEXT,
  concluido_em TEXT,
  atualizado_por INTEGER REFERENCES users(id) ON DELETE SET NULL,
  atualizado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_prep_veic ON veiculo_preparacao(veiculo_id);
CREATE INDEX IF NOT EXISTS ix_prep_sit ON veiculo_preparacao(situacao);`);
if (!db.prepare('SELECT 1 FROM prep_etapas LIMIT 1').get()) {
  const ins = db.prepare('INSERT INTO prep_etapas(nome,ordem,prazo_dias) VALUES (?,?,?)');
  [['Revisão mecânica', 3], ['Funilaria e pintura', 7], ['Pneus e rodas', 3], ['Elétrica e ar-condicionado', 3], ['Higienização e polimento', 2], ['Documentação e vistoria', 5], ['Fotos para anúncio', 1], ['Conferência final', 1]]
    .forEach(([n, p], i) => ins.run(n, i + 1, p));
}
// carros que já estavam "em preparação" ganham o checklist padrão uma única vez
if (!db.prepare("SELECT 1 FROM settings WHERE key='prep_checklist_v1'").get()) {
  const veics = db.prepare("SELECT id FROM veiculos WHERE status='preparacao' AND id NOT IN (SELECT veiculo_id FROM veiculo_preparacao)").all();
  const etapas = db.prepare('SELECT * FROM prep_etapas WHERE ativo=1 ORDER BY ordem,id').all();
  const ins = db.prepare('INSERT INTO veiculo_preparacao(veiculo_id,etapa_id,nome,ordem) VALUES (?,?,?,?)');
  db.transaction(() => {
    veics.forEach((v) => etapas.forEach((e) => ins.run(v.id, e.id, e.nome, e.ordem)));
    db.prepare("INSERT INTO settings(key,value) VALUES ('prep_checklist_v1',?)").run(`${new Date().toISOString()} · ${veics.length} veículo(s)`);
  })();
}

// entrada do veículo: vistoria (checklist de entrada) e distratos (desfazer compra, consignação ou venda)
db.exec(`
CREATE TABLE IF NOT EXISTS veiculo_vistorias (
  id INTEGER PRIMARY KEY,
  veiculo_id INTEGER NOT NULL UNIQUE REFERENCES veiculos(id) ON DELETE CASCADE,
  data TEXT, km INTEGER, combustivel TEXT,
  itens TEXT,            -- JSON {item: {s: ok|avaria|falta|na, obs}}
  avarias TEXT, observacoes TEXT, responsavel TEXT,
  atualizado_por INTEGER REFERENCES users(id) ON DELETE SET NULL,
  atualizado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS distratos (
  id INTEGER PRIMARY KEY,
  tipo TEXT NOT NULL,    -- venda | compra | consignacao | intermediacao
  veiculo_id INTEGER REFERENCES veiculos(id) ON DELETE SET NULL,
  venda_id INTEGER REFERENCES vendas(id) ON DELETE SET NULL,
  pessoa_id INTEGER REFERENCES pessoas(id) ON DELETE SET NULL,
  data TEXT NOT NULL, hora TEXT, km INTEGER,
  motivo TEXT, valor_devolver REAL DEFAULT 0, multa REAL DEFAULT 0, observacoes TEXT,
  efetivado INTEGER DEFAULT 0,   -- 1 = a operação foi desfeita no sistema (venda cancelada / veículo devolvido)
  documento_id INTEGER REFERENCES documentos(id) ON DELETE SET NULL,
  criado_por INTEGER REFERENCES users(id) ON DELETE SET NULL,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_distrato_veic ON distratos(veiculo_id);`);

function getSettings() {
  const o = {};
  for (const r of db.prepare('SELECT key,value FROM settings').all()) o[r.key] = r.value;
  return o;
}

// ajuste único (v1): entradas de aporte de sócio que caíram numa conta diferente da saída que cobrem
// (antes, custos iam para a primeira conta e aportes para a conta bancária). Move cada uma para a conta da
// sua saída; o saldo total não muda. Guarda uma cópia do banco antes, em backups/.
(function ajusteContasAportes() {
  if (db.prepare("SELECT 1 FROM settings WHERE key='ajuste_contas_aportes_v1'").get()) return;
  const alvo = db.prepare(`SELECT l.id, l.conta_id atual, COALESCE(
      (SELECT x.conta_id FROM lancamentos x WHERE a.custo_id IS NOT NULL AND x.custo_id=a.custo_id),
      (SELECT x.conta_id FROM lancamentos x WHERE a.lancamento_id IS NOT NULL AND x.id=a.lancamento_id),
      (SELECT x.conta_id FROM lancamentos x WHERE a.referente='compra' AND x.veiculo_id=a.veiculo_id AND x.categoria='Compra de veículos' AND x.venda_id IS NULL LIMIT 1)
    ) nova
    FROM lancamentos l JOIN veiculo_aportes a ON a.id=l.aporte_id`).all().filter((r) => r.nova && r.nova !== r.atual);
  if (alvo.length) {
    try {
      const dir = require('path').join(DATA_DIR, 'backups');
      require('fs').mkdirSync(dir, { recursive: true });
      const arq = require('path').join(dir, `antes-ajuste-contas-${new Date().toISOString().slice(0, 10)}.db`);
      if (!require('fs').existsSync(arq)) db.exec(`VACUUM INTO '${arq.replace(/'/g, "''")}'`);
    } catch (e) { console.error('[M2] Não foi possível copiar o banco antes do ajuste de contas:', e.message); return; }
    const up = db.prepare('UPDATE lancamentos SET conta_id=? WHERE id=?');
    db.transaction(() => alvo.forEach((r) => up.run(r.nova, r.id)))();
  }
  db.prepare("INSERT INTO settings(key,value) VALUES ('ajuste_contas_aportes_v1',?)").run(`${new Date().toISOString()} · ${alvo.length} lançamento(s) movido(s)`);
  if (alvo.length) console.log(`[M2] Ajuste de contas: ${alvo.length} entrada(s) de aporte movida(s) para a conta da saída correspondente.`);
})();

module.exports = { db, DATA_DIR, getSettings, contaPadrao };
