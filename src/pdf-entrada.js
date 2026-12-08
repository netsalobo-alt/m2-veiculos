// PDF da vistoria de entrada (checklist do veículo): preenchido com o que foi marcado no sistema
// ou em branco, para imprimir e marcar à mão no pátio.
const PDFDocument = require('pdfkit');
const { getSettings } = require('./db');
const { dataBR } = require('./util');
const { header, footer, toBuffer, INK, MUTED, GOLD, LINE } = require('./pdf');

const SIT = { ok: 'OK', avaria: 'Avaria', falta: 'Falta', na: 'N/A' };
const COMB = { reserva: 'Reserva', '1/4': '1/4', '1/2': '1/2', '3/4': '3/4', cheio: 'Cheio' };

// contorno simples (vista de cima) para marcar avarias à mão
function desenhoCarro(doc, x, y, w, h, moto) {
  doc.save().lineWidth(1).strokeColor(INK);
  if (moto) {
    const cx = x + w / 2;
    doc.ellipse(cx, y + 18, 14, 18).stroke();              // roda dianteira
    doc.ellipse(cx, y + h - 18, 14, 18).stroke();          // roda traseira
    doc.roundedRect(cx - 16, y + 40, 32, h - 80, 10).stroke(); // tanque + banco
    doc.moveTo(cx - 40, y + 44).lineTo(cx + 40, y + 44).stroke(); // guidão
  } else {
    doc.roundedRect(x + 18, y, w - 36, h, 26).stroke();                  // carroceria
    doc.roundedRect(x + 30, y + h * 0.2, w - 60, h * 0.16, 6).stroke();   // para-brisa
    doc.roundedRect(x + 30, y + h * 0.38, w - 60, h * 0.3, 4).stroke();   // teto
    doc.roundedRect(x + 30, y + h * 0.7, w - 60, h * 0.11, 6).stroke();   // vidro traseiro
    [[x + 4, y + h * 0.12], [x + w - 18, y + h * 0.12], [x + 4, y + h * 0.72], [x + w - 18, y + h * 0.72]]
      .forEach(([rx, ry]) => doc.roundedRect(rx, ry, 14, h * 0.14, 4).stroke()); // rodas
  }
  doc.font('Helvetica').fontSize(7).fillColor(MUTED);
  doc.text('FRENTE', x, y - 11, { width: w, align: 'center' });
  doc.text('TRASEIRA', x, y + h + 3, { width: w, align: 'center' });
  doc.restore();
}

