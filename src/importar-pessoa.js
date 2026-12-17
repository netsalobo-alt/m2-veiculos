// Importar cliente/fornecedor a partir de documento lido por IA: CNH, RG/CIN (pessoa física) ou cartão CNPJ (empresa).
// Só lê e devolve os dados para o formulário de cadastro: quem salva é o usuário, depois de conferir.
const multer = require('multer');
const { db } = require('./db');
const { today } = require('./util');
const recibo = require('./recibo');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 2 } });
const so = (s) => String(s || '').replace(/\D/g, '');
const erro = (msg) => { const e = new Error(msg); e.status = 400; e.publicMessage = msg; return e; };
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const MINUSC = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
// "JOSÉ DA SILVA" → "José da Silva"; siglas societárias (LTDA, ME, EIRELI, S/A) ficam em maiúsculo
const titulo = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase().split(' ').map((w, i) => {
  if (i > 0 && MINUSC.has(w)) return w;
  if (/^(ltda|me|epp|eireli|s\/?a|s\.a\.?|mei|cia)$/i.test(w)) return w.toUpperCase();
  return w.replace(/(^|[-/'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
}).join(' ');
const iso = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s : null);
const fmtDoc = (d) => { d = so(d); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : d; };
const fmtCep = (c) => { c = so(c); return c.length === 8 ? c.replace(/(\d{5})(\d{3})/, '$1-$2') : c || null; };
const dataBR = (s) => (s ? s.split('-').reverse().join('/') : '');

function cpfValido(c) {
  c = so(c);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(c[t])) return false;
  }
  return true;
}
function cnpjValido(c) {
  c = so(c);
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [12, 13]) {
    let s = 0, p = t - 7;
    for (let i = 0; i < t; i++) { s += Number(c[i]) * p--; if (p < 2) p = 9; }
    const dv = s % 11 < 2 ? 0 : 11 - (s % 11);
    if (dv !== Number(c[t])) return false;
  }
  return true;
}
// pessoa já cadastrada pelo CPF/CNPJ (evita cadastro em dobro)
function pessoaPorDoc(doc) {
  const d = so(doc);
  if (d.length !== 11 && d.length !== 14) return null;
  return db.prepare("SELECT id, nome FROM pessoas WHERE REPLACE(REPLACE(REPLACE(REPLACE(cpf_cnpj,'.',''),'-',''),'/',''),' ','')=? LIMIT 1").get(d) || null;
}

const S = (description) => ({ type: ['string', 'null'], ...(description ? { description } : {}) });
const SCHEMA = {
  type: 'object',
  properties: {
    e_documento: { type: 'boolean', description: 'true se o arquivo é uma CNH, RG/carteira de identidade/CIN ou cartão CNPJ legível' },
    tipo_documento: { type: 'string', enum: ['cnh', 'rg', 'cnpj', 'outro'] },
    nome: S('nome completo da pessoa (CNH/RG) ou nome empresarial/razão social (cartão CNPJ)'),
    cpf: S('CPF, só números (CNH e RG/CIN). null no cartão CNPJ'),
    cnpj: S('número de inscrição CNPJ, só números. null em CNH/RG'),
    rg_numero: S('número do RG / documento de identidade (na CNH é o campo "DOC. IDENTIDADE / ÓRG. EMISSOR / UF"), sem órgão emissor'),
    rg_orgao: S('órgão emissor do RG, ex.: SSP, DETRAN, PC'),
    rg_uf: S('UF do órgão emissor, 2 letras'),
    nascimento: S('data de nascimento AAAA-MM-DD (pessoa física)'),
    naturalidade: S('cidade/UF de nascimento, se houver'),
    filiacao: S('nomes do pai e da mãe separados por " e ", se houver'),
    cnh_registro: S('nº de registro da CNH (11 dígitos)'),
    cnh_categoria: S('categoria da CNH, ex.: AB, B'),
    cnh_validade: S('validade da CNH AAAA-MM-DD'),
    nome_fantasia: S('título do estabelecimento (nome de fantasia) no cartão CNPJ'),
    abertura: S('data de abertura da empresa AAAA-MM-DD'),
    situacao_cadastral: S('situação cadastral no cartão CNPJ, ex.: ATIVA, BAIXADA, INAPTA'),
    atividade_principal: S('código e descrição da atividade econômica principal'),
    natureza_juridica: S('código e descrição da natureza jurídica'),
    cep: S('CEP, só números'),
    logradouro: S('logradouro com o tipo, ex.: Rua das Flores'),
    numero: S(),
    complemento: S(),
    bairro: S(),
    municipio: S(),
    uf: S('2 letras'),
    telefone: S('telefone do cartão CNPJ, como impresso'),
    email: S('e-mail do cartão CNPJ, em minúsculas'),
    confianca: { type: 'string', enum: ['alta', 'media', 'baixa'] },
    observacao: S('aviso curto se algo estiver ilegível, cortado ou ambíguo'),
  },
  additionalProperties: false,
};
SCHEMA.required = Object.keys(SCHEMA.properties);

