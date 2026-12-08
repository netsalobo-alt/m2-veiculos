// Certificado digital A1 (ICP-Brasil) da loja: cadastro do .pfx e assinatura digital dos PDFs (PAdES).
// O arquivo fica em DATA_DIR/certificado (fora da pasta pública) e a senha só no banco: nenhuma das duas sai pela API.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const forge = require('node-forge');
const { SignPdf } = require('@signpdf/signpdf');
const { plainAddPlaceholder } = require('@signpdf/placeholder-plain');
const { Signer, SUBFILTER_ETSI_CADES_DETACHED } = require('@signpdf/utils');
const { db, DATA_DIR, getSettings } = require('./db');
const { bad } = require('./routes-cadastros');

const DIR = path.join(DATA_DIR, 'certificado');
const ARQ = path.join(DIR, 'loja.pfx');
const asn1 = forge.asn1;
const A = asn1.Class.UNIVERSAL, T = asn1.Type;
const OID = {
  data: '1.2.840.113549.1.7.1', signedData: '1.2.840.113549.1.7.2', sha256: '2.16.840.1.101.3.4.2.1', rsa: '1.2.840.113549.1.1.1',
  contentType: '1.2.840.113549.1.9.3', messageDigest: '1.2.840.113549.1.9.4', signingCertV2: '1.2.840.113549.1.9.16.2.47',
};
const oid = (o) => asn1.create(A, T.OID, false, asn1.oidToDer(o).getBytes());
const seq = (v) => asn1.create(A, T.SEQUENCE, true, v);
const set = (v) => asn1.create(A, T.SET, true, v);
const octet = (bytes) => asn1.create(A, T.OCTETSTRING, false, bytes);
const int = (n) => asn1.create(A, T.INTEGER, false, asn1.integerToDer(n).getBytes());
const nul = () => asn1.create(A, T.NULL, false, '');
const algSha256 = () => seq([oid(OID.sha256), nul()]);
const der = (node) => asn1.toDer(node).getBytes();
const sha256 = (bin) => crypto.createHash('sha256').update(Buffer.from(bin, 'binary')).digest().toString('binary');

// lê o .pfx: chave privada, certificado do titular e cadeia
function lerPfx(buf, senha) {
  let p12;
  try { p12 = forge.pkcs12.pkcs12FromAsn1(asn1.fromDer(buf.toString('binary')), false, senha || ''); } catch (e) {
    throw bad(/mac|password|invalid/i.test(e.message) ? 'Senha do certificado incorreta.' : 'Arquivo não parece ser um certificado A1 (.pfx ou .p12).');
  }
  const keyBag = (p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || [])[0]
    || (p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [])[0];
  const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []).map((b) => b.cert).filter(Boolean);
  if (!keyBag || !keyBag.key || !certs.length) throw bad('O certificado não tem a chave privada. Exporte o A1 com a chave (arquivo .pfx).');
  const key = keyBag.key;
  // o certificado do titular é o que tem a mesma chave pública da chave privada
  const titular = certs.find((c) => c.publicKey && c.publicKey.n && c.publicKey.n.equals(key.n)) || certs[0];
  return { key, cert: titular, cadeia: certs.filter((c) => c !== titular) };
}

function infoCert(cert) {
  const attr = (sn) => { const a = cert.subject.getField(sn); return a ? a.value : ''; };
  const iss = cert.issuer.getField('CN');
  const cn = attr('CN');
  const doc = (cn.match(/:(\d{11}|\d{14})$/) || [])[1] || '';
  return {
    titular: cn.replace(/:\d{11,14}$/, ''), documento: doc, emissor: iss ? iss.value : '',
    valido_de: cert.validity.notBefore.toISOString(), valido_ate: cert.validity.notAfter.toISOString(),
    serie: cert.serialNumber,
  };
}

let cache = null; // { mtime, senha, pfx }
function carregar() {
  const senha = getSettings().cert_senha;
  if (!fs.existsSync(ARQ) || senha == null) return null;
  const mtime = fs.statSync(ARQ).mtimeMs;
  if (cache && cache.mtime === mtime && cache.senha === senha) return cache.pfx;
  const pfx = lerPfx(fs.readFileSync(ARQ), senha);
  cache = { mtime, senha, pfx };
  return pfx;
}

function status() {
  const s = getSettings();
  if (!fs.existsSync(ARQ)) return { instalado: false, assinar: s.assinar_pdfs === '1' };
  try {
    const p = carregar();
    const info = infoCert(p.cert);
    const vencido = new Date(info.valido_ate) < new Date();
    return { instalado: true, ...info, vencido, dias_restantes: Math.floor((new Date(info.valido_ate) - Date.now()) / 86400000), assinar: s.assinar_pdfs === '1' };
  } catch (e) { return { instalado: true, erro: e.message, assinar: s.assinar_pdfs === '1' }; }
}
// a assinatura só é aplicada com certificado válido e a opção ligada
function ativo() {
  if (getSettings().assinar_pdfs !== '1') return null;
  try {
    const p = carregar();
    if (!p) return null;
    const agora = new Date();
    if (p.cert.validity.notAfter < agora || p.cert.validity.notBefore > agora) return null;
    return p;
  } catch (e) { return null; }
}

