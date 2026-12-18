// Ler comprovante de pagamento (PIX, TED, boleto pago) por IA para preencher uma "Nova saída".
// Só lê e devolve os dados: quem salva é o usuário, depois de conferir no formulário.
// A categoria vem, nesta ordem: funcionário com o mesmo CPF (salário) → última saída paga ao mesmo
// recebedor (histórico) → sugestão da IA a partir da lista de categorias.
const multer = require('multer');
const { db } = require('./db');
const { today, brl, dataBR } = require('./util');
const recibo = require('./recibo');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const so = (s) => String(s || '').replace(/\D/g, '');
const erro = (msg) => { const e = new Error(msg); e.status = 400; e.publicMessage = msg; return e; };
const sem = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const fmtDoc = (d) => (d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : '');
const FORMAS = ['pix', 'transferencia', 'boleto', 'cartao_debito', 'cartao_credito', 'dinheiro', 'cheque', 'outro'];

function categoriasSaida() {
  const base = [...require('./routes-financeiro').CATS.saida];
  db.prepare("SELECT DISTINCT categoria FROM lancamentos WHERE tipo='saida' AND categoria IS NOT NULL").all().forEach((r) => { if (!base.includes(r.categoria)) base.push(r.categoria); });
  // geradas pelo sistema (veículo, venda, sócios): não fazem sentido numa saída avulsa
  return base.filter((c) => !['Compra de veículos', 'Repasse a consignante', 'Custos de veículos', 'Comissões', 'Repasse a sócios', 'Restituição a sócios'].includes(c));
}

const schema = (cats) => ({
  type: 'object',
  properties: {
    e_comprovante: { type: 'boolean', description: 'true se é um comprovante de pagamento/transferência já realizado (PIX, TED, DOC, boleto pago) legível' },
    valor: { type: ['number', 'null'], description: 'valor pago em reais, como número (ex.: 1250.5)' },
    data_pagamento: { type: ['string', 'null'], description: 'data em que o pagamento foi feito, AAAA-MM-DD' },
    forma: { type: 'string', enum: FORMAS, description: 'pix, transferencia (TED/DOC/entre contas), boleto (pagamento de boleto/convênio) etc.' },
    recebedor_nome: { type: ['string', 'null'], description: 'nome de quem recebeu (favorecido/destinatário/beneficiário/cedente)' },
    recebedor_doc: { type: ['string', 'null'], description: 'CPF ou CNPJ do recebedor exatamente como impresso, inclusive a máscara (ex.: ***.553.052-** ou 12.345.678/0001-90)' },
    recebedor_banco: { type: ['string', 'null'], description: 'instituição de quem recebeu' },
    pagador_nome: { type: ['string', 'null'], description: 'nome do titular da conta de origem (quem pagou)' },
    pagador_doc: { type: ['string', 'null'], description: 'CPF/CNPJ de quem pagou, como impresso' },
    pagador_banco: { type: ['string', 'null'], description: 'instituição de onde saiu o dinheiro (banco do comprovante)' },
    id_transacao: { type: ['string', 'null'], description: 'ID/autenticação/código da transação (E2E do PIX, autenticação), como impresso' },
    descricao_pagamento: { type: ['string', 'null'], description: 'mensagem/descrição informada no pagamento, se houver' },
    categoria: { type: ['string', 'null'], enum: [...cats, null], description: 'categoria provável da despesa pelo recebedor (ex.: concessionária de energia → Água, luz e internet). null se não der para saber' },
    confianca: { type: 'string', enum: ['alta', 'media', 'baixa'] },
    observacao: { type: ['string', 'null'], description: 'aviso curto se algo estiver ilegível ou ambíguo' },
  },
  required: ['e_comprovante', 'valor', 'data_pagamento', 'forma', 'recebedor_nome', 'recebedor_doc', 'recebedor_banco', 'pagador_nome', 'pagador_doc', 'pagador_banco', 'id_transacao', 'descricao_pagamento', 'categoria', 'confianca', 'observacao'],
  additionalProperties: false,
});

const PROMPT = `Você lê comprovantes de pagamento de bancos brasileiros (Stone, Itaú, Bradesco, Banco do Brasil, Caixa, Santander, Nubank, Inter, Sicoob, Sicredi, Mercado Pago etc.) para lançar uma saída no financeiro de uma revenda de veículos.
Extraia os dados do comprovante anexo. Regras:
- O recebedor é quem recebeu o dinheiro (favorecido, destinatário, "para", beneficiário ou cedente do boleto). Não confunda com o pagador (a própria loja).
- Valor é o valor efetivamente pago. Datas DD/MM/AAAA viram AAAA-MM-DD. Hoje é {{HOJE}}.
- Só sugira categoria quando o recebedor deixar claro (concessionária de energia/água, operadora de internet, prefeitura/Receita, imobiliária, despachante, agência de anúncios). Pessoa física sem pista: null.
- Não invente: campo ilegível = null, e explique em observacao.`;