const PROMPT = `Você lê documentos brasileiros para cadastrar um cliente ou fornecedor de uma revenda de veículos.
O(s) arquivo(s) anexo(s) são UM documento: CNH (física ou digital), RG / carteira de identidade / CIN (pode vir frente e verso em arquivos separados) ou o comprovante de inscrição e situação cadastral do CNPJ ("cartão CNPJ").
Regras:
- Datas brasileiras DD/MM/AAAA viram AAAA-MM-DD. Hoje é {{HOJE}}.
- CPF, CNPJ, CEP e números de registro só com dígitos, exatamente como impressos. Não invente nem complete dígitos.
- Na CNH, o RG está no campo "DOC. IDENTIDADE / ÓRG. EMISSOR / UF" (ex.: "1234567 SSP PA"): separe número, órgão e UF.
- No cartão CNPJ, o nome é o "NOME EMPRESARIAL"; endereço, telefone e e-mail vêm dos campos do próprio cartão.
- CNH e RG normalmente não têm endereço: deixe os campos de endereço null se não estiverem impressos.
- Campo que não existe no documento ou está ilegível = null. Se algo estiver ilegível, diga em observacao.`;

async function lerDocumento(files) {
  const partes = files.map((file) => {
    const tipo = recibo.TIPOS[file.mimetype];
    if (!tipo) throw erro(/heic|heif/i.test(file.mimetype) ? 'Foto em HEIC (iPhone) não é aceita. Salve como JPG ou envie o PDF do documento.' : 'Envie o PDF do documento ou uma foto (JPG, PNG).');
    if (file.size > recibo.LIMITE[tipo]) throw erro('Arquivo grande demais.');
    const dataUrl = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
    return tipo === 'image' ? { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } } : { type: 'file', file: { filename: file.originalname || 'documento.pdf', file_data: dataUrl } };
  });
  const { client, OpenAI, modelo } = recibo.cliente();
  let d;
  try {
    const r = await client.chat.completions.create({
      model: modelo,
      max_completion_tokens: 8000,
      response_format: { type: 'json_schema', json_schema: { name: 'documento_pessoa', strict: true, schema: SCHEMA } },
      messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT.replace('{{HOJE}}', today()) }, ...partes] }],
    });
    const ch = r.choices && r.choices[0];
    if (!ch || ch.message.refusal) throw erro('A IA não conseguiu ler este documento. Preencha manualmente.');
    if (ch.finish_reason === 'length') throw erro('A leitura foi interrompida. Tente de novo.');
    d = JSON.parse(ch.message.content || '{}');
  } catch (e) {
    if (e.publicMessage) throw e;
    if (e instanceof SyntaxError) throw erro('Não foi possível entender a leitura. Tente de novo.');
    if (e instanceof OpenAI.AuthenticationError || e instanceof OpenAI.PermissionDeniedError) throw erro('A chave da OpenAI é inválida ou não tem acesso ao modelo. Confira em Configurações.');
    if (e instanceof OpenAI.RateLimitError) throw erro('Limite da OpenAI atingido (muitas leituras ou sem créditos). Aguarde ou confira o saldo.');
    if (e instanceof OpenAI.BadRequestError) throw erro('A OpenAI não aceitou este arquivo. Tente o PDF original ou outra foto.');
    if (e instanceof OpenAI.APIError) throw erro('O serviço da OpenAI está indisponível agora. Tente de novo em instantes.');
    throw e;
  }
  if (!d.e_documento || d.tipo_documento === 'outro') throw erro(d.observacao || 'O arquivo não parece ser uma CNH, RG ou cartão CNPJ. Confira e tente de novo.');
  return montar(d);
}

