import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CourseOffer } from '../src/lib/coursePrices';
import { DEFAULT_SUPABASE_ANON_KEY, DEFAULT_SUPABASE_URL, cleanUrl } from '../src/lib/supabaseConfig';
import { type BotScope, type BotTable, type Incoming, type Outgoing, replyTo, tableDateNotice } from '../src/lib/whatsappBot';

/**
 * Webhook do WhatsApp (API oficial da Meta / Cloud API) — vira api/whatsapp.js.
 * Não edite api/whatsapp.js: ele é gerado a partir deste arquivo por `npm run bot:build`
 * (que também roda no `npm run empacotar`).
 *
 * GET  /api/whatsapp → verificação do webhook pela Meta (hub.challenge).
 * POST /api/whatsapp → mensagens recebidas; responde pelo Graph API.
 *
 * Dois bots no mesmo endereço, separados pelo número que recebeu a mensagem
 * (metadata.phone_number_id do webhook):
 *   - número WHATSAPP_AREA_PHONE_NUMBER_ID → bot das unidades da área (bot_course_price_data_area);
 *   - qualquer outro → bot do R9, só Taquara (bot_course_price_data), como sempre foi.
 *
 * Variáveis de ambiente (Vercel → Settings → Environment Variables):
 *   WHATSAPP_TOKEN            token permanente (usuário do sistema) com whatsapp_business_messaging
 *   WHATSAPP_PHONE_NUMBER_ID  ID do número do bot do R9 (WhatsApp → Configuração da API)
 *   WHATSAPP_AREA_PHONE_NUMBER_ID  ID do número do bot das unidades (opcional; vazio = só o bot do R9)
 *   WHATSAPP_VERIFY_TOKEN     texto qualquer, o mesmo digitado na configuração do webhook
 *   WHATSAPP_APP_SECRET       Chave secreta do app (Configurações do app → Básico)
 *   WHATSAPP_GRAPH_VERSION    opcional, ex.: v23.0
 */

const env = (name: string) => (process.env[name] || '').trim();
const GRAPH_VERSION = () => env('WHATSAPP_GRAPH_VERSION') || 'v23.0';

// ---------------------------------------------------------------------------
// Tabela de preços (guardada por 1 minuto entre mensagens)
// ---------------------------------------------------------------------------

const cache = new Map<BotScope, { table: BotTable | null; at: number }>();
const CACHE_MS = 60_000;

/** Bot do número que recebeu a mensagem. */
export const scopeForNumber = (phoneNumberId: string | undefined): BotScope => {
  const area = env('WHATSAPP_AREA_PHONE_NUMBER_ID');
  return area && phoneNumberId === area ? 'area' : 'taquara';
};

/** Número que envia a resposta de cada bot. */
const senderNumber = (scope: BotScope) =>
  scope === 'area' ? env('WHATSAPP_AREA_PHONE_NUMBER_ID') : env('WHATSAPP_PHONE_NUMBER_ID');

/** Chama uma função (RPC) do Supabase com a chave pública. */
async function rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const url = cleanUrl(env('SUPABASE_URL') || DEFAULT_SUPABASE_URL);
  const key = env('SUPABASE_ANON_KEY') || DEFAULT_SUPABASE_ANON_KEY;
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function loadTable(scope: BotScope): Promise<BotTable | null> {
  const hit = cache.get(scope);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.table;
  let raw: unknown;
  if (scope === 'area') {
    try {
      raw = await rpc('bot_course_price_data_area');
    } catch (err) {
      // Sem o SQL novo, o bot das unidades responde com Taquara em vez de ficar mudo.
      console.error('[whatsapp] bot das unidades sem bot_course_price_data_area (rodou supabase/bot-unidades.sql?)', err);
      raw = await rpc('bot_course_price_data');
    }
  } else {
    raw = await rpc('bot_course_price_data');
  }
  const data = raw as
    | { id?: string; offers?: CourseOffer[]; template?: string | null; uploaded_at?: string | null; parcela_leve_entrada?: unknown }
    | null;
  const table = data && data.id && Array.isArray(data.offers)
    ? {
        id: String(data.id),
        scope,
        offers: data.offers,
        template: typeof data.template === 'string' ? data.template : null,
        uploaded_at: typeof data.uploaded_at === 'string' ? data.uploaded_at : null,
        // Só vem depois de rodar supabase/textos-e-parcela-leve.sql; sem ele, R$ 79.
        parcelaLeveEntry: data.parcela_leve_entrada == null ? null : Number(data.parcela_leve_entrada),
      }
    : null;
  cache.set(scope, { table, at: Date.now() });
  return table;
}

