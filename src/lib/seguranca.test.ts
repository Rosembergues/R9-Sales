import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { csvCell } from './download';

test('CSV: texto que viraria fórmula no Excel é neutralizado', () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  for (const inicio of ['+', '-', '@', '\t', '\r', '\n']) assert.equal(csvCell(`${inicio}1`), `"'${inicio}1"`);
  assert.equal(csvCell('Maria "Lia"'), '"Maria ""Lia"""');
  assert.equal(csvCell(null), '""');
});

test('cabeçalhos de segurança do site', () => {
  const cfg = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const h = new Map<string, string>(cfg.headers[0].headers.map((x: { key: string; value: string }) => [x.key, x.value]));
  const csp = h.get('Content-Security-Policy') ?? '';
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(h.get('X-Content-Type-Options'), 'nosniff');
});

test('nenhuma tela envia dados por canal broadcast (aberto a quem não tem login)', () => {
  const visitar = (dir: string): string[] =>
    readdirSync(dir).flatMap(n => (statSync(join(dir, n)).isDirectory() ? visitar(join(dir, n)) : [join(dir, n)]));
  const ruins = visitar('src').filter(f => /\.tsx?$/.test(f) && !f.includes('.test.') && /['"]broadcast['"]\s*,|type:\s*['"]broadcast['"]/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(ruins, []);
});