// CMS SignedData destacado no perfil PAdES (ETSI.CAdES.detached): content-type, message-digest e signing-certificate-v2
class SignerA1 extends Signer {
  constructor(pfx) { super(); this.pfx = pfx; }
  async sign(pdf) {
    const { key, cert, cadeia } = this.pfx;
    const certDer = der(forge.pki.certificateToAsn1(cert));
    const essCertIdV2 = seq([
      octet(sha256(certDer)),
      seq([seq([asn1.create(asn1.Class.CONTEXT_SPECIFIC, 4, true, [forge.pki.distinguishedNameToAsn1(cert.issuer)])]), asn1.create(A, T.INTEGER, false, forge.util.hexToBytes(cert.serialNumber))]),
    ]);
    const attrs = [
      seq([oid(OID.contentType), set([oid(OID.data)])]),
      seq([oid(OID.messageDigest), set([octet(sha256(pdf.toString('binary')))])]),
      seq([oid(OID.signingCertV2), set([seq([seq([essCertIdV2])])])]),
    ];
    // a assinatura é calculada sobre os atributos codificados como SET (DER)
    const attrsSet = Buffer.from(der(set(attrs)), 'binary');
    const assinatura = crypto.sign('sha256', attrsSet, crypto.createPrivateKey(forge.pki.privateKeyToPem(key))).toString('binary');
    const signerInfo = seq([
      int(1),
      seq([forge.pki.distinguishedNameToAsn1(cert.issuer), asn1.create(A, T.INTEGER, false, forge.util.hexToBytes(cert.serialNumber))]),
      algSha256(),
      asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, attrs),
      seq([oid(OID.rsa), nul()]),
      octet(assinatura),
    ]);
    const signedData = seq([
      int(1), set([algSha256()]), seq([oid(OID.data)]),
      asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [cert, ...cadeia].map((c) => forge.pki.certificateToAsn1(c))),
      set([signerInfo]),
    ]);
    const contentInfo = seq([oid(OID.signedData), asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [signedData])]);
    return Buffer.from(der(contentInfo), 'binary');
  }
}

// assina o PDF com o certificado da loja; sem certificado ativo, devolve o PDF como está
async function assinarPDF(buf, { motivo = 'Documento emitido pela loja' } = {}) {
  const p = ativo();
  if (!p) return buf;
  const s = getSettings();
  const comPlaceholder = plainAddPlaceholder({
    pdfBuffer: buf, reason: motivo, name: infoCert(p.cert).titular || s.razao_social || s.empresa_nome || 'Loja',
    location: [s.cidade, s.uf].filter(Boolean).join('/') || 'Brasil', contactInfo: s.email || '', signatureLength: 16384,
    subFilter: SUBFILTER_ETSI_CADES_DETACHED, appName: 'M2 Seminovos',
  });
  return new SignPdf().sign(comPlaceholder, new SignerA1(p));
}
const assinaturaAtiva = () => !!ativo();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 64 * 1024, files: 1 } });

function rotas(api, can) {
  const admin = (req) => { if (req.user.perfil !== 'admin') throw bad('Apenas administradores podem gerenciar o certificado digital.', 403); };
  api.get('/certificado', can('config'), (req, res) => res.json(status()));
  api.post('/certificado', can('config'), upload.single('arquivo'), (req, res) => {
    admin(req);
    if (!req.file) throw bad('Selecione o arquivo do certificado (.pfx ou .p12).');
    const senha = String((req.body || {}).senha || '');
    const p = lerPfx(req.file.buffer, senha);
    const info = infoCert(p.cert);
    if (new Date(info.valido_ate) < new Date()) throw bad(`Este certificado venceu em ${new Date(info.valido_ate).toLocaleDateString('pt-BR')}.`);
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(ARQ, req.file.buffer, { mode: 0o600 });
    const up = db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    db.transaction(() => { up.run('cert_senha', senha); up.run('assinar_pdfs', '1'); })();
    cache = null;
    res.json(status());
  });
  api.put('/certificado/assinar', can('config'), (req, res) => {
    admin(req);
    db.prepare("INSERT INTO settings(key,value) VALUES ('assinar_pdfs',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(req.body && req.body.ativo ? '1' : '0');
    res.json(status());
  });
  api.delete('/certificado', can('config'), (req, res) => {
    admin(req);
    try { fs.rmSync(ARQ, { force: true }); } catch (e) { /* já removido */ }
    db.prepare("DELETE FROM settings WHERE key='cert_senha'").run();
    cache = null;
    res.json(status());
  });
}

module.exports = { rotas, assinarPDF, assinaturaAtiva, status, lerPfx };