// ---------------------------------------------------------------------------
// Espera da bolsa digitada ("Digitar % e nome"): guardada no Supabase por até 30 minutos.
// O número não é gravado: a chave é um HMAC dele com a chave secreta do app.
// ---------------------------------------------------------------------------

/** Bot do R9 usa a chave de sempre; o das unidades, outra (a mesma pessoa pode falar com os dois). */
const scoped = (scope: BotScope, phone: string) => (scope === 'area' ? `area:${phone}` : phone);

export const pendingKey = (phone: string, secret: string, scope: BotScope = 'taquara') =>
  createHmac('sha256', secret).update(`pending:${scoped(scope, phone)}`).digest('hex');

async function getPending(phone: string, scope: BotScope): Promise<string | null> {
  try {
    const value = await rpc('bot_pending_get', { p_key: pendingKey(phone, env('WHATSAPP_APP_SECRET'), scope) });
    return typeof value === 'string' && value ? value : null;
  } catch (err) {
    console.error('[whatsapp] não consegui ler a espera da bolsa (rodou supabase/bot-whatsapp.sql?)', err);
    return null;
  }
}

async function setPending(phone: string, scope: BotScope, state: string | null) {
  try {
    await rpc('bot_pending_set', { p_key: pendingKey(phone, env('WHATSAPP_APP_SECRET'), scope), p_state: state });
  } catch (err) {
    console.error('[whatsapp] não consegui guardar a espera da bolsa (rodou supabase/bot-whatsapp.sql?)', err);
  }
}

// ---------------------------------------------------------------------------
// Primeira resposta do dia: o bot manda antes a data da tabela de preços.
// O Supabase anota o dia (horário de Brasília) da última resposta por código do número.
// Na memória da função fica um atalho para não perguntar ao banco a cada botão.
// ---------------------------------------------------------------------------

export const dayKey = (phone: string, secret: string, scope: BotScope = 'taquara') =>
  createHmac('sha256', secret).update(`day:${scoped(scope, phone)}`).digest('hex');

/** Dia de hoje em Brasília (AAAA-MM-DD). */
const todaySP = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

const greetedToday = new Map<string, string>();

async function firstReplyToday(phone: string, scope: BotScope): Promise<boolean> {
  const key = dayKey(phone, env('WHATSAPP_APP_SECRET'), scope);
  const today = todaySP();
  if (greetedToday.get(key) === today) return false;
  try {
    const first = (await rpc('bot_first_today', { p_key: key })) === true;
    if (greetedToday.size > 5000) greetedToday.clear();
    greetedToday.set(key, today);
    return first;
  } catch (err) {
    console.error('[whatsapp] não consegui conferir a 1ª mensagem do dia (rodou supabase/bot-whatsapp.sql?)', err);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Meta: assinatura, leitura e envio
// ---------------------------------------------------------------------------

/** Confere o cabeçalho X-Hub-Signature-256 (HMAC-SHA256 do corpo com a chave secreta do app). */
export function validSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret) return false;
  const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(header.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

interface WaMessage {
  from: string;
  id: string;
  type: string;
  text?: { body?: string };
  interactive?: { button_reply?: { id?: string }; list_reply?: { id?: string } };
  button?: { payload?: string; text?: string };
}

interface WaPayload {
  entry?: Array<{ changes?: Array<{ value?: { metadata?: { phone_number_id?: string }; messages?: WaMessage[] } }> }>;
}

interface ReceivedMessage {
  from: string;
  id: string;
  input: Incoming;
  /** Número do bot que recebeu (metadata.phone_number_id). */
  to?: string;
}

/** Mensagens recebidas no corpo do webhook (status de entrega e outros eventos são ignorados). */
export function extractMessages(payload: WaPayload): ReceivedMessage[] {
  const out: ReceivedMessage[] = [];
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const to = change.value?.metadata?.phone_number_id;
      for (const m of change.value?.messages ?? []) {
        let input: Incoming = { type: 'other' };
        if (m.type === 'text' && m.text?.body) input = { type: 'text', text: m.text.body };
        const replyId = m.interactive?.button_reply?.id || m.interactive?.list_reply?.id || m.button?.payload;
        if (m.type === 'interactive' && replyId) input = { type: 'reply', id: replyId };
        if (m.type === 'button' && replyId) input = { type: 'reply', id: replyId };
        out.push({ from: m.from, id: m.id, input, to });
      }
    }
  }
  return out;
}

