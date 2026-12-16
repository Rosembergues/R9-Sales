import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promiseProblem, promiseUrgency, sortPromises, urgencyLabel, whatsappLink, type PaymentPromise } from './paymentPromises.ts';

test('promessas: situação em relação a hoje', () => {
  assert.equal(promiseUrgency('2026-12-15', '2026-12-16'), 'atrasada');
  assert.equal(promiseUrgency('2026-12-16', '2026-12-16'), 'hoje');
  assert.equal(promiseUrgency('2026-12-17', '2026-12-16'), 'amanha');
  assert.equal(promiseUrgency('2027-01-02', '2026-12-16'), 'futura');
  assert.equal(urgencyLabel('2026-12-13', '2026-12-16'), 'Atrasada há 3 dias');
  assert.equal(urgencyLabel('2026-12-15', '2026-12-16'), 'Atrasada há 1 dia');
  assert.equal(urgencyLabel('2026-12-21', '2026-12-16'), 'Em 5 dias');
});

test('promessas: validação do formulário', () => {
  const base = { seller_id: 'u1', opportunity_number: '', candidate_name: 'Ana', candidate_phone: '', main_product: '' as const, promised_date: '2026-12-20', notes: '' };
  assert.equal(promiseProblem(base), null);
  assert.match(promiseProblem({ ...base, candidate_name: '  ' })!, /nome do candidato/);
  assert.match(promiseProblem({ ...base, promised_date: '' })!, /vai pagar/);
  assert.match(promiseProblem({ ...base, seller_id: '' })!, /consultor/);
});

test('promessas: ordem e WhatsApp', () => {
  const p = (candidate_name: string, promised_date: string) => ({ candidate_name, promised_date }) as PaymentPromise;
  const sorted = sortPromises([p('Bruno', '2026-12-20'), p('Ana', '2026-12-20'), p('Caio', '2026-12-10')]);
  assert.deepEqual(sorted.map(s => s.candidate_name), ['Caio', 'Ana', 'Bruno']);
  assert.equal(whatsappLink('(21) 99999-8888'), 'https://wa.me/5521999998888');
  assert.equal(whatsappLink('5521999998888'), 'https://wa.me/5521999998888');
  assert.equal(whatsappLink('1234'), null);
});
