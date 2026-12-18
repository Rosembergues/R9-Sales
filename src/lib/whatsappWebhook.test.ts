import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { GET, POST, dayKey, extractMessages, pendingKey, toGraphMessage, validSignature } from '../../server/whatsappWebhook';

const sign = (body: string, secret: string) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

test('assinatura da Meta: aceita a certa, recusa a errada ou ausente', () => {
  const body = '{"a":1}';
  assert.equal(validSignature(body, sign(body, 's3cret'), 's3cret'), true);
  assert.equal(validSignature(body, sign(body, 'outra'), 's3cret'), false);
  assert.equal(validSignature(body, null, 's3cret'), false);
  assert.equal(validSignature(body, sign(body, 's3cret'), ''), false);
});

test('verificação do webhook (GET) só com o token certo', () => {
  process.env.WHATSAPP_VERIFY_TOKEN = 'meu-token';
  const ok = GET(new Request('https://x/api/whatsapp?hub.mode=subscribe&hub.verify_token=meu-token&hub.challenge=123'));
  assert.equal(ok.status, 200);
  const bad = GET(new Request('https://x/api/whatsapp?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=123'));
  assert.equal(bad.status, 403);
});

test('POST sem assinatura válida é recusado antes de qualquer coisa', async () => {
  process.env.WHATSAPP_APP_SECRET = 's3cret';
  const res = await POST(new Request('https://x/api/whatsapp', {
    method: 'POST', body: '{}', headers: { 'x-hub-signature-256': 'sha256=00' },
  }));
  assert.equal(res.status, 401);
});

test('POST só com status de entrega responde 200 sem enviar nada', async () => {
  process.env.WHATSAPP_APP_SECRET = 's3cret';
  const body = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: 'x', status: 'read' }] } }] }] });
  const res = await POST(new Request('https://x/api/whatsapp', {
    method: 'POST', body, headers: { 'x-hub-signature-256': sign(body, 's3cret') },
  }));
  assert.equal(res.status, 200);
});

test('lê texto, botão e item de lista; outros tipos viram "other"', () => {
  const payload = {
    entry: [{
      changes: [{
        value: {
          messages: [
            { from: '5521999990000', id: 'm1', type: 'text', text: { body: 'direito' } },
            { from: '5521999990000', id: 'm2', type: 'interactive', interactive: { button_reply: { id: 'novo' } } },
            { from: '5521999990000', id: 'm3', type: 'interactive', interactive: { list_reply: { id: 's:abc:1:-:-:-:-:-' } } },
            { from: '5521999990000', id: 'm4', type: 'audio' },
          ],
        },
      }],
    }],
  };
  assert.deepEqual(extractMessages(payload).map(m => m.input), [
    { type: 'text', text: 'direito' },
    { type: 'reply', id: 'novo' },
    { type: 'reply', id: 's:abc:1:-:-:-:-:-' },
    { type: 'other' },
  ]);
});

test('formato das mensagens enviadas ao Graph API', () => {
  assert.deepEqual(toGraphMessage('55219', { kind: 'text', body: 'oi' }), {
    messaging_product: 'whatsapp', recipient_type: 'individual', to: '55219', type: 'text', text: { body: 'oi', preview_url: false },
  });
  const list = toGraphMessage('55219', { kind: 'list', body: 'b', button: 'Escolher', rows: [{ id: '1', title: 'A' }, { id: '2', title: 'B', description: 'd' }] });
  assert.equal(list.type, 'interactive');
  assert.deepEqual((list as { interactive: { action: { sections: unknown[] } } }).interactive.action.sections, [
    { title: 'Opções', rows: [{ id: '1', title: 'A' }, { id: '2', title: 'B', description: 'd' }] },
  ]);
});

test('chave da espera da bolsa: não contém o número e é estável', () => {
  const a = pendingKey('5521999990000', 's3cret');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, pendingKey('5521999990000', 's3cret'));
  assert.notEqual(a, pendingKey('5521999990001', 's3cret'));
  assert.ok(!a.includes('999990000'));
});

test('código do dia: sem o número dentro e diferente do código da espera', () => {
  const d = dayKey('5521999990000', 's3cret');
  assert.match(d, /^[0-9a-f]{64}$/);
  assert.notEqual(d, pendingKey('5521999990000', 's3cret'));
  assert.ok(!d.includes('999990000'));
});

test('número que recebeu a mensagem escolhe o bot', async () => {
  const { scopeForNumber } = await import('../../server/whatsappWebhook');
  const payload = { entry: [{ changes: [{ value: { metadata: { phone_number_id: '222' }, messages: [{ from: '5521', id: 'x1', type: 'text', text: { body: 'oi' } }] } }] }] };
  assert.equal(extractMessages(payload)[0].to, '222');
  process.env.WHATSAPP_AREA_PHONE_NUMBER_ID = '222';
  assert.equal(scopeForNumber('222'), 'area');
  assert.equal(scopeForNumber('111'), 'taquara');
  assert.equal(scopeForNumber(undefined), 'taquara');
  process.env.WHATSAPP_AREA_PHONE_NUMBER_ID = '';
  assert.equal(scopeForNumber('222'), 'taquara');
});

test('espera e dia do bot das unidades têm chave própria; a do R9 não muda', () => {
  assert.equal(pendingKey('5521999990000', 's3cret'), pendingKey('5521999990000', 's3cret', 'taquara'));
  assert.notEqual(pendingKey('5521999990000', 's3cret', 'area'), pendingKey('5521999990000', 's3cret'));
  assert.notEqual(dayKey('5521999990000', 's3cret', 'area'), dayKey('5521999990000', 's3cret'));
});
