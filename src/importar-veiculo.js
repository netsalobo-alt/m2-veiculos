// Importar veículo a partir de documento: CRLV-e / ATPV-e (lido por IA) ou XML da NF-e (lido direto, sem IA).
// Só lê e devolve os dados para o formulário de cadastro: quem salva é o usuário, depois de conferir.
const multer = require('multer');
const { db, getSettings } = require('./db');
const { today } = require('./util');
const recibo = require('./recibo');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const so = (s) => String(s || '').replace(/\D/g, '');
const normPlaca = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const COMBUST = ['Flex', 'Gasolina', 'Etanol', 'Diesel', 'Híbrido', 'Elétrico', 'GNV'];
const erro = (msg) => { const e = new Error(msg); e.status = 400; e.publicMessage = msg; return e; };

// nomes de marca como aparecem nos documentos → como a loja escreve
const MARCAS = { VW: 'Volkswagen', VOLKS: 'Volkswagen', VOLKSWAGEN: 'Volkswagen', GM: 'Chevrolet', CHEV: 'Chevrolet', CHEVROLET: 'Chevrolet', FIAT: 'Fiat', FORD: 'Ford', HONDA: 'Honda', TOYOTA: 'Toyota',
  HYUNDAI: 'Hyundai', RENAULT: 'Renault', NISSAN: 'Nissan', JEEP: 'Jeep', PEUGEOT: 'Peugeot', CITROEN: 'Citroën', MMC: 'Mitsubishi', MITSUBISHI: 'Mitsubishi', KIA: 'Kia', YAMAHA: 'Yamaha',
  SHINERAY: 'Shineray', BMW: 'BMW', AUDI: 'Audi', 'M.BENZ': 'Mercedes-Benz', MERCEDES: 'Mercedes-Benz', 'MERCEDES-BENZ': 'Mercedes-Benz', VOLVO: 'Volvo', SUZUKI: 'Suzuki', BYD: 'BYD', CAOA: 'Caoa Chery', CHERY: 'Chery',
  GWM: 'GWM', RAM: 'RAM', DODGE: 'Dodge', KAWASAKI: 'Kawasaki', DAFRA: 'Dafra', HAOJUE: 'Haojue', TRIUMPH: 'Triumph', 'HARLEY-DAVIDSON': 'Harley-Davidson', LR: 'Land Rover', 'LAND ROVER': 'Land Rover', JAC: 'JAC', MINI: 'Mini', PORSCHE: 'Porsche' };