async function vistoriaPDF({ veiculo: v, vistoria, grupos, branco, proprietario }) {
  const s = getSettings();
  const doc = new PDFDocument({ size: 'A4', margins: { top: 106, left: 36, right: 36, bottom: 52 }, bufferPages: true, info: { Title: 'Checklist de vistoria' } });
  const left = doc.page.margins.left, width = doc.page.width - left - doc.page.margins.right;
  const vs = branco ? {} : (vistoria || {});
  const itens = vs.itens || {};
  const moto = v.categoria === 'moto';

  doc.font('Helvetica-Bold').fontSize(14).fillColor(INK).text('CHECKLIST DE VISTORIA DO VEÍCULO', left, doc.y, { width, align: 'center' });
  doc.moveDown(0.6);

  // quadro de identificação
  const campos = [
    ['Veículo', [v.marca, v.modelo, v.versao].filter(Boolean).join(' ')], ['Placa', v.placa], ['Ano', v.ano_fab || v.ano_mod ? `${v.ano_fab || ''}/${v.ano_mod || ''}` : ''], ['Cor', v.cor],
    ['Chassi', v.chassi], ['RENAVAM', v.renavam], ['Proprietário', proprietario], ['Data', branco ? '' : dataBR(vs.data || v.data_entrada)],
    ['Km', branco || vs.km == null ? '' : Number(vs.km).toLocaleString('pt-BR')], ['Combustível', branco ? '' : COMB[vs.combustivel] || ''], ['Responsável', branco ? '' : vs.responsavel], ['Condutor', branco ? '' : v.condutor_entrada],
  ];
  const cols = 4, cw = width / cols, rh = 26;
  let y0 = doc.y;
  campos.forEach(([k, val], i) => {
    const x = left + (i % cols) * cw, y = y0 + Math.floor(i / cols) * rh;
    doc.rect(x, y, cw, rh).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.font('Helvetica').fontSize(6.5).fillColor(MUTED).text(k.toUpperCase(), x + 4, y + 3, { width: cw - 8 });
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(INK).text(String(val || ''), x + 4, y + 12, { width: cw - 8, height: 11, ellipsis: true, lineBreak: false });
  });
  doc.y = y0 + Math.ceil(campos.length / cols) * rh + 10;

  // itens em duas colunas, com as quatro situações para marcar
  const colW = (width - 14) / 2;
  const boxW = 26, nomeW = colW - boxW * 4;
  const cabec = (x, y) => {
    doc.rect(x, y, colW, 14).fill('#f2f2f4');
    doc.font('Helvetica-Bold').fontSize(6.5).fillColor(INK).text('ITEM', x + 4, y + 4, { width: nomeW - 8 });
    ['OK', 'AVARIA', 'FALTA', 'N/A'].forEach((l, i) => doc.text(l, x + nomeW + i * boxW, y + 4, { width: boxW, align: 'center' }));
  };
  const linhas = [];
  grupos.forEach((g) => { linhas.push({ grupo: g.nome }); g.itens.forEach((it) => linhas.push({ it })); });
  const metade = Math.ceil(linhas.length / 2);
  const colunas = [linhas.slice(0, metade), linhas.slice(metade)];
  const yIni = doc.y;
  let yMax = yIni;
  colunas.forEach((col, ci) => {
    const x = left + ci * (colW + 14);
    let y = yIni;
    cabec(x, y); y += 15;
    col.forEach((l) => {
      if (l.grupo) {
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor(GOLD).text(l.grupo.toUpperCase(), x + 4, y + 4, { width: colW - 8 });
        y += 14; return;
      }
      const sit = (itens[l.it] || {}).s;
      doc.font('Helvetica').fontSize(7.5).fillColor(INK).text(l.it, x + 4, y + 3, { width: nomeW - 8, height: 10, ellipsis: true, lineBreak: false });
      ['ok', 'avaria', 'falta', 'na'].forEach((k, i) => {
        const bx = x + nomeW + i * boxW + boxW / 2 - 4;
        doc.rect(bx, y + 2, 8, 8).lineWidth(0.6).strokeColor(INK).stroke();
        if (sit === k) doc.font('Helvetica-Bold').fontSize(8).fillColor(INK).text('X', bx + 1.3, y + 2.3, { width: 8, lineBreak: false });
      });
      doc.moveTo(x, y + 12.5).lineTo(x + colW, y + 12.5).lineWidth(0.3).strokeColor(LINE).stroke();
      y += 13;
    });
    yMax = Math.max(yMax, y);
  });
  doc.y = yMax + 12;

  // avarias: desenho + anotações
  if (doc.y + 165 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  const yA = doc.y;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text('AVARIAS (marque no desenho)', left, yA);
  desenhoCarro(doc, left + 30, yA + 26, 100, 118, moto);
  const xo = left + 170, wo = width - 170;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text('DESCRIÇÃO DAS AVARIAS E OBSERVAÇÕES', xo, yA);
  const notas = branco ? '' : [
    ...Object.entries(itens).filter(([, x]) => x && x.s && x.s !== 'ok' && x.s !== 'na').map(([k, x]) => `• ${k}: ${SIT[x.s]}${x.obs ? ' – ' + x.obs : ''}`),
    vs.avarias ? vs.avarias : '', vs.observacoes ? `Obs.: ${vs.observacoes}` : '',
  ].filter(Boolean).join('\n');
  doc.rect(xo, yA + 14, wo, 132).lineWidth(0.5).strokeColor(LINE).stroke();
  if (notas) doc.font('Helvetica').fontSize(8).fillColor(INK).text(notas, xo + 6, yA + 20, { width: wo - 12, height: 120, ellipsis: true });
  else for (let i = 1; i <= 6; i++) doc.moveTo(xo + 6, yA + 14 + i * 19).lineTo(xo + wo - 6, yA + 14 + i * 19).lineWidth(0.3).strokeColor(LINE).stroke();
  doc.y = yA + 160;

  // declaração e assinaturas
  if (doc.y + 90 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('As partes conferiram o veículo e concordam com o estado registrado acima na data da vistoria.', left, doc.y, { width });
  const ys = doc.y + 36, w = (width - 40) / 2;
  [[left, s.razao_social || s.empresa_nome, 'LOJA / VISTORIADOR'], [left + w + 40, proprietario || '', 'PROPRIETÁRIO(A) / ENTREGADOR(A)']].forEach(([x, nome, sub]) => {
    doc.moveTo(x, ys).lineTo(x + w, ys).lineWidth(0.7).strokeColor(INK).stroke();
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(INK).text(nome, x, ys + 4, { width: w, align: 'center' });
    doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(sub, x, doc.y + 1, { width: w, align: 'center' });
  });

  const pages = doc.bufferedPageRange();
  for (let i = pages.start; i < pages.start + pages.count; i++) { doc.switchToPage(i); header(doc, s); }
  footer(doc, `${s.empresa_nome || ''} · Checklist de vistoria${branco ? ' (em branco)' : ''} · ${[v.marca, v.modelo].filter(Boolean).join(' ')} ${v.placa || ''}`);
  return toBuffer(doc);
}

module.exports = { vistoriaPDF };