async function ler(file) {
  const tipo = recibo.TIPOS[file.mimetype];
  if (!tipo) throw erro(/heic|heif/i.test(file.mimetype) ? 'Foto em HEIC (iPhone) não é aceita. Salve como JPG ou envie o PDF do comprovante.' : 'Envie o PDF do comprovante ou uma imagem (JPG, PNG).');
  if (file.size > recibo.LIMITE[tipo]) throw erro('Arquivo grande demais.');
  const cats = categoriasSaida();
  const { client, OpenAI, modelo } = recibo.cliente();
  const dataUrl = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
  let d;
  try {
    const r = await client.chat.completions.create({
      model: modelo,
      max_completion_tokens: 6000,
      response_format: { type: 'json_schema', json_schema: { name: 'comprovante', strict: true, schema: schema(cats) } },
      messages: [{ role: 'user', content: [
        { type: 'text', text: PROMPT.replace('{{HOJE}}', today()) },
        tipo === 'image' ? { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } } : { type: 'file', file: { filename: file.originalname || 'comprovante.pdf', file_data: dataUrl } },
      ] }],
    });
    const ch = r.choices && r.choices[0];
    if (!ch || ch.message.refusal) throw erro('A IA não conseguiu ler este comprovante. Lance manualmente.');
    if (ch.finish_reason === 'length') throw erro('A leitura foi interrompida. Tente de novo.');
    d = JSON.parse(ch.message.content || '{}');
  } catch (e) {
    if (e.publicMessage) throw e;
    if (e instanceof SyntaxError) throw erro('Não foi possível entender a leitura. Tente de novo.');
    if (e instanceof OpenAI.AuthenticationError || e instanceof OpenAI.PermissionDeniedError) throw erro('A chave da OpenAI é inválida ou não tem acesso ao modelo. Confira em Configurações.');
    if (e instanceof OpenAI.RateLimitError) throw erro('Limite da OpenAI atingido (muitas leituras ou sem créditos). Aguarde ou confira o saldo.');
    if (e instanceof OpenAI.BadRequestError) throw erro('A OpenAI não aceitou este arquivo. Tente o PDF original ou outra imagem.');
    if (e instanceof OpenAI.APIError) throw erro('O serviço da OpenAI está indisponível agora. Tente de novo em instantes.');
    throw e;
  }
  if (!d.e_comprovante) throw erro(d.observacao || 'O arquivo não parece ser um comprovante de pagamento. Confira e tente de novo.');
  return montar(d, cats);
}

