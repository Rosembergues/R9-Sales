/**
 * Desenha o gráfico "Mat. financeiras – curva acumulada" do slide da Curva (PNG 1920×1029,
 * no mesmo estilo da imagem do modelo: linhas AA-1, AA, Meta e Realizado, eixo em "Mil").
 */
import type { CurvaAcumulada, CurvePoint } from './types';

export const CURVE_SIZE = { w: 1920, h: 1029 };

export const CURVE_COLORS: Record<keyof CurvaAcumulada, string> = {
  aa1: '#36c7f7',
  aa: '#f5a6a6',
  meta: '#71c77d',
  realizado: '#000000',
};

const PASSOS = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];

/** Escala do eixo: passo "redondo" com 2 a 4 linhas de grade. */
export function niceAxis(max: number): { step: number; top: number } {
  const alvo = Math.max(max, 1) / 3;
  const step = PASSOS.find((p) => p >= alvo) ?? Math.ceil(alvo / 1000) * 1000;
  return { step, top: Math.max(step, Math.ceil(max / step) * step) };
}

/** 100 → "0,1 Mil"; 50 → "0,05 Mil". */
export function milLabel(v: number, step: number): string {
  const casas = step % 100 === 0 ? 1 : step % 10 === 0 ? 2 : 3;
  return `${(v / 1000).toFixed(casas).replace('.', ',')} Mil`;
}

export async function renderCurvePng(c: CurvaAcumulada): Promise<Uint8Array> {
  const { w, h } = CURVE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('O navegador não deixou desenhar o gráfico da curva.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  const area = { x0: 252, x1: 1828, y0: 60, y1: 972 };
  const max = Math.max(0, ...Object.values(c).flatMap((s: CurvePoint[]) => s.map((p) => p.value)));
  const { step, top } = niceAxis(max * 1.08);
  const y = (v: number) => area.y1 - (v / top) * (area.y1 - area.y0);
  const x = (t: number) => area.x0 + 48 + t * (area.x1 - area.x0 - 96);

  ctx.font = '44px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let v = 0; v <= top + 0.001; v += step) {
    ctx.strokeStyle = '#e6e6e6';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(area.x0, y(v));
    ctx.lineTo(area.x1, y(v));
    ctx.stroke();
    ctx.fillStyle = '#777777';
    ctx.fillText(milLabel(v, step), area.x0 - 46, y(v));
  }

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const serie of ['aa1', 'aa', 'meta', 'realizado'] as const) {
    const pts = c[serie];
    if (pts.length < 2) continue;
    ctx.strokeStyle = CURVE_COLORS[serie];
    ctx.lineWidth = 8;
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(x(p.t), y(p.value)) : ctx.lineTo(x(p.t), y(p.value))));
    ctx.stroke();
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Não consegui gerar a imagem da curva.');
  return new Uint8Array(await blob.arrayBuffer());
}