/** Mensagem do bot → corpo da chamada /messages do Graph API. */
export function toGraphMessage(to: string, m: Outgoing) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to };
  if (m.kind === 'text') return { ...base, type: 'text', text: { body: m.body, preview_url: false } };
  if (m.kind === 'buttons') {
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: m.body },
        action: { buttons: m.buttons.map(b => ({ type: 'reply', reply: { id: b.id, title: b.title } })) },
      },
    };
  }
  return {
    ...base,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: m.body },
      action: {
        button: m.button,
        sections: [{ title: 'Opções', rows: m.rows.map(r => (r.description ? r : { id: r.id, title: r.title })) }],
      },
    },
  };
}

async function send(scope: BotScope, to: string, messages: Outgoing[]) {
  const url = `https://graph.facebook.com/${GRAPH_VERSION()}/${senderNumber(scope)}/messages`;
  // Em ordem: o texto para encaminhar precisa chegar antes dos botões.
  for (const m of messages) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(toGraphMessage(to, m)),
    });
    if (!res.ok) console.error('[whatsapp] falha ao enviar', res.status, await res.text());
  }
}

// Mensagens já respondidas (a Meta reenvia se a resposta demorar). Vale enquanto a função estiver "quente".
const seen = new Set<string>();

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------

export function GET(request: Request): Response {
  const params = new URL(request.url).searchParams;
  const verify = env('WHATSAPP_VERIFY_TOKEN');
  if (params.get('hub.mode') === 'subscribe' && verify && params.get('hub.verify_token') === verify) {
    return new Response(params.get('hub.challenge') ?? '', { status: 200 });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  const secret = env('WHATSAPP_APP_SECRET');
  if (!secret) {
    console.error('[whatsapp] WHATSAPP_APP_SECRET não configurado');
    return new Response('Not configured', { status: 500 });
  }
  if (!validSignature(raw, request.headers.get('x-hub-signature-256'), secret)) {
    return new Response('Invalid signature', { status: 401 });
  }

  let payload: WaPayload;
  try {
    payload = JSON.parse(raw) as WaPayload;
  } catch {
    return new Response('Bad JSON', { status: 400 });
  }

  const messages = extractMessages(payload).filter(m => !seen.has(m.id));
  if (!messages.length) return new Response('OK', { status: 200 });

  const tables = new Map<BotScope, BotTable | null>();
  const tableFor = async (scope: BotScope) => {
    if (!tables.has(scope)) {
      try {
        tables.set(scope, await loadTable(scope));
      } catch (err) {
        console.error('[whatsapp] não consegui ler a tabela de preços', scope, err);
        tables.set(scope, null);
      }
    }
    return tables.get(scope) ?? null;
  };

  for (const m of messages) {
    seen.add(m.id);
    if (seen.size > 2000) seen.clear();
    try {
      const scope = scopeForNumber(m.to);
      const table = await tableFor(scope);
      // Só texto pode ser a bolsa digitada: botões não precisam consultar a espera.
      const pending = m.input.type === 'text' && table ? await getPending(m.from, scope) : null;
      const reply = replyTo(m.input, table, pending);
      // Guarda antes de responder, para a próxima mensagem já encontrar a espera.
      if (reply.pending !== undefined && (reply.pending !== null || pending !== null)) await setPending(m.from, scope, reply.pending);
      const notice = tableDateNotice(table);
      const out = notice && (await firstReplyToday(m.from, scope)) ? [notice, ...reply.messages] : reply.messages;
      await send(scope, m.from, out);
    } catch (err) {
      console.error('[whatsapp] erro ao responder', m.from.slice(-4), err);
    }
  }
  // Sempre 200 para a Meta não reenviar o que já foi tratado.
  return new Response('OK', { status: 200 });
}
