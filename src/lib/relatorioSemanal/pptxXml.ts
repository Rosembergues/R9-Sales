/**
 * Peças para editar o XML de um .pptx sem estragar a formatação: troca só o texto
 * e a cor das "runs" que já existem no modelo.
 *
 * Usa DOMParser/XMLSerializer do navegador (nos testes, uma implementação compatível).
 */

export const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  c: 'http://schemas.openxmlformats.org/drawingml/2006/chart',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
} as const;

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

export function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const erro = doc.getElementsByTagName('parsererror')[0];
  if (erro) throw new Error(`XML inválido no modelo: ${erro.textContent ?? ''}`);
  return doc;
}

export function serializeXml(doc: Document): string {
  const s = new XMLSerializer().serializeToString(doc);
  return s.startsWith('<?xml') ? s : `${XML_DECL}\n${s}`;
}

/** Filhos diretos com o nome (namespace + nome local). */
export function kids(el: Element, ns: string, local: string): Element[] {
  const out: Element[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).namespaceURI === ns && (n as Element).localName === local) out.push(n as Element);
  }
  return out;
}

export const kid = (el: Element, ns: string, local: string): Element | undefined => kids(el, ns, local)[0];

export const all = (el: Element | Document, ns: string, local: string): Element[] =>
  Array.from(el.getElementsByTagNameNS(ns, local));

/** Forma do slide pelo nome (o "nome" do Painel de Seleção do PowerPoint). */
export function shapeByName(doc: Document, name: string): Element {
  for (const nv of all(doc, NS.p, 'cNvPr')) {
    if (nv.getAttribute('name') === name) {
      // p:cNvPr → p:nvSpPr / p:nvGraphicFramePr / p:nvPicPr → a forma
      const shape = nv.parentNode?.parentNode as Element | null;
      if (shape) return shape;
    }
  }
  throw new Error(`O modelo do PowerPoint não tem a forma "${name}". O arquivo modelo pode ter mudado.`);
}

function setColor(rPr: Element, hex: string) {
  const doc = rPr.ownerDocument;
  let fill = kid(rPr, NS.a, 'solidFill');
  if (!fill) {
    fill = doc.createElementNS(NS.a, 'a:solidFill');
    // solidFill vem antes de fontes/hiperlinks dentro de rPr
    rPr.insertBefore(fill, rPr.firstChild);
  }
  while (fill.firstChild) fill.removeChild(fill.firstChild);
  const clr = doc.createElementNS(NS.a, 'a:srgbClr');
  clr.setAttribute('val', hex);
  fill.appendChild(clr);
}

const DEFAULT_RPR = { sz: '1200', b: '0', color: '1F2937' };

/** Troca o texto de um parágrafo, mantendo o estilo da 1ª run (as outras runs saem). */
export function setParagraph(p: Element, text: string, color?: string) {
  const doc = p.ownerDocument;
  const runs = kids(p, NS.a, 'r');
  let run = runs[0];
  if (!run) {
    run = doc.createElementNS(NS.a, 'a:r');
    const rPr = doc.createElementNS(NS.a, 'a:rPr');
    rPr.setAttribute('lang', 'pt-BR');
    rPr.setAttribute('sz', DEFAULT_RPR.sz);
    rPr.setAttribute('b', DEFAULT_RPR.b);
    run.appendChild(rPr);
    setColor(rPr, DEFAULT_RPR.color);
    run.appendChild(doc.createElementNS(NS.a, 'a:t'));
    const end = kid(p, NS.a, 'endParaRPr');
    p.insertBefore(run, end ?? null);
  }
  for (const extra of runs.slice(1)) p.removeChild(extra);
  for (const br of kids(p, NS.a, 'br')) p.removeChild(br);
  const t = kid(run, NS.a, 't')!;
  t.textContent = text;
  if (color) {
    let rPr = kid(run, NS.a, 'rPr');
    if (!rPr) {
      rPr = doc.createElementNS(NS.a, 'a:rPr');
      run.insertBefore(rPr, run.firstChild);
    }
    setColor(rPr, color);
  }
}