// transforma a leitura da IA nos campos do formulário de pessoas + avisos para conferir
function montar(d) {
  const pj = d.tipo_documento === 'cnpj';
  const doc = so(pj ? d.cnpj : d.cpf);
  const uf = (v) => (UFS.includes(String(v || '').toUpperCase()) ? String(v).toUpperCase() : null);
  const avisos = [];
  const obs = [];
  const campos = {
    tipo_pessoa: pj ? 'PJ' : 'PF',
    nome: d.nome ? titulo(d.nome) : null,
    cpf_cnpj: fmtDoc(doc) || null,
    rg: null, nascimento: null,
    telefone: d.telefone || null, email: d.email ? String(d.email).toLowerCase().trim() : null,
    cep: fmtCep(d.cep), endereco: d.logradouro ? titulo(d.logradouro) : null, numero: d.numero || null, complemento: d.complemento ? titulo(d.complemento) : null,
    bairro: d.bairro ? titulo(d.bairro) : null, cidade: d.municipio ? titulo(d.municipio) : null, uf: uf(d.uf),
  };
  if (pj) {
    if (d.nome_fantasia && titulo(d.nome_fantasia) !== campos.nome) obs.push(`Nome fantasia: ${titulo(d.nome_fantasia)}`);
    if (iso(d.abertura)) obs.push(`Abertura: ${dataBR(d.abertura)}`);
    if (d.natureza_juridica) obs.push(`Natureza jurídica: ${d.natureza_juridica}`);
    if (d.atividade_principal) obs.push(`Atividade principal: ${d.atividade_principal}`);
    if (d.situacao_cadastral) {
      obs.push(`Situação cadastral: ${String(d.situacao_cadastral).toUpperCase()}`);
      if (!/ATIVA/i.test(d.situacao_cadastral)) avisos.push(`Situação cadastral da empresa: ${String(d.situacao_cadastral).toUpperCase()}. Confira antes de fazer negócio.`);
    }
    if (doc && !cnpjValido(doc)) avisos.push('O CNPJ lido não passou na conferência dos dígitos. Confira o número.');
  } else {
    campos.rg = [so(d.rg_numero) || (d.rg_numero || '').trim(), [d.rg_orgao, uf(d.rg_uf)].filter(Boolean).join('/')].filter(Boolean).join(' ') || null;
    campos.nascimento = iso(d.nascimento);
    if (d.tipo_documento === 'cnh') {
      const cnh = [d.cnh_registro && `CNH nº ${so(d.cnh_registro)}`, d.cnh_categoria && `categoria ${String(d.cnh_categoria).toUpperCase()}`, iso(d.cnh_validade) && `validade ${dataBR(d.cnh_validade)}`].filter(Boolean);
      if (cnh.length) obs.push(cnh.join(', '));
      if (iso(d.cnh_validade) && d.cnh_validade < today()) avisos.push(`A CNH está vencida desde ${dataBR(d.cnh_validade)}.`);
    }
    if (d.filiacao) obs.push(`Filiação: ${titulo(d.filiacao)}`);
    if (d.naturalidade) obs.push(`Naturalidade: ${titulo(d.naturalidade)}`);
    if (doc && !cpfValido(doc)) avisos.push('O CPF lido não passou na conferência dos dígitos. Confira o número.');
    if (!doc) avisos.push('O CPF não foi encontrado no documento. Preencha à mão.');
    if (!campos.endereco) avisos.push('Este documento não traz endereço: preencha pelo CEP.');
  }
  if (d.confianca !== 'alta') avisos.unshift('A leitura não ficou 100% nítida: confira os campos com atenção.');
  if (d.observacao) avisos.push(d.observacao);
  campos.observacoes = obs.length ? obs.join('\n') : null;
  return { origem: d.tipo_documento, campos, avisos, existente: pessoaPorDoc(doc) };
}

function rotas(api, can) {
  api.post('/pessoas/importar', can('pessoas'), (req, res, next) => upload.array('arquivo', 2)(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo grande demais (máximo 15 MB).' : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 'Envie no máximo 2 arquivos (frente e verso).' : 'Não foi possível receber o arquivo.' });
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'Selecione o arquivo.' });
    try { res.json(await lerDocumento(req.files)); } catch (e) { next(e); }
  }));
}

module.exports = { rotas, montar, cpfValido, cnpjValido };
