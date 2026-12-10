/**
 * Preenche o modelo "Resultados de Captação" (PowerPoint) com os dados do sistema
 * (importação diária do Power BI e vendas do site).
 *
 * Ordem dos slides no modelo:
 *   1 capa · 2-4, 5-7, 8-10 = três blocos (Funil, Ranking, Curva) de uma BU/período cada ·
 *   11 Curso Técnico · 12 Rank de boletos · 13 encerramento.
 * Qualquer BU pode ir em qualquer bloco. Bloco, slide técnico ou de boletos sem dados sai
 * do arquivo (melhor faltar um slide do que mostrar número da semana passada).
 * Do modelo saem também as linhas CLAS e SAVA do funil e a série AA-1 da curva,
 * que não vêm do sistema.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { buildXlsx } from '../simpleXlsx';
import { parseLocalIso } from '../dates';
import { faixaDoPercentual, limitesAtuais, type FaixaCor } from '../limites';
import { BU_LABEL, norm, shortPeriod } from './labels';
import {
  NS, all, kid, kids, parseXml, resizeTableBody, rowCells, serializeXml, setCell, setCellFill,
  setRuns, setText, shapeByName, tableRows,
} from './pptxXml';
import type {
  BoletosRanking, BuGroup, CurvaAcumulada, CurvaData, FunilData, FunilRow, Num, RankingData,
  RelatorioData, TecnicoData,
} from './types';

export const COR = {
  verde: '1A8F52',
  ambar: 'C27C0E',
  vermelho: 'CF3F3F',
  texto: '1F2937',
  marinho: '0D1D51',
  branco: 'FFFFFF',
  zebra: 'F6F8FB',
  destaque: 'DDF1F3',
} as const;

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// --- Formatação ------------------------------------------------------------

const VAZIO = '–';
export const fmtInt = (v: Num) => (v === null ? VAZIO : Math.round(v).toLocaleString('pt-BR'));
export const fmtPct = (v: Num) => (v === null ? VAZIO : `${Math.round(v)}%`);
export const fmtPct1 = (v: Num) => (v === null ? VAZIO : `${v.toFixed(1).replace('.', ',')}%`);
export const fmtDec1 = (v: Num) => (v === null ? VAZIO : v.toFixed(1).replace('.', ','));

/** Verde, âmbar ou vermelho pelo % da meta; faixas em Configurações → Limites e Alertas (padrão 100% e 80%). */
export const corDaMeta = (pct: number, faixa: FaixaCor = limitesAtuais().relatorio) =>
  ({ verde: COR.verde, amarelo: COR.ambar, vermelho: COR.vermelho })[faixaDoPercentual(pct, faixa)];
const corDoSinal = (v: Num, neutra: string) => (v === null || v === 0 ? neutra : v > 0 ? COR.verde : COR.vermelho);

/** "30 de novembro de 2026" (`maiuscula` = "30 de Novembro de 2026"). */
export function dataPorExtenso(iso: string, maiuscula = false) {
  const d = parseLocalIso(iso);
  const mes = MESES[d.getMonth()];
  return `${d.getDate()} de ${maiuscula ? mes.charAt(0).toUpperCase() + mes.slice(1) : mes} de ${d.getFullYear()}`;
}

const isR9 = (unidade: string) => /R9|TAQUARA/.test(norm(unidade));

// --- Pacote (zip) ----------------------------------------------------------

type Files = Record<string, Uint8Array>;

const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const relsOf = (path: string) => `${dirOf(path)}_rels/${path.slice(path.lastIndexOf('/') + 1)}.rels`;