function txBody(el: Element): Element {
  const body = all(el, NS.p, 'txBody')[0] ?? all(el, NS.a, 'txBody')[0];
  if (!body) throw new Error('Forma sem texto no modelo do PowerPoint.');
  return body;
}

/** Troca o texto de uma caixa (um parágrafo por item; parágrafos que sobram saem). */
export function setText(shape: Element, lines: string | string[], color?: string) {
  const body = txBody(shape);
  const paras = kids(body, NS.a, 'p');
  const list = Array.isArray(lines) ? lines : [lines];
  list.forEach((line, i) => {
    let p = paras[i];
    if (!p) {
      p = paras[paras.length - 1].cloneNode(true) as Element;
      body.appendChild(p);
    }
    setParagraph(p, line, color);
  });
  for (const extra of paras.slice(list.length)) body.removeChild(extra);
}

/** Troca o texto de cada run, na ordem (para caixas como "+" "4" com estilos separados). */
export function setRuns(shape: Element, texts: string[], color?: string) {
  const runs = all(txBody(shape), NS.a, 'r');
  texts.forEach((txt, i) => {
    const r = runs[i];
    if (!r) return;
    kid(r, NS.a, 't')!.textContent = txt;
    if (color) {
      let rPr = kid(r, NS.a, 'rPr');
      if (!rPr) {
        rPr = r.ownerDocument.createElementNS(NS.a, 'a:rPr');
        r.insertBefore(rPr, r.firstChild);
      }
      setColor(rPr, color);
    }
  });
}

// --- Tabelas ---------------------------------------------------------------

export const tableRows = (frame: Element): Element[] => {
  const tbl = all(frame, NS.a, 'tbl')[0];
  if (!tbl) throw new Error('Tabela não encontrada no modelo do PowerPoint.');
  return kids(tbl, NS.a, 'tr');
};

export const rowCells = (tr: Element): Element[] => kids(tr, NS.a, 'tc');

export function setCell(tc: Element, text: string, color?: string) {
  const body = kid(tc, NS.a, 'txBody')!;
  const paras = kids(body, NS.a, 'p');
  setParagraph(paras[0], text, color);
  for (const extra of paras.slice(1)) body.removeChild(extra);
}

export function setCellFill(tc: Element, hex: string) {
  const tcPr = kid(tc, NS.a, 'tcPr');
  if (!tcPr) return;
  const fill = kid(tcPr, NS.a, 'solidFill');
  const clr = fill && kid(fill, NS.a, 'srgbClr');
  if (clr) clr.setAttribute('val', hex);
}

/**
 * Deixa a tabela com `count` linhas de dados entre o cabeçalho e o rodapé, copiando as
 * linhas do modelo (alternando as duas primeiras). Ajusta a altura do quadro.
 */
export function resizeTableBody(frame: Element, opts: { header: number; footer: number; count: number }): Element[] {
  const rows = tableRows(frame);
  const tbl = rows[0].parentNode as Element;
  const body = rows.slice(opts.header, rows.length - opts.footer);
  if (!body.length) throw new Error('Tabela do modelo sem linhas de dados.');
  const modelos = body.slice(0, 2);
  const antesDe = opts.footer > 0 ? rows[rows.length - opts.footer] : null;
  for (const r of body) tbl.removeChild(r);
  const novas: Element[] = [];
  for (let i = 0; i < opts.count; i++) {
    const tr = modelos[i % modelos.length].cloneNode(true) as Element;
    // Cada linha precisa de um id próprio (extensão do Office 2016).
    for (const id of all(tr, 'http://schemas.microsoft.com/office/drawing/2014/main', 'rowId')) {
      id.setAttribute('val', String(20000 + i));
    }
    tbl.insertBefore(tr, antesDe);
    novas.push(tr);
  }
  const total = tableRows(frame).reduce((s, r) => s + Number(r.getAttribute('h') || 0), 0);
  const ext = all(frame, NS.p, 'xfrm')[0] && kid(all(frame, NS.p, 'xfrm')[0], NS.a, 'ext');
  if (ext && total > 0) ext.setAttribute('cy', String(total));
  return novas;
}