const titulo = (s) => String(s || '').toLowerCase().replace(/(^|[\s/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

// veículo já cadastrado com a mesma placa ou chassi (evita cadastro em dobro)
function duplicado(placa, chassi) {
  const p = normPlaca(placa), c = String(chassi || '').toUpperCase().trim();
  if (!p && !c) return null;
  const v = db.prepare(`SELECT id, marca, modelo, versao, placa, status FROM veiculos WHERE (? != '' AND REPLACE(REPLACE(UPPER(placa),'-',''),' ','')=?) OR (? != '' AND UPPER(chassi)=?) ORDER BY id DESC LIMIT 1`).get(p, p, c, c);
  return v ? { id: v.id, descricao: [v.marca, v.modelo, v.versao].filter(Boolean).join(' '), placa: v.placa, status: v.status } : null;
}
// pessoa já cadastrada pelo CPF/CNPJ
function pessoaPorDoc(doc) {
  const d = so(doc);
  if (d.length !== 11 && d.length !== 14) return null;
  const r = db.prepare("SELECT id, nome FROM pessoas WHERE REPLACE(REPLACE(REPLACE(REPLACE(cpf_cnpj,'.',''),'-',''),'/',''),' ','')=? LIMIT 1").get(d);
  return r || null;
}
const fmtDoc = (d) => { d = so(d); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : d; };

// ------------------------------------------------------------------ CRLV-e / ATPV-e com IA
const SCHEMA = {
  type: 'object',
  properties: {
    e_documento: { type: 'boolean', description: 'true se o arquivo é um CRLV-e, CRLV, CRV ou ATPV-e legível' },
    tipo_documento: { type: 'string', enum: ['crlv', 'atpv', 'outro'] },
    placa: { type: ['string', 'null'] },
    renavam: { type: ['string', 'null'], description: 'código RENAVAM, só números' },
    chassi: { type: ['string', 'null'], description: 'chassi/VIN com 17 caracteres, maiúsculo' },
    marca: { type: ['string', 'null'], description: 'fabricante por extenso (VW → Volkswagen, GM/CHEV → Chevrolet, I/ = importado: remova o prefixo)' },
    modelo: { type: ['string', 'null'], description: 'nome comercial do modelo, ex.: Gol, Onix, Ka, CG 160' },
    versao: { type: ['string', 'null'], description: 'o restante da descrição depois do modelo, ex.: 1.0 SE Flex, Titan EX' },
    ano_fab: { type: ['integer', 'null'] },
    ano_mod: { type: ['integer', 'null'] },
    cor: { type: ['string', 'null'], description: 'cor predominante, primeira letra maiúscula (ex.: Preta, Branca, Prata)' },
    combustivel: { type: ['string', 'null'], enum: [...COMBUST, null], description: 'ALCOOL/GASOLINA = Flex; ALCOOL = Etanol' },
    categoria: { type: 'string', enum: ['carro', 'moto', 'bike'], description: 'moto para motocicleta, motoneta, ciclomotor, triciclo; carro para automóvel, camioneta, caminhonete, utilitário' },
    motor: { type: ['string', 'null'], description: 'potência/cilindrada como no documento, ex.: 1.0, 160 cc, 82 cv' },
    numero_motor: { type: ['string', 'null'] },
    proprietario_nome: { type: ['string', 'null'], description: 'nome do proprietário no CRLV, ou do vendedor no ATPV-e' },
    proprietario_doc: { type: ['string', 'null'], description: 'CPF ou CNPJ do proprietário/vendedor, só números' },
    municipio: { type: ['string', 'null'] },
    uf: { type: ['string', 'null'] },
    valor_venda: { type: ['number', 'null'], description: 'valor da venda declarado no ATPV-e, em reais. null no CRLV' },
    data_venda: { type: ['string', 'null'], description: 'data da venda no ATPV-e (AAAA-MM-DD), ou null' },
    confianca: { type: 'string', enum: ['alta', 'media', 'baixa'] },
    observacao: { type: ['string', 'null'], description: 'aviso curto se algo estiver ilegível ou ambíguo' },
  },
  required: ['e_documento', 'tipo_documento', 'placa', 'renavam', 'chassi', 'marca', 'modelo', 'versao', 'ano_fab', 'ano_mod', 'cor', 'combustivel', 'categoria', 'motor', 'numero_motor',
    'proprietario_nome', 'proprietario_doc', 'municipio', 'uf', 'valor_venda', 'data_venda', 'confianca', 'observacao'],
  additionalProperties: false,
};
const PROMPT = `Você lê documentos de veículos brasileiros (CRLV-e, CRLV, CRV ou ATPV-e) para cadastrar o veículo no estoque de uma revenda.
Extraia os dados do documento anexo. Regras:
- O campo MARCA/MODELO/VERSÃO vem junto (ex.: "VW/GOL 1.0 GIV", "I/FORD KA SE", "HONDA/CG 160 TITAN"): separe em marca (por extenso), modelo e versão, com letras normais (não tudo maiúsculo).
- Placa sem traço. Chassi e RENAVAM exatamente como impressos (não invente dígitos).
- No ATPV-e, o "vendedor" é quem está vendendo para a loja: use os dados dele em proprietario_nome/proprietario_doc, e preencha valor_venda e data_venda.
- Datas brasileiras DD/MM/AAAA viram AAAA-MM-DD. Hoje é {{HOJE}}.
- Não invente: campo ilegível = null, e explique em observacao.`;

async function lerDocumento(file) {
  const tipo = recibo.TIPOS[file.mimetype];
  if (!tipo) throw erro(/heic|heif/i.test(file.mimetype) ? 'Foto em HEIC (iPhone) não é aceita. Salve como JPG ou envie o PDF do CRLV-e.' : 'Envie o PDF do CRLV-e/ATPV-e ou uma foto (JPG, PNG).');
  if (file.size > recibo.LIMITE[tipo]) throw erro('Arquivo grande demais.');
  const { client, OpenAI, modelo } = recibo.cliente();
  const dataUrl = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
  let d;
  try {
    const r = await client.chat.completions.create({
      model: modelo,
      max_completion_tokens: 8000,
      response_format: { type: 'json_schema', json_schema: { name: 'documento_veiculo', strict: true, schema: SCHEMA } },
      messages: [{ role: 'user', content: [
        { type: 'text', text: PROMPT.replace('{{HOJE}}', today()) },
        tipo === 'image' ? { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } } : { type: 'file', file: { filename: file.originalname || 'crlv.pdf', file_data: dataUrl } },
      ] }],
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
    if (e instanceof OpenAI.BadRequestError) throw erro('A OpenAI não aceitou este arquivo. Tente o PDF original do CRLV-e.');
    if (e instanceof OpenAI.APIError) throw erro('O serviço da OpenAI está indisponível agora. Tente de novo em instantes.');
    throw e;
  }
  if (!d.e_documento) throw erro(d.observacao || 'O arquivo não parece ser um CRLV-e ou ATPV-e. Confira e tente de novo.');
  const campos = {
    placa: normPlaca(d.placa) || null, renavam: so(d.renavam) || null, chassi: d.chassi ? String(d.chassi).toUpperCase().replace(/\s/g, '') : null,
    marca: d.marca ? (MARCAS[String(d.marca).toUpperCase()] || titulo(d.marca)) : null, modelo: d.modelo || null, versao: d.versao || null,
    ano_fab: d.ano_fab || null, ano_mod: d.ano_mod || null, cor: d.cor ? titulo(d.cor) : null, combustivel: COMBUST.includes(d.combustivel) ? d.combustivel : null,
    categoria: d.categoria || 'carro', motor: d.motor || null, numero_motor: d.numero_motor || null,
  };
  const avisos = [];
  if (d.confianca !== 'alta') avisos.push('A leitura não ficou 100% nítida: confira os campos com atenção.');
  if (d.observacao) avisos.push(d.observacao);
  if (campos.chassi && campos.chassi.length !== 17) avisos.push(`O chassi lido tem ${campos.chassi.length} caracteres (o normal é 17). Confira.`);
  const doc = so(d.proprietario_doc);
  return {
    origem: d.tipo_documento === 'atpv' ? 'atpv' : 'crlv', campos, avisos,
    valor_compra: d.tipo_documento === 'atpv' && Number(d.valor_venda) > 0 ? Number(d.valor_venda) : null,
    data_entrada: d.tipo_documento === 'atpv' && /^\d{4}-\d{2}-\d{2}$/.test(d.data_venda || '') ? d.data_venda : null,
    pessoa: d.proprietario_nome ? { nome: titulo(d.proprietario_nome), cpf_cnpj: fmtDoc(doc) || null, tipo_pessoa: doc.length === 14 ? 'PJ' : 'PF', cidade: d.municipio ? titulo(d.municipio) : null, uf: d.uf || null,
      papel: d.tipo_documento === 'atpv' ? 'vendedor (ATPV-e)' : 'proprietário no CRLV-e', existente: pessoaPorDoc(doc) } : null,
  };
}

// ------------------------------------------------------------------ XML da NF-e (sem IA)
// pega o conteúdo da primeira tag <nome> dentro do trecho (ignora prefixo de namespace)
const tag = (xml, nome) => { const m = String(xml || '').match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`)); return m ? m[1].trim() : null; };
const ent = (s) => (s == null ? s : s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n)));
// tpComb da tabela RENAVAM usada na NF-e
const COMB_NFE = { '01': 'Etanol', '02': 'Gasolina', '03': 'Diesel', '04': 'Etanol', '05': 'GNV', '06': 'GNV', '07': 'GNV', '08': 'Diesel', '15': 'GNV', '16': 'Flex', '17': 'Flex', '18': 'Híbrido', '19': 'Híbrido', '20': 'Flex', '21': 'Flex', '22': 'Híbrido', '23': 'Híbrido' };
const ANOS = /\b(19[5-9]\d|20[0-4]\d)\b/g;

function pessoaNfe(bloco, endTag) {
  if (!bloco) return null;
  const end = tag(bloco, endTag) || '';
  const doc = so(tag(bloco, 'CNPJ') || tag(bloco, 'CPF'));
  return {
    nome: titulo(ent(tag(bloco, 'xNome')) || ''), cpf_cnpj: fmtDoc(doc) || null, tipo_pessoa: doc.length === 14 ? 'PJ' : 'PF', doc,
    endereco: titulo(ent(tag(end, 'xLgr')) || '') || null, numero: tag(end, 'nro'), complemento: ent(tag(end, 'xCpl')), bairro: titulo(ent(tag(end, 'xBairro')) || '') || null,
    cidade: titulo(ent(tag(end, 'xMun')) || '') || null, uf: tag(end, 'UF'), cep: tag(end, 'CEP'), telefone: tag(end, 'fone'), email: ent(tag(bloco, 'email')),
  };
}

function lerXml(buf) {
  const xml = buf.toString('utf8');
  const inf = tag(xml, 'infNFe');
  if (!inf) throw erro('Este arquivo não é o XML de uma NF-e. Envie o arquivo .xml da nota (não o PDF/DANFE).');
  const chave = (xml.match(/<(?:\w+:)?infNFe[^>]*\sId="NFe(\d{44})"/) || [])[1] || so(tag(xml, 'chNFe')) || null;
  const ide = tag(inf, 'ide');
  const emit = pessoaNfe(tag(inf, 'emit'), 'enderEmit');
  const dest = pessoaNfe(tag(inf, 'dest'), 'enderDest');
  const dets = [...inf.matchAll(/<(?:\w+:)?det\b[^>]*>([\s\S]*?)<\/(?:\w+:)?det>/g)].map((m) => m[1]);
  const det = dets.find((x) => /veicProd>/.test(x)) || dets[0];
  if (!det) throw erro('A NF-e não tem itens.');
  const prod = tag(det, 'prod') || det;
  const vp = tag(prod, 'veicProd');
  const xProd = ent(tag(prod, 'xProd') || '');
  const avisos = [];
  if (!vp) avisos.push('A nota não tem o grupo de veículo (veicProd): os dados foram tirados só da descrição do produto. Confira tudo.');
  if (dets.length > 1) avisos.push(`A nota tem ${dets.length} itens; foi usado o ${vp ? 'item do veículo' : 'primeiro item'}.`);

  // descrição "FORD KA 1.0 SE FLEX 2012/2013 PRETO" → marca, modelo, versão
  let resto = xProd.replace(/\s+/g, ' ').trim();
  const anos = (resto.match(ANOS) || []).map(Number);
  const corTxt = vp ? ent(tag(vp, 'xCor')) : null;
  resto = resto.replace(/\b(19[5-9]\d|20[0-4]\d)(\s*\/\s*(19[5-9]\d|20[0-4]\d))?\b/g, ' ').replace(/\b(ANO|MOD|FAB|COR|CHASSI|PLACA|RENAVAM)\b.*$/i, ' ');
  if (corTxt) resto = resto.replace(new RegExp(`\\b${corTxt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), ' ');
  resto = resto.replace(/^(VEICULO|VEÍCULO|AUTOMOVEL|AUTOMÓVEL|MOTOCICLETA|MOTO)\s+/i, '').replace(/\s+/g, ' ').trim();
  const partes = resto.split(/[ /]+/).filter(Boolean);
  const marcaTxt = partes.shift() || '';
  const marca = MARCAS[marcaTxt.toUpperCase()] || titulo(marcaTxt) || null;
  const modelo = partes.length ? titulo(partes.shift()) : null;
  const versao = partes.length ? partes.join(' ') : null;

  const tpVeic = vp ? tag(vp, 'tpVeic') : null; // 03 motoneta, 04 motocicleta, 05 triciclo, 06 automóvel...
  const categoria = ['02', '03', '04', '05'].includes(tpVeic) || /\b(MOTO|MOTOCICLETA|CG|TITAN|FAN|BIZ|POP|FACTOR|FAZER|XRE|BROS)\b/i.test(xProd) ? 'moto' : 'carro';
  const pot = vp ? tag(vp, 'pot') : null; const cil = vp ? tag(vp, 'cilin') : null;
  const campos = {
    categoria, marca, modelo, versao,
    chassi: vp ? (tag(vp, 'chassi') || '').toUpperCase() || null : null,
    numero_motor: vp ? tag(vp, 'nMotor') : null,
    ano_fab: vp ? Number(tag(vp, 'anoFab')) || null : anos[0] || null,
    ano_mod: vp ? Number(tag(vp, 'anoMod')) || null : anos[1] || anos[0] || null,
    cor: corTxt ? titulo(corTxt) : null,
    combustivel: vp ? COMB_NFE[tag(vp, 'tpComb')] || null : /\bFLEX\b/i.test(xProd) ? 'Flex' : null,
    motor: categoria === 'moto' && Number(cil) ? `${Number(cil)} cc` : Number(pot) ? `${Number(pot)} cv` : null,
    portas: null, condicao: vp && tag(vp, 'condVeic') === '1' && tag(vp, 'tpOp') === '1' ? 'novo' : null,
    placa: normPlaca(tag(inf, 'placa')) || null, // só aparece quando a nota informa o transporte do veículo
    nfe_chave: chave,
  };
  const lotacao = vp ? tag(vp, 'lota') : null;
  if (categoria === 'carro' && lotacao && Number(lotacao) >= 7) avisos.push(`Lotação de ${Number(lotacao)} lugares: confira a carroceria.`);
  const vProd = Number(tag(prod, 'vProd')) || null;
  const total = Number(tag(tag(inf, 'total'), 'vNF')) || null;
  const emissao = (tag(ide, 'dhEmi') || tag(ide, 'dEmi') || '').slice(0, 10) || null;
  // NF-e de entrada emitida pela própria loja (compra de pessoa física): o vendedor é o destinatário
  const st = getSettings();
  const cnpjLoja = so(st.notavia_cnpj || st.cnpj);
  const daLoja = cnpjLoja && emit && emit.doc === cnpjLoja;
  const vendedor = daLoja ? dest : emit;
  if (vendedor) { vendedor.papel = daLoja ? 'vendedor (destinatário da nota de entrada da loja)' : 'emitente da nota'; vendedor.existente = pessoaPorDoc(vendedor.doc); delete vendedor.doc; }
  return {
    origem: 'xml', campos, avisos, valor_compra: vProd || total, data_entrada: emissao,
    nfe: { chave, numero: tag(ide, 'nNF'), serie: tag(ide, 'serie'), emissao, natureza: ent(tag(ide, 'natOp')), valor: total, descricao: xProd },
    pessoa: vendedor && vendedor.nome ? vendedor : null,
  };
}

function rotas(api, can) {
  const receber = (req, res, next, fn) => upload.single('arquivo')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo grande demais (máximo 15 MB).' : 'Não foi possível receber o arquivo.' });
    if (!req.file) return res.status(400).json({ error: 'Selecione o arquivo.' });
    try {
      const r = await fn(req.file);
      r.duplicado = duplicado(r.campos.placa, r.campos.chassi);
      if (!req.user.perms.includes('custos')) delete r.valor_compra;
      res.json(r);
    } catch (e) { next(e); }
  });
  api.post('/veiculos/importar/documento', can('estoque'), (req, res, next) => receber(req, res, next, lerDocumento));
  api.post('/veiculos/importar/xml', can('estoque'), (req, res, next) => receber(req, res, next, async (f) => {
    if (!/xml/i.test(f.mimetype) && !/\.xml$/i.test(f.originalname || '')) throw erro('Envie o arquivo .xml da NF-e.');
    return lerXml(f.buffer);
  }));
  api.get('/veiculos/importar/status', can('estoque'), (req, res) => res.json({ ia: !!(getSettings().openai_api_key || process.env.OPENAI_API_KEY) }));
}

module.exports = { rotas, lerXml };