/** Resolve "../media/image6.png" a partir de "ppt/slides/slide4.xml". */
function resolveTarget(fromPart: string, target: string): string {
  const parts = (dirOf(fromPart) + target).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

class Package {
  private docs = new Map<string, Document>();
  constructor(public files: Files) {}

  xml(path: string): Document {
    let d = this.docs.get(path);
    if (!d) {
      const bytes = this.files[path];
      if (!bytes) throw new Error(`O modelo do PowerPoint não tem "${path}".`);
      d = parseXml(strFromU8(bytes));
      this.docs.set(path, d);
    }
    return d;
  }

  /** Relações de uma parte: id → caminho completo. */
  rels(path: string): Map<string, string> {
    const out = new Map<string, string>();
    const rp = relsOf(path);
    if (!this.files[rp]) return out;
    for (const r of all(this.xml(rp), NS.rel, 'Relationship')) {
      if (r.getAttribute('TargetMode') === 'External') continue;
      out.set(r.getAttribute('Id')!, resolveTarget(path, r.getAttribute('Target')!));
    }
    return out;
  }

  /** Remove partes que nada mais referencia (slides retirados, imagens deles...). */
  prune() {
    const vivos = new Set<string>(['[Content_Types].xml', '_rels/.rels']);
    const fila = ['_rels/.rels'];
    const visitar = (part: string) => {
      if (vivos.has(part) || !this.files[part]) return;
      vivos.add(part);
      const rp = relsOf(part);
      if (this.files[rp]) {
        vivos.add(rp);
        fila.push(part);
      }
    };
    // As relações do pacote ficam em _rels/.rels (parte "raiz" vazia).
    for (const r of all(this.xml('_rels/.rels'), NS.rel, 'Relationship')) {
      if (r.getAttribute('TargetMode') !== 'External') visitar(resolveTarget('', r.getAttribute('Target')!.replace(/^\//, '')));
    }
    while (fila.length) {
      const part = fila.shift()!;
      if (part === '_rels/.rels') continue;
      for (const alvo of this.rels(part).values()) visitar(alvo);
    }
    const removiveis = /^ppt\/(slides|media|charts|embeddings|notesSlides)\//;
    const ct = this.xml('[Content_Types].xml');
    for (const path of Object.keys(this.files)) {
      if (vivos.has(path) || !removiveis.test(path)) continue;
      delete this.files[path];
      this.docs.delete(path);
      for (const o of all(ct, NS.ct, 'Override')) {
        if (o.getAttribute('PartName') === `/${path}`) o.parentNode!.removeChild(o);
      }
    }
  }

  save(): Uint8Array {
    for (const [path, doc] of this.docs) {
      if (this.files[path]) this.files[path] = strToU8(serializeXml(doc));
    }
    // Imagens e planilhas já são comprimidas: guardar sem recompressão.
    const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
    for (const [path, bytes] of Object.entries(this.files)) {
      entries[path] = [bytes, { level: /\.(png|jpe?g|emf|xlsx|bin)$/i.test(path) ? 0 : 6 }];
    }
    return zipSync(entries);
  }
}

// --- Slides ----------------------------------------------------------------

function slideOrder(pkg: Package): { sldId: Element; path: string }[] {
  const pres = pkg.xml('ppt/presentation.xml');
  const rels = pkg.rels('ppt/presentation.xml');
  const lst = all(pres, NS.p, 'sldIdLst')[0];
  return kids(lst, NS.p, 'sldId').map((sldId) => ({
    sldId,
    path: rels.get(sldId.getAttributeNS(NS.r, 'id') ?? sldId.getAttribute('r:id') ?? '')!,
  }));
}

function removeSlide(pkg: Package, slide: { sldId: Element; path: string }) {
  const rid = slide.sldId.getAttributeNS(NS.r, 'id') ?? slide.sldId.getAttribute('r:id');
  slide.sldId.parentNode!.removeChild(slide.sldId);
  const relsDoc = pkg.xml('ppt/_rels/presentation.xml.rels');
  for (const r of all(relsDoc, NS.rel, 'Relationship')) {
    if (r.getAttribute('Id') === rid) r.parentNode!.removeChild(r);
  }
}

const titleOf = (doc: Document) => (all(shapeByName(doc, 'Title 1'), NS.a, 't').map((t) => t.textContent).join('') || '').toUpperCase();

function fillCover(doc: Document, dataIso: string) {
  setText(shapeByName(doc, 'Data'), dataPorExtenso(dataIso, true));
}

function fillClosing(doc: Document, dataIso: string) {
  setText(shapeByName(doc, 'TextBox 13'), dataPorExtenso(dataIso));
}

function r9Row(ranking: RankingData | undefined) {
  if (!ranking) return null;
  const i = ranking.rows.findIndex((r) => isR9(r.unidade));
  return i < 0 ? null : { row: ranking.rows[i], pos: i + 1 };
}

/** Linha de cada etapa na tabela do modelo (as linhas 3 = CLAS e 6 = SAVA saem). */
const FUNIL_TABELA: [keyof FunilData['rows'], number][] = [
  ['INSC', 2], ['M.FIN', 4], ['M.ACAD', 5],
];
const FUNIL_LINHAS_REMOVIDAS = [6, 3];

const FONTE_SISTEMA = 'Fonte: R9 Hub · importação diária do Power BI · campus R9 - Taquara';

function removeElement(el: Element | undefined) {
  el?.parentNode?.removeChild(el);
}

/** Move uma forma na horizontal (EMU). */
function shiftX(shape: Element, dx: number) {
  const off = kid(all(shape, NS.a, 'xfrm')[0], NS.a, 'off');
  if (off) off.setAttribute('x', String(Number(off.getAttribute('x')) + dx));
}

function fillFunil(doc: Document, g: BuGroup) {
  const f = g.funil!;
  const fin = f.rows['M.FIN'];
  const acad = f.rows['M.ACAD'];
  setText(shapeByName(doc, 'Title 1'), `FUNIL – ${BU_LABEL[g.bu]} ${shortPeriod(g.period)}`);
  setText(shapeByName(doc, 'TextBox 4'), fmtInt(fin.atual));
  setText(shapeByName(doc, 'TextBox 5'), `meta final ${fmtInt(fin.finalMeta)}`);
  setText(shapeByName(doc, 'TextBox 8'), fmtPct(fin.finalPctMeta));
  setText(shapeByName(doc, 'TextBox 11'), `${fmtPct(fin.pctMeta)} da meta até a data (${fmtInt(fin.meta)})`);
  setText(shapeByName(doc, 'TextBox 14'), fmtPct(fin.finalPctAa));
  setText(shapeByName(doc, 'TextBox 15'), `AA no fechamento: ${fmtInt(fin.finalAa)}`);
  setText(shapeByName(doc, 'TextBox 22'), fmtInt(acad.atual));
  setText(shapeByName(doc, 'TextBox 23'), `${fmtPct(acad.finalPctMeta)} da meta · ${fmtPct(acad.finalPctAa)} vs. AA`);

  // Barra de progresso da meta final: a parte colorida tem a largura do %.
  const trilho = kid(all(shapeByName(doc, 'Rounded Rectangle 9'), NS.a, 'xfrm')[0], NS.a, 'ext')!;
  const barra = kid(all(shapeByName(doc, 'Rounded Rectangle 10'), NS.a, 'xfrm')[0], NS.a, 'ext')!;
  const frac = Math.max(0, Math.min(1, (fin.finalPctMeta ?? 0) / 100));
  barra.setAttribute('cx', String(Math.round(Number(trilho.getAttribute('cx')) * frac)));

  const r9 = r9Row(g.ranking);
  const evolucao = shapeByName(doc, 'TextBox 18');
  if (r9 && r9.row.varD7 !== null) {
    const v = r9.row.varD7;
    setRuns(evolucao, [v > 0 ? '+' : v < 0 ? '−' : '', String(Math.abs(Math.round(v)))], corDoSinal(v, COR.marinho));
  } else {
    setText(evolucao, VAZIO, COR.marinho);
  }

  setText(shapeByName(doc, 'TextBox 26'), `${FONTE_SISTEMA} · evolução em 7 dias: Ranking Unidades (Real – D-7)`);

  const rows = tableRows(shapeByName(doc, 'Tabela Funil'));
  for (const [etapa, idx] of FUNIL_TABELA) {
    const r: FunilRow = f.rows[etapa];
    const cells = rowCells(rows[idx]);
    const valores: [Num, (v: Num) => string][] = [
      [r.anterior, fmtInt], [r.meta, fmtInt], [r.atual, fmtInt], [r.pctMeta, fmtPct], [r.pctAa, fmtPct],
      [r.convAa, fmtPct], [r.convMeta, fmtPct], [r.convAtual, fmtPct],
      [r.finalAa, fmtInt], [r.finalMeta, fmtInt], [r.finalAtual, fmtInt], [r.finalPctMeta, fmtPct], [r.finalPctAa, fmtPct],
    ];
    valores.forEach(([v, fmt], i) => {
      let cor: string = COR.texto;
      if (i === 3 && v !== null && (r.meta ?? 0) > 0) cor = corDaMeta(v);
      if (i === 7 && v !== null && (r.convMeta ?? 0) > 0) cor = v >= r.convMeta! ? COR.verde : COR.vermelho;
      setCell(cells[i + 1], fmt(v), cor);
    });
  }
  for (const idx of FUNIL_LINHAS_REMOVIDAS) removeElement(rows[idx]);
}

function fillRanking(doc: Document, g: BuGroup) {
  const rk = g.ranking!;
  const n = rk.rows.length;
  const r9 = r9Row(rk);
  if (!r9) throw new Error(`O ranking da ${BU_LABEL[g.bu]} ${g.period} não tem a unidade R9 - Taquara.`);
  setText(shapeByName(doc, 'Title 1'), `RANK DE UNIDADES – ${BU_LABEL[g.bu]} FIN. ${shortPeriod(g.period)}`);
  setText(shapeByName(doc, 'TextBox 4'), `${r9.pos}º de ${n}`);
  setText(shapeByName(doc, 'TextBox 7'), fmtPct1(r9.row.pctMeta));
  setText(shapeByName(doc, 'TextBox 10'), r9.row.rkn === null ? VAZIO : `${r9.row.rkn}º de ${n}`);
  setText(shapeByName(doc, 'TextBox 13'), fmtInt(r9.row.real));
  const v = r9.row.varD7 ?? 0;
  setRuns(shapeByName(doc, 'TextBox 16'), [v > 0 ? '+' : v < 0 ? '−' : '', String(Math.abs(Math.round(v)))]);
  setText(shapeByName(doc, 'TextBox 19'), 'Fonte: R9 Hub · importação diária do Ranking Unidades · Mat. Fin. x Unidade · polo próprio');

  const frame = shapeByName(doc, 'Tabela Ranking');
  const linhas = resizeTableBody(frame, { header: 1, footer: 1, count: n });
  rk.rows.forEach((r, i) => {
    const cells = rowCells(linhas[i]);
    const fundo = isR9(r.unidade) ? COR.destaque : i % 2 === 0 ? COR.branco : COR.zebra;
    for (const c of cells) setCellFill(c, fundo);
    const mov = r.movimento > 0 ? ['▲', COR.verde] : r.movimento < 0 ? ['▼', COR.vermelho] : ['–', COR.ambar];
    setCell(cells[0], String(i + 1), COR.texto);
    setCell(cells[1], r.unidade, COR.texto);
    setCell(cells[2], mov[0], mov[1]);
    setCell(cells[3], fmtInt(r.rkn), COR.texto);
    setCell(cells[4], fmtInt(r.aa), COR.texto);
    setCell(cells[5], fmtInt(r.d7), COR.texto);
    setCell(cells[6], fmtInt(r.real), COR.texto);
    setCell(cells[7], fmtInt(r.varD7), COR.texto);
    setCell(cells[8], fmtInt(r.meta), COR.texto);
    setCell(cells[9], fmtPct1(r.pctAa), COR.texto);
    setCell(cells[10], fmtPct1(r.pctMetaD7), COR.texto);
    setCell(cells[11], fmtPct1(r.pctMeta), r.pctMeta === null ? COR.texto : corDaMeta(r.pctMeta));
    setCell(cells[12], fmtDec1(r.pp), corDoSinal(r.pp, COR.texto));
  });
  const rows = tableRows(frame);
  const t = rk.total;
  const totais = rowCells(rows[rows.length - 1]);
  [fmtInt(t.aa), fmtInt(t.d7), fmtInt(t.real), fmtInt(t.varD7), fmtInt(t.meta), fmtPct1(t.pctAa), fmtPct1(t.pctMetaD7), fmtPct1(t.pctMeta), fmtDec1(t.pp)]
    .forEach((txt, i) => setCell(totais[i + 4], txt));
}

/** Os 7 dias (segunda a domingo) da semana que aparece no slide da curva. */
export function semanaDe(iso: string): string[] {
  const d = parseLocalIso(iso);
  const dow = d.getDay();
  const seg = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (dow === 0 ? -6 : 1 - dow), 12);
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(seg.getFullYear(), seg.getMonth(), seg.getDate() + i, 12);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  });
}

const ddmmaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

function textoAcad(acad: CurvaData['acad']) {
  if (!acad.meta) return 'Sem meta de mat. acadêmica carregada no painel';
  const real = acad.realizado ?? 0;
  const pct = acad.pctMeta ?? (real / acad.meta) * 100;
  return `Mat. acadêmicas: ${fmtInt(real)} de ${fmtInt(acad.meta)} (${fmtPct(pct)} da meta final)`;
}

async function fillCurva(
  pkg: Package,
  slidePath: string,
  doc: Document,
  g: BuGroup,
  opts: { semana: string[]; dataIso: string; renderCurve: (c: CurvaAcumulada) => Promise<Uint8Array> },
) {
  const c = g.curva!;
  setText(shapeByName(doc, 'Title 1'), `CURVA ${BU_LABEL[g.bu]} ${shortPeriod(g.period)}`);
  setText(shapeByName(doc, 'TextBox 30'), textoAcad(c.acad));
  setText(
    shapeByName(doc, 'TextBox 31'),
    c.fonte === 'excel'
      ? 'Fonte: Power BI · Curva Funil (importação de metas do R9 Hub) · campus R9 - Taquara'
      : `${FONTE_SISTEMA} · dia sem importação fica em branco`,
  );

  // Legenda sem AA-1: tira a bolinha e o texto e puxa as outras três para a esquerda.
  const aa1 = shapeByName(doc, 'Oval 4');
  const offAa1 = Number(kid(all(aa1, NS.a, 'xfrm')[0], NS.a, 'off')?.getAttribute('x'));
  const offAa = Number(kid(all(shapeByName(doc, 'Oval 6'), NS.a, 'xfrm')[0], NS.a, 'off')?.getAttribute('x'));
  const dx = offAa1 - offAa;
  for (const nome of ['Oval 6', 'TextBox 7', 'Oval 8', 'TextBox 9', 'Oval 10', 'TextBox 11']) shiftX(shapeByName(doc, nome), dx);
  removeElement(aa1);
  removeElement(shapeByName(doc, 'TextBox 5'));

  const mapa = (s: { date: string; value: number }[]) => new Map(s.map((p) => [p.date, p.value]));
  const aa = mapa(c.diaria.aa);
  const meta = mapa(c.diaria.meta);
  const real = mapa(c.diaria.realizado);
  // Dia sem valor (sistema: falta importação; Excel: realizado ainda não fechado) fica em branco.
  const rows = tableRows(shapeByName(doc, 'Curva da semana'));
  opts.semana.forEach((dia, i) => {
    const cells = rowCells(rows[i + 1]);
    const n = (v: number | undefined) => (v === undefined ? '' : String(v));
    setCell(cells[0], ddmmaa(dia));
    setCell(cells[1], n(aa.get(dia)));
    setCell(cells[2], n(meta.get(dia)));
    setCell(cells[3], n(real.get(dia)));
  });

  // Gráfico acumulado: troca a imagem do slide por uma desenhada com os dados novos.
  const pic = shapeByName(doc, 'Curva acumulada');
  const blip = all(pic, NS.a, 'blip')[0];
  const rid = blip?.getAttributeNS(NS.r, 'embed') ?? blip?.getAttribute('r:embed');
  const alvo = rid && pkg.rels(slidePath).get(rid);
  if (!alvo) throw new Error('A imagem da curva acumulada não foi encontrada no modelo.');
  pkg.files[alvo] = await opts.renderCurve(c.acumulada);
}

function fillTecnico(doc: Document, t: { period: string; data: TecnicoData }) {
  const { rows, cursos } = t.data;
  const p = shortPeriod(t.period);
  setText(shapeByName(doc, 'Title 1'), `FUNIL – CURSO TÉCNICO ${p}`);
  const kpi = (valor: string, sub: string, r: TecnicoData['rows'][keyof TecnicoData['rows']], sub2: string) => {
    setText(shapeByName(doc, valor), fmtInt(r.atual), (r.pctAa ?? 0) >= 100 ? COR.verde : COR.marinho);
    setText(shapeByName(doc, sub), sub2);
  };
  const insc = rows.INSC;
  const fin = rows.FIN;
  const doc_ = rows['FIN. DOC'];
  const acad = rows.ACAD;
  kpi('TextBox 4', 'TextBox 5', insc, `${fmtPct(insc.pctAa)} vs. AA (${fmtInt(insc.anterior)}) · AA final ${fmtInt(insc.finalAa)}`);
  kpi('TextBox 8', 'TextBox 9', fin, `${fmtPct(fin.pctAa)} vs. AA (${fmtInt(fin.anterior)}) · conversão ${fmtPct(fin.convAtual)}`);
  kpi('TextBox 12', 'TextBox 13', doc_, `${fmtPct(doc_.pctAa)} vs. AA (${fmtInt(doc_.anterior)}) · conversão ${fmtPct(doc_.convAtual)}`);
  kpi('TextBox 16', 'TextBox 17', acad,
    `AA final ${fmtInt(acad.finalAa)} · ${(acad.finalMeta ?? 0) > 0 ? `meta final ${fmtInt(acad.finalMeta)}` : 'sem meta definida'}`);

  const etapas = tableRows(shapeByName(doc, 'Etapas do funil'));
  (['INSC', 'FIN', 'FIN. DOC', 'ACAD'] as const).forEach((e, i) => {
    const r = rows[e];
    const cells = rowCells(etapas[i + 1]);
    [fmtInt(r.anterior), fmtInt(r.atual), fmtPct(r.pctAa), e === 'INSC' ? VAZIO : fmtPct(r.convAtual), fmtInt(r.finalAa), fmtPct(r.finalPctAa)]
      .forEach((txt, j) => setCell(cells[j + 1], txt));
  });

  // Cabe até 6 cursos na área do slide.
  const lista = cursos.slice(0, 6);
  const linhas = resizeTableBody(shapeByName(doc, 'Por curso'), { header: 1, footer: 0, count: Math.max(1, lista.length) });
  linhas.forEach((tr, i) => {
    const c = lista[i];
    const cells = rowCells(tr);
    [c?.curso ?? 'Sem cursos no painel', fmtInt(c?.insc ?? null), fmtInt(c?.fin ?? null), fmtInt(c?.finDoc ?? null), fmtInt(c?.acad ?? null)]
      .forEach((txt, j) => setCell(cells[j], txt));
  });

  const semMeta = !(insc.finalMeta ?? 0);
  setText(
    shapeByName(doc, 'TextBox 24'),
    `Fonte: R9 Hub · importação diária do funil Cursos Técnicos · Escola Estácio R9 Taquara${semMeta ? ` · sem meta cadastrada para ${p}` : ''}`
  );
}

function fillBoletos(pkg: Package, slidePath: string, doc: Document, b: BoletosRanking) {
  const d = parseLocalIso(b.monthIso);
  const mes = MESES[d.getMonth()];
  setText(shapeByName(doc, 'Title 1'), `RANK DE BOLETOS – ${mes.toUpperCase()} DE ${d.getFullYear()}`);
  // Ordenação estável: no empate vale a ordem recebida (a do Ranking do site).
  const ordem = [...b.consultores].sort((x, y) => y.boletos - x.boletos);
  const podio: [string, string][] = [['TextBox 5', 'TextBox 6'], ['TextBox 11', 'TextBox 12'], ['TextBox 17', 'TextBox 18']];
  podio.forEach(([nome, qtd], i) => {
    setText(shapeByName(doc, nome), ordem[i]?.nome ?? VAZIO);
    setText(shapeByName(doc, qtd), String(ordem[i]?.boletos ?? 0));
  });
  setText(shapeByName(doc, 'TextBox 21'), fmtInt(b.total));
  const metaTxt = b.meta > 0 ? `${fmtPct((b.total / b.meta) * 100)} da meta do mês (${fmtInt(b.total)}/${fmtInt(b.meta)})` : 'sem meta configurada';
  setText(shapeByName(doc, 'TextBox 22'), ['boletos da operação no mês', `${ordem.length} consultores avaliados · ${metaTxt}`]);
  setText(shapeByName(doc, 'TextBox 26'), `Fonte: Ranking de Graduação Total – ${mes} de ${d.getFullYear()}`);

  // Gráfico de barras: menor embaixo, maior em cima (o PowerPoint desenha a 1ª categoria embaixo).
  const asc = [...ordem].reverse();
  const frame = shapeByName(doc, 'Gráfico Boletos');
  const chartEl = all(frame, NS.c, 'chart')[0];
  const rid = chartEl?.getAttributeNS(NS.r, 'id') ?? chartEl?.getAttribute('r:id');
  const chartPath = rid && pkg.rels(slidePath).get(rid);
  if (!chartPath) throw new Error('O gráfico de boletos não foi encontrado no modelo.');
  const chart = pkg.xml(chartPath);
  const fim = asc.length + 1;
  const preencherCache = (cache: Element, valores: string[]) => {
    for (const pt of kids(cache, NS.c, 'pt')) cache.removeChild(pt);
    kid(cache, NS.c, 'ptCount')!.setAttribute('val', String(valores.length));
    valores.forEach((v, i) => {
      const pt = chart.createElementNS(NS.c, 'c:pt');
      pt.setAttribute('idx', String(i));
      const el = chart.createElementNS(NS.c, 'c:v');
      el.textContent = v;
      pt.appendChild(el);
      cache.appendChild(pt);
    });
  };
  const cat = all(chart, NS.c, 'cat')[0];
  const val = all(chart, NS.c, 'val')[0];
  kid(all(cat, NS.c, 'strRef')[0], NS.c, 'f')!.textContent = `Sheet1!$A$2:$A$${fim}`;
  kid(all(val, NS.c, 'numRef')[0], NS.c, 'f')!.textContent = `Sheet1!$B$2:$B$${fim}`;
  preencherCache(all(cat, NS.c, 'strCache')[0], asc.map((c) => c.nome));
  preencherCache(all(val, NS.c, 'numCache')[0], asc.map((c) => String(c.boletos)));
  const serTx = all(chart, NS.c, 'tx')[0];
  const serCache = serTx && all(serTx, NS.c, 'strCache')[0];
  if (serCache) preencherCache(serCache, ['Boletos']);
  const max = Math.max(1, ...asc.map((c) => c.boletos));
  const maxEl = all(all(chart, NS.c, 'valAx')[0], NS.c, 'max')[0];
  if (maxEl) maxEl.setAttribute('val', String(Math.ceil(max * 1.15) + 1));

  // A planilha dentro do gráfico ("Editar dados" no PowerPoint) com os mesmos números.
  const planilha = pkg.rels(chartPath).values().next().value;
  if (planilha && /\.xlsx$/.test(planilha)) {
    pkg.files[planilha] = buildXlsx({ name: 'Sheet1', headers: ['Consultor', 'Boletos'], rows: asc.map((c) => [c.nome, c.boletos]) });
  }
}

/** Qual bloco do modelo é cada slide (confere se o modelo é o esperado). */
const BLOCO_TITULOS = ['FUNIL', 'RANK DE UNIDADES', 'CURVA'];

export interface BuildOptions {
  /** Semana (aaaa-mm-dd de qualquer dia) mostrada na tabela "Curva da semana". */
  semanaIso: string;
  /** Desenha o gráfico acumulado em PNG. */
  renderCurve: (c: CurvaAcumulada) => Promise<Uint8Array>;
}

export async function buildPptx(template: Uint8Array, data: RelatorioData, opts: BuildOptions): Promise<Uint8Array> {
  const pkg = new Package(unzipSync(template));
  const slides = slideOrder(pkg);
  if (slides.length !== 13) throw new Error(`O modelo do PowerPoint tem ${slides.length} slides (esperava 13).`);
  const docs = slides.map((s) => pkg.xml(s.path));
  for (let b = 0; b < 3; b++) {
    BLOCO_TITULOS.forEach((t, k) => {
      if (!titleOf(docs[1 + b * 3 + k]).startsWith(t)) {
        throw new Error(`O slide ${2 + b * 3 + k} do modelo não é "${t}". O arquivo modelo mudou.`);
      }
    });
  }
  if (data.grupos.length > 3) throw new Error('O modelo comporta até 3 BUs/períodos por relatório.');

  const remover: typeof slides = [];
  fillCover(docs[0], data.dataIso);
  fillClosing(docs[12], data.dataIso);
  const semana = semanaDe(opts.semanaIso);

  for (let b = 0; b < 3; b++) {
    const g = data.grupos[b];
    const [iF, iR, iC] = [1 + b * 3, 2 + b * 3, 3 + b * 3];
    if (g?.funil) fillFunil(docs[iF], g);
    else remover.push(slides[iF]);
    if (g?.ranking) fillRanking(docs[iR], g);
    else remover.push(slides[iR]);
    if (g?.curva) await fillCurva(pkg, slides[iC].path, docs[iC], g, { semana, dataIso: data.dataIso, renderCurve: opts.renderCurve });
    else remover.push(slides[iC]);
  }

  if (data.tecnico) fillTecnico(docs[10], data.tecnico);
  else remover.push(slides[10]);
  if (data.boletos && data.boletos.consultores.length) fillBoletos(pkg, slides[11].path, docs[11], data.boletos);
  else remover.push(slides[11]);

  for (const s of remover) removeSlide(pkg, s);
  pkg.prune();
  return pkg.save();
}