function montar(d, cats) {
  const valor = Number(d.valor) > 0 ? Math.round(Number(d.valor) * 100) / 100 : null;
  const data = /^\d{4}-\d{2}-\d{2}$/.test(d.data_pagamento || '') ? d.data_pagamento : null;
  const docTxt = d.recebedor_doc ? String(d.recebedor_doc).trim() : '';
  const doc = so(docTxt);
  const docCompleto = doc.length === 11 || doc.length === 14 ? doc : '';
  // CPF mascarado pelo banco (***.553.052-**): sobram os 6 dígitos do meio (posições 4 a 9)
  const meio = !docCompleto && /\*/.test(docTxt) && doc.length === 6 ? doc : '';
  const bateCpf = (cpf) => { const c = so(cpf); return c.length === 11 && (docCompleto ? c === docCompleto : meio ? c.slice(3, 9) === meio : false); };
  const mesmoNome = (a, b) => !!a && !!b && sem(a) === sem(b);
  const docObs = docCompleto ? fmtDoc(docCompleto) : meio ? docTxt : '';
  const nome = d.recebedor_nome ? String(d.recebedor_nome).trim() : null;
  const avisos = [];
  let categoria = null, origem = null, funcionario = null, pessoa = null;

  // 1) funcionário pelo CPF (ou nome igual): salário
  const funcs = db.prepare('SELECT id, nome, cpf, pix FROM funcionarios WHERE ativo=1').all();
  // CPF completo basta; CPF mascarado só vale junto com o nome (os 6 dígitos podem repetir)
  funcionario = funcs.find((f) => (docCompleto && bateCpf(f.cpf)) || (mesmoNome(f.nome, nome) && (!meio || bateCpf(f.cpf) || !so(f.cpf)))) || null;
  if (funcionario) { categoria = cats.find((c) => /sal[aá]rio/i.test(c)) || 'Salários e encargos'; origem = `funcionário ${funcionario.nome}`; }
  // cadastro de cliente/fornecedor com o mesmo CPF/CNPJ
  if (docCompleto) pessoa = db.prepare("SELECT id, nome FROM pessoas WHERE REPLACE(REPLACE(REPLACE(REPLACE(cpf_cnpj,'.',''),'-',''),'/',''),' ','')=? LIMIT 1").get(docCompleto) || null;
  else if (meio && nome) pessoa = db.prepare('SELECT id, nome, cpf_cnpj FROM pessoas WHERE cpf_cnpj IS NOT NULL').all().find((p) => mesmoNome(p.nome, nome) && bateCpf(p.cpf_cnpj)) || null;
  // 2) histórico: última saída ao mesmo recebedor (pelo cadastro, pelo documento ou pelo nome guardado nas observações)
  if (!categoria) {
    const cond = [], par = [];
    if (pessoa) { cond.push('pessoa_id=?'); par.push(pessoa.id); }
    if (docObs) { cond.push('observacoes LIKE ?'); par.push(`%${docObs}%`); }
    if (nome && nome.length >= 4) { cond.push('UPPER(observacoes) LIKE ?'); par.push(`%RECEBEDOR: ${nome.toUpperCase()}%`); }
    const h = cond.length ? db.prepare(`SELECT categoria, descricao FROM lancamentos WHERE tipo='saida' AND status<>'cancelado' AND categoria IS NOT NULL AND (${cond.join(' OR ')}) ORDER BY id DESC LIMIT 1`).get(...par) : null;
    if (h && cats.includes(h.categoria)) { categoria = h.categoria; origem = `última saída a este recebedor ("${h.descricao}")`; }
  }
  // 3) sugestão da IA
  if (!categoria && d.categoria && cats.includes(d.categoria)) { categoria = d.categoria; origem = 'sugestão da IA pelo recebedor'; }

  if (d.confianca !== 'alta') avisos.push('A leitura não ficou 100% nítida: confira valor e data.');
  if (d.observacao) avisos.push(d.observacao);
  if (!valor) avisos.push('O valor não foi lido: preencha à mão.');
  if (!data) avisos.push('A data do pagamento não foi lida: preencha à mão.');
  // mesmo comprovante já lançado?
  if (d.id_transacao && String(d.id_transacao).trim().length >= 8) {
    const dup = db.prepare("SELECT descricao, valor, data_pagamento FROM lancamentos WHERE observacoes LIKE ? AND status<>'cancelado' LIMIT 1").get(`%${String(d.id_transacao).trim()}%`);
    if (dup) avisos.unshift(`Este comprovante já foi lançado: "${dup.descricao}" (${brl(dup.valor)} em ${dataBR(dup.data_pagamento)}).`);
  } else if (valor && data) {
    const dup = db.prepare("SELECT descricao FROM lancamentos WHERE tipo='saida' AND status='pago' AND ABS(valor-?)<0.01 AND data_pagamento=? LIMIT 1").get(valor, data);
    if (dup) avisos.push(`Já existe uma saída paga de ${brl(valor)} em ${dataBR(data)}: "${dup.descricao}". Confira se não é a mesma.`);
  }

  const obs = [
    nome && `Recebedor: ${nome}${docObs ? ` (${docObs})` : ''}${d.recebedor_banco ? ` · ${d.recebedor_banco}` : ''}`,
    (d.pagador_banco || d.pagador_nome) && `Pago ${d.pagador_nome ? `por ${d.pagador_nome}` : ''}${d.pagador_banco ? ` via ${d.pagador_banco}` : ''}`.replace('Pago  via', 'Pago via'),
    d.descricao_pagamento && `Mensagem: ${d.descricao_pagamento}`,
    d.id_transacao && `ID da transação: ${String(d.id_transacao).trim()}`,
  ].filter(Boolean).join('\n');
  return {
    valor, data_pagamento: data, forma: FORMAS.includes(d.forma) ? d.forma : 'pix',
    recebedor: nome ? { nome, doc: docObs || null, banco: d.recebedor_banco || null } : null,
    categoria, categoria_origem: origem, pessoa_id: pessoa ? pessoa.id : null,
    funcionario_id: funcionario ? funcionario.id : null, observacoes: obs || null, avisos,
  };
}

function rotas(api, can) {
  api.post('/lancamentos/comprovante', can('financeiro'), (req, res, next) => upload.single('arquivo')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo grande demais (máximo 15 MB).' : 'Não foi possível receber o arquivo.' });
    if (!req.file) return res.status(400).json({ error: 'Selecione o comprovante.' });
    try { res.json(await ler(req.file)); } catch (e) { next(e); }
  }));
}

module.exports = { rotas, montar, categoriasSaida };
