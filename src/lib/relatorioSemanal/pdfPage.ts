/**
 * Primeira página de um PDF do Power BI como dados: os textos (com posição) e as
 * linhas desenhadas (para ler os gráficos de curva, que não trazem os números como texto).
 *
 * Coordenadas no espaço do PDF: x cresce para a direita e y para CIMA (origem no canto
 * inferior esquerdo), igual para textos e linhas.
 */
import type { PdfPage, PdfPath, PdfText } from './types';

// pdfjs só é carregado quando a tela abre (é a maior biblioteca do site).
type PdfJs = typeof import('pdfjs-dist');
let pdfjsPromise: Promise<PdfJs> | null = null;

async function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const multiply = (m: Matrix, n: number[]): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

const apply = (m: Matrix, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

const colorArg = (a: unknown): string => {
  const v = Array.isArray(a) ? a[0] : a;
  return typeof v === 'string' ? v.toLowerCase() : '';
};

// Códigos do caminho nos dados do pdfjs (DrawOPS): moveTo, lineTo, curveTo, quadraticCurveTo, closePath.
const MOVE = 0;
const LINE = 1;
const CURVE = 2;
const QUAD = 3;
const CLOSE = 4;

function decodePath(data: ArrayLike<number>, ctm: Matrix): PdfPath['subpaths'] {
  const subpaths: PdfPath['subpaths'] = [];
  let current: { x: number; y: number }[] | null = null;
  let i = 0;
  const push = (x: number, y: number) => {
    if (!current) {
      current = [];
      subpaths.push(current);
    }
    current.push(apply(ctm, x, y));
  };
  while (i < data.length) {
    const op = data[i++];
    if (op === MOVE) {
      current = [];
      subpaths.push(current);
      current.push(apply(ctm, data[i], data[i + 1]));
      i += 2;
    } else if (op === LINE) {
      push(data[i], data[i + 1]);
      i += 2;
    } else if (op === CURVE) {
      push(data[i + 4], data[i + 5]);
      i += 6;
    } else if (op === QUAD) {
      push(data[i + 2], data[i + 3]);
      i += 4;
    } else if (op === CLOSE) {
      current = null;
    } else {
      break; // formato desconhecido: melhor parar do que inventar pontos
    }
  }
  return subpaths.filter((s) => s.length > 0);
}

/** Lê a primeira página do PDF. `withPaths` também devolve as linhas desenhadas (mais lento). */
export async function readPdfPage(data: ArrayBuffer, withPaths: boolean): Promise<PdfPage> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: new Uint8Array(data) });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const texts: PdfText[] = [];
    for (const item of content.items) {
      const it = item as { str?: string; transform?: number[]; width?: number };
      const str = (it.str ?? '').trim();
      if (!str || !it.transform) continue;
      texts.push({ str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0 });
    }

    const paths: PdfPath[] = [];
    if (withPaths) {
      const ops = await page.getOperatorList();
      const OPS = pdfjs.OPS;
      const stack: { ctm: Matrix; stroke: string; fill: string }[] = [];
      let ctm: Matrix = IDENTITY;
      let stroke = '';
      let fill = '';
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i] as unknown[];
        if (fn === OPS.save) stack.push({ ctm, stroke, fill });
        else if (fn === OPS.restore) ({ ctm, stroke, fill } = stack.pop() ?? { ctm, stroke, fill });
        else if (fn === OPS.transform) ctm = multiply(ctm, args as number[]);
        else if (fn === OPS.setStrokeRGBColor) stroke = colorArg(args);
        else if (fn === OPS.setFillRGBColor) fill = colorArg(args);
        else if (fn === OPS.constructPath) {
          const paintOp = args[0] as number;
          const pathData = (args[1] as ArrayLike<number>[] | undefined)?.[0];
          if (!pathData) continue;
          const kind = paintOp === OPS.stroke || paintOp === OPS.closeStroke ? 'stroke'
            : [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke].includes(paintOp) ? 'fill'
            : null;
          if (!kind) continue;
          paths.push({ kind, color: kind === 'stroke' ? stroke : fill, subpaths: decodePath(pathData, ctm) });
        }
      }
    }
    return { width: viewport.width, height: viewport.height, texts, paths };
  } finally {
    void task.destroy();
  }
}
