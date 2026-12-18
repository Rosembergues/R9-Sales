// ARQUIVO GERADO por scripts/build-bot.mjs a partir de server/whatsappWebhook.ts. Não edite.

// server/whatsappWebhook.ts
import { createHmac, timingSafeEqual } from "node:crypto";

// src/lib/supabaseConfig.ts
var DEFAULT_SUPABASE_URL = "https://wqdrybpjfvuzrnozomxa.supabase.co";
var DEFAULT_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndxZHJ5YnBqZnZ1enJub3pvbXhhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNTEzMDEsImV4cCI6MjEwMzkyNzMwMX0.MEIL2IfMECBU-Fy5MRxp9XlMhElJU_rOpuH3K36MGTo";
var cleanUrl = (url) => url.trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/auth\/v1\/?$/i, "").replace(/\/+$/, "");

// src/lib/text.ts
var stripAccents = (value) => String(value ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "");

// src/lib/coursePrices.ts
var INGRESS_TYPES = [
  { key: "VEST", column: "OFERTA VEST", label: "Simplificado" },
  // coluna VEST da planilha
  { key: "MSV", column: "OFERTA MSV", label: "Segunda gradua\xE7\xE3o" },
  { key: "TE", column: "OFERTA TE", label: "Transfer\xEAncia externa" },
  { key: "REAB", column: "OFERTA REAB", label: "Reabertura" }
];
var ingressLabel = (key) => INGRESS_TYPES.find((t) => t.key === key)?.label ?? key;
var normalize = (value) => stripAccents(value).replace(/\s+/g, " ").trim().toUpperCase();
var clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
var round2 = (n) => Math.round(n * 100) / 100;
var termValue = (term, fullPrice) => term.kind === "value" ? term.value : round2(fullPrice * (1 - term.pct));
var sortPt = (a, b) => a.localeCompare(b, "pt-BR");
var uniqueSorted = (values) => Array.from(new Set(values)).sort(sortPt);
var matchingOffers = (offers, sel) => offers.filter((o) => (!sel.course || o.courseName === sel.course) && (!sel.shift || o.shift === sel.shift) && (!sel.modality || o.modality === sel.modality) && (!sel.campus || o.campus === sel.campus) && (!sel.ingress || o.ingress === sel.ingress));
var optionsFor = (offers, sel) => {
  const byCourse = matchingOffers(offers, { course: sel.course });
  const byShift = matchingOffers(byCourse, { shift: sel.shift });
  const byModality = matchingOffers(byShift, { modality: sel.modality });
  const byCampus = matchingOffers(byModality, { campus: sel.campus });
  const ingressOrder = INGRESS_TYPES.map((t) => t.key);
  return {
    courses: uniqueSorted(offers.map((o) => o.courseName)),
    shifts: sel.course ? uniqueSorted(byCourse.map((o) => o.shift)) : [],
    modalities: sel.shift ? uniqueSorted(byShift.map((o) => o.modality)) : [],
    campuses: sel.modality ? uniqueSorted(byModality.map((o) => o.campus)) : [],
    ingresses: sel.campus ? ingressOrder.filter((k) => byCampus.some((o) => o.ingress === k)) : []
  };
};
var normalizeSelection = (offers, sel) => {
  const next = { course: sel.course };
  const steps = [
    ["shift", "shifts"],
    ["modality", "modalities"],
    ["campus", "campuses"]
  ];
  if (next.course && !offers.some((o) => o.courseName === next.course)) return {};
  for (const [field, listName] of steps) {
    const list = optionsFor(offers, next)[listName];
    const wanted = sel[field];
    if (wanted && list.includes(wanted)) next[field] = wanted;
    else if (list.length === 1) next[field] = list[0];
    else return next;
  }
  const ingresses = optionsFor(offers, next).ingresses;
  if (sel.ingress && ingresses.includes(sel.ingress)) next.ingress = sel.ingress;
  else if (ingresses.length) next.ingress = ingresses[0];
  return next;
};
var findOffer = (offers, sel) => {
  if (!sel.course || !sel.shift || !sel.modality || !sel.campus || !sel.ingress) return null;
  return matchingOffers(offers, sel)[0] ?? null;
};
var searchCourses = (courses, query) => {
  const words = normalize(query).split(" ").filter(Boolean);
  if (!words.length) return courses;
  return courses.filter((c) => {
    const name = normalize(c);
    return words.every((w) => name.includes(w));
  });
};
var PARCELA_LEVE_ENTRY = 79;
var parcelaLeveEntryOr = (value) => {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : PARCELA_LEVE_ENTRY;
};
var PARCELA_LEVE_OPTIONS = [1, 2, 3];
var durationMonths = (offer) => offer.durationSemesters && offer.durationSemesters > 0 ? Math.round(offer.durationSemesters * 6) : null;
var parcelaLeveAvailable = (offer, entry = PARCELA_LEVE_ENTRY) => normalize(offer.courseName) !== "MEDICINA" && (durationMonths(offer) ?? 0) > 6 && offer.fullPrice > entry;
var computeParcelaLeve = (fullPrice, totalMonths, months, entry = PARCELA_LEVE_ENTRY) => {
  if (!(months > 0) || !(totalMonths > months) || !(fullPrice > entry)) return null;
  const diluted = round2((fullPrice - entry) * months);
  const installments = totalMonths - months;
  return { months, entry, diluted, installments, installment: round2(diluted / installments) };
};
var computeQuote = (offer, options = null) => {
  const opts = options && "pct" in options ? { extra: options } : options ?? {};
  const extra = opts.extra ?? null;
  const baseFirst = offer.terms.first ? termValue(offer.terms.first, offer.fullPrice) : null;
  const baseCt = offer.terms.ct ? termValue(offer.terms.ct, offer.fullPrice) : null;
  const validExtra = extra && extra.pct > 0 && extra.pct < 1 ? extra : null;
  const apply = (v) => v === null || !validExtra ? v : round2(v * (1 - validExtra.pct));
  let firstSemester = baseFirst;
  let continuous = baseCt;
  if (validExtra) {
    if (validExtra.scope === "all") {
      firstSemester = apply(baseFirst);
      continuous = apply(baseCt);
    } else {
      firstSemester = apply(baseFirst ?? baseCt);
    }
  }
  if (firstSemester !== null && continuous !== null && Math.abs(firstSemester - continuous) < 5e-3) firstSemester = null;
  const months = durationMonths(offer);
  const entry = opts.parcelaLeveEntry ?? PARCELA_LEVE_ENTRY;
  const parcelaLeve = opts.parcelaLeveMonths && months && parcelaLeveAvailable(offer, entry) ? computeParcelaLeve(offer.fullPrice, months, opts.parcelaLeveMonths, entry) : null;
  const plus = (v) => v === null || !parcelaLeve ? v : round2(v + parcelaLeve.installment);
  const firstAfter = parcelaLeve && parcelaLeve.months < 6 ? plus(firstSemester) : null;
  return {
    offer,
    fullPrice: offer.fullPrice,
    firstSemester,
    continuous,
    firstPayment: parcelaLeve ? parcelaLeve.entry : firstSemester ?? continuous,
    base: { firstSemester: baseFirst, continuous: baseCt },
    extra: validExtra,
    parcelaLeve,
    afterParcelaLeve: parcelaLeve ? { firstSemester: firstAfter, continuous: plus(continuous) } : null,
    parcelaLeveEntry: entry
  };
};
var discountOf = (value, fullPrice) => value === null || fullPrice <= 0 ? null : Math.max(0, 1 - value / fullPrice);
var formatBRL = (n) => n === null ? "\u2014" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
var formatPct = (fraction) => fraction === null ? "\u2014" : `${(fraction * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
var ACCENTED_WORDS = Object.fromEntries(
  "administra\xE7\xE3o agron\xF4mica algor\xEDtmica an\xE1lise anima\xE7\xE3o aut\xF4nomos biol\xF3gicas cibern\xE9tica ci\xEAncia ci\xEAncias com\xE9rcio computa\xE7\xE3o comunica\xE7\xE3o cont\xE1beis contempor\xE2nea conte\xFAdo cosm\xE9tica econ\xF4micas educa\xE7\xE3o el\xE9trica energ\xE9tica est\xE9tica \xE9ticos farm\xE1cia f\xEDsica forma\xE7\xE3o gest\xE3o governan\xE7a gr\xE1fico hist\xF3ria humanos imobili\xE1rios informa\xE7\xE3o ingl\xEAs intelig\xEAncia investiga\xE7\xE3o jur\xEDdicos l\xEDngua log\xEDstica manh\xE3 maracan\xE3 matem\xE1tica mec\xE2nica media\xE7\xE3o m\xEDdias neg\xF3cios nutri\xE7\xE3o pedag\xF3gica per\xEDcia pol\xEDticas portu\xE1ria portuguesa produ\xE7\xE3o p\xFAblica qu\xEDmica rela\xE7\xF5es seguran\xE7a servi\xE7o servi\xE7os terap\xEAuticas tr\xE2nsito transi\xE7\xE3o tecn\xF3logo tecnologias tecnologia".split(" ").map((w) => [stripAccents(w).toLowerCase(), w])
);
var KEEP_UPPER = /* @__PURE__ */ new Set(["ia", "ti", "ead", "rj", "r9", "ux", "ui", "ii", "iii"]);
var LOWER_WORDS = /* @__PURE__ */ new Set(["de", "da", "do", "das", "dos", "e", "em", "para", "a", "o", "com", "no", "na", "ao"]);
var titleCase = (value) => value.toLowerCase().split(/(\s+|-|&|\/|\(|\))/).map((w, i) => {
  if (!w.trim() || /^(\s+|-|&|\/|\(|\))$/.test(w)) return w;
  if (KEEP_UPPER.has(w)) return w.toUpperCase();
  if (i > 0 && LOWER_WORDS.has(w)) return w;
  const word = ACCENTED_WORDS[stripAccents(w)] ?? w;
  return word.charAt(0).toUpperCase() + word.slice(1);
}).join("");
var DEFAULT_MESSAGE_TEMPLATE = `{saudacao} Tudo bem? \u{1F60A}

Seguem os valores do curso que conversamos:

\u{1F393} *{curso}* ({grau})
\u{1F4CD} {unidade}
\u{1F552} {modalidade} \xB7 {turno}
\u23F3 Dura\xE7\xE3o: {duracao}

\u{1F4B0} Mensalidade integral: ~{mensalidade_integral}~
{condicao}
{bolsa_extra}
{parcela_leve}

Ficou com alguma d\xFAvida? Posso garantir essa condi\xE7\xE3o para voc\xEA agora mesmo!`;
var COMPARISON_MESSAGE_TEMPLATE = `{saudacao} Tudo bem? \u{1F60A}

Seguem os valores do curso que conversamos:

\u{1F393} *{curso}* ({grau})
\u{1F4CD} {unidade}
\u{1F552} {modalidade} \xB7 {turno}
\u23F3 Dura\xE7\xE3o: {duracao}

{comparativo}
{bolsa_extra}

Ficou com alguma d\xFAvida? Posso garantir essa condi\xE7\xE3o para voc\xEA agora mesmo!`;
var MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Mar\xE7o",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro"
];
var COMPARISON_DEFAULT_PARCELA_LEVE = 3;
var defaultStartMonth = (date = /* @__PURE__ */ new Date()) => {
  const m = date.getMonth() + 1;
  if (m >= 10) return 1;
  if (m >= 4 && m <= 6) return 7;
  return m;
};
var formatUpdatedAt = (iso, timeZone) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const opts = timeZone ? { timeZone } : {};
  const date = d.toLocaleDateString("pt-BR", { ...opts, day: "2-digit", month: "2-digit", year: "numeric" });
  const time = d.toLocaleTimeString("pt-BR", { ...opts, hour: "2-digit", minute: "2-digit" });
  return `${date} \xE0s ${time}`;
};
var monthAt = (start, offset) => MONTH_NAMES[((start - 1 + offset) % 12 + 12) % 12];
var joinPt = (items) => items.length <= 1 ? items[0] ?? "" : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
var comparisonText = (quote, startMonth) => {
  const { offer, extra } = quote;
  const start = startMonth >= 1 && startMonth <= 12 ? Math.round(startMonth) : 1;
  const total = durationMonths(offer);
  const lines = [];
  const plMonths = quote.parcelaLeve?.months ?? COMPARISON_DEFAULT_PARCELA_LEVE;
  const entry = quote.parcelaLeveEntry;
  const withPl = parcelaLeveAvailable(offer, entry) ? computeQuote(offer, { extra, parcelaLeveMonths: plMonths, parcelaLeveEntry: entry }) : null;
  const pl = withPl?.parcelaLeve;
  if (withPl && pl && withPl.afterParcelaLeve) {
    const after = withPl.afterParcelaLeve;
    const names = Array.from({ length: pl.months }, (_, i) => monthAt(start, i));
    lines.push("*Com Parcela Leve*");
    lines.push(pl.months === 1 ? `O primeiro m\xEAs *${formatBRL(pl.entry)}* (${names[0]})` : `Os ${pl.months} primeiros meses *${formatBRL(pl.entry)}* cada (${joinPt(names)})`);
    const firstRest = after.firstSemester ?? after.continuous;
    if (firstRest !== null && pl.months < 6) {
      const range = pl.months === 5 ? `em ${monthAt(start, 5)}` : `de ${monthAt(start, pl.months)} a ${monthAt(start, 5)}`;
      lines.push(`A\xED ${range} vai pagar *${formatBRL(firstRest)}*`);
    }
    if (after.continuous !== null) lines.push(`E de ${monthAt(start, 6)} ao fim do curso vai pagar *${formatBRL(after.continuous)}*`);
    lines.push("");
    lines.push("*Sem Parcela Leve*");
  }
  const without = computeQuote(offer, { extra, parcelaLeveEntry: entry });
  const first = without.firstSemester ?? without.continuous;
  const short = total !== null && total <= 6;
  if (first !== null) {
    lines.push(short ? `*${formatBRL(first)}* por m\xEAs (de ${monthAt(start, 0)} a ${monthAt(start, (total ?? 6) - 1)})` : `*${formatBRL(first)}* nos 6 primeiros meses (de ${monthAt(start, 0)} a ${monthAt(start, 5)})`);
  }
  if (!short && without.continuous !== null) {
    lines.push(`*${formatBRL(without.continuous)}* no restante do curso (de ${monthAt(start, 6)} ao fim)`);
  }
  return lines.join("\n");
};
var firstName = (name) => clean(name).split(" ")[0] ?? "";
var messageVariables = (quote, ctx = {}) => {
  const { offer, extra } = quote;
  const name = clean(ctx.candidateName);
  const cap = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  const nome = name ? name.split(" ").map((w) => cap(w.toLowerCase())).join(" ") : "";
  const conditionLines = [];
  const pl = quote.parcelaLeve;
  const after = quote.afterParcelaLeve;
  if (pl && after) {
    conditionLines.push(pl.months === 1 ? `\u2705 1\xAA mensalidade: *${formatBRL(pl.entry)}*` : `\u2705 ${pl.months} primeiras mensalidades: *${formatBRL(pl.entry)}*/m\xEAs`);
    if (after.firstSemester !== null) {
      conditionLines.push(`\u2705 Demais meses do 1\xBA semestre: *${formatBRL(after.firstSemester)}*/m\xEAs`);
      if (after.continuous !== null) conditionLines.push(`\u2705 Demais semestres: *${formatBRL(after.continuous)}*/m\xEAs`);
    } else if (after.continuous !== null) {
      conditionLines.push(`\u2705 Demais mensalidades: *${formatBRL(after.continuous)}*/m\xEAs`);
    }
  } else if (quote.firstSemester !== null) {
    conditionLines.push(`\u2705 1\xBA semestre: *${formatBRL(quote.firstSemester)}*/m\xEAs`);
    if (quote.continuous !== null) conditionLines.push(`\u2705 Demais semestres: *${formatBRL(quote.continuous)}*/m\xEAs`);
  } else if (quote.continuous !== null) {
    conditionLines.push(`\u2705 Com bolsa: *${formatBRL(quote.continuous)}*/m\xEAs`);
  }
  const extraLine = extra ? `\u{1F381} J\xE1 inclui ${extra.name.trim() || "bolsa extra"} de ${formatPct(extra.pct)}${extra.scope === "first" ? " no 1\xBA semestre" : ""}` : "";
  const parcelaLeveLine = pl ? `\u{1F4A1} Parcela Leve ${pl.months}: a diferen\xE7a das ${pl.months === 1 ? "primeira mensalidade" : `${pl.months} primeiras mensalidades`} \xE9 dilu\xEDda em ${pl.installments} parcelas de ${formatBRL(pl.installment)}, j\xE1 somadas aos valores acima.` : "";
  return {
    saudacao: nome ? `Ol\xE1, ${firstName(nome)}!` : "Ol\xE1!",
    nome,
    curso: titleCase(offer.courseName),
    grau: offer.degree ? titleCase(offer.degree) : "",
    turno: titleCase(offer.shift),
    modalidade: offer.modality === "EAD" ? "EAD" : titleCase(offer.modality),
    unidade: titleCase(offer.campus),
    ingresso: ingressLabel(offer.ingress),
    duracao: offer.durationSemesters ? `${offer.durationSemesters} semestres` : "",
    mensalidade_integral: formatBRL(quote.fullPrice),
    valor_com_desconto: formatBRL(quote.firstPayment),
    valor_1s: formatBRL(quote.firstSemester ?? quote.continuous),
    valor_ct: formatBRL(quote.continuous),
    desconto: formatPct(discountOf(quote.firstPayment, quote.fullPrice)),
    condicao: conditionLines.join("\n"),
    bolsa_extra: extraLine,
    parcela_leve: parcelaLeveLine,
    valor_parcela_leve: pl ? formatBRL(pl.installment) : "",
    comparativo: comparisonText(quote, ctx.startMonth ?? defaultStartMonth()),
    vendedor: clean(ctx.sellerName)
  };
};
var renderTemplate = (template, vars) => {
  const lines = template.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  for (const line of lines) {
    let hadVar = false;
    const filled = line.replace(/\{([a-z0-9_]+)\}/gi, (whole, key) => {
      const k = key.toLowerCase();
      if (!(k in vars)) return whole;
      hadVar = true;
      return vars[k];
    });
    if (hadVar && !filled.trim()) continue;
    out.push(filled.replace(/\s+$/, ""));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
};
var renderMessage = (template, quote, ctx = {}) => renderTemplate(template || DEFAULT_MESSAGE_TEMPLATE, messageVariables(quote, ctx));

// src/lib/priceUnits.ts
var AREA_CAMPUSES = [
  { unit: "COPACABANA - DORIVAL CAYMMI", name: "COPACABANA - DORIVAL CAYMMI", label: "Copacabana" },
  { unit: "COPACABANA - DORIVAL CAYMMI", name: "POLO COPACABANA - RIO DE JANEIRO - RJ", label: "Copacabana" },
  { unit: "RECREIO", name: "RECREIO", label: "Recreio" },
  { unit: "RECREIO", name: "POLO BARRA WORLD - RECREIO - RJ", label: "Recreio (Barra World)" },
  { unit: "BARRA DA TIJUCA - TOM JOBIM", name: "BARRA DA TIJUCA - TOM JOBIM", label: "Barra (Tom Jobim)" },
  { unit: "BARRA DA TIJUCA - TOM JOBIM", name: "POLO TOM JOBIM - BARRA DA TIJUCA - RJ", label: "Barra (Tom Jobim)" },
  { unit: "BARRA DA TIJUCA - TOM JOBIM", name: "POLO GERAL AO VIVO", label: "Geral ao Vivo" },
  { unit: "R9 - TAQUARA", name: "R9 - TAQUARA", label: "Taquara (R9)", taquara: true },
  { unit: "R9 - TAQUARA", name: "POLO R9 - TAQUARA - RJ", label: "Taquara (R9)", taquara: true },
  { unit: "CAMPO GRANDE RJ", name: "CAMPO GRANDE (RJ)", label: "Campo Grande" },
  { unit: "CAMPO GRANDE RJ", name: "POLO WEST SHOPPING - CAMPO GRANDE - RJ", label: "Campo Grande (West)" },
  { unit: "MARACANA", name: "MARACANA", label: "Maracan\xE3" },
  { unit: "MARACANA", name: "POLO MARACANA - RIO DE JANEIRO - RJ", label: "Maracan\xE3" },
  { unit: "SULACAP", name: "SULACAP", label: "Sulacap" },
  { unit: "SULACAP", name: "POLO SULACAP - RIO DE JANEIRO - RJ", label: "Sulacap" },
  { unit: "SANTA CRUZ", name: "SANTA CRUZ", label: "Santa Cruz" },
  { unit: "SANTA CRUZ", name: "POLO SANTA CRUZ - RIO DE JANEIRO - RJ", label: "Santa Cruz" },
  { unit: "BARRA III - VARGEM PEQUENA", name: "BARRA III - VARGEM PEQUENA", label: "Vargem Pequena" },
  { unit: "BARRA III - VARGEM PEQUENA", name: "POLO VARGEM PEQUENA - RIO DE JANEIRO - RJ", label: "Vargem Pequena" },
  { unit: "ANGRA DOS REIS", name: "ANGRA DOS REIS", label: "Angra dos Reis" },
  { unit: "ANGRA DOS REIS", name: "POLO JACUECANGA I - ANGRA DOS REIS - RJ", label: "Angra (Jacuecanga)" },
  { unit: "CENTRO I - PRESIDENTE VARGAS", name: "CENTRO I - PRESIDENTE VARGAS", label: "Centro (Pres. Vargas)" },
  { unit: "CENTRO I - PRESIDENTE VARGAS", name: "POLO CENTRO I - RIO DE JANEIRO - RJ", label: "Centro I" }
];
var campusKey = (value) => stripAccents(value).toUpperCase().replace(/[^A-Z0-9�]+/g, " ").trim();
var BY_KEY = new Map(AREA_CAMPUSES.map((c) => [campusKey(c.name), c]));
var BY_NAME = new Map(AREA_CAMPUSES.map((c) => [c.name, c]));
var campusLabel = (campus) => BY_NAME.get(campus)?.label ?? null;

// src/lib/whatsappBot.ts
var LIST_MAX = 10;
var COMPARE = 4;
var PAGE_SIZE = 9;
var cut = (text, max) => text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}\u2026`;
var normalize2 = (v) => stripAccents(v).replace(/\s+/g, " ").trim().toUpperCase();
var tableTag = (table) => {
  const tag = table.id.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "x";
  return table.scope === "area" ? `u${tag.slice(1)}` : tag;
};
var EXTRA_NAME_MAX = 40;
var cleanExtraName = (name) => cut(name.replace(/[:\r\n]+/g, " ").replace(/\s+/g, " ").trim(), EXTRA_NAME_MAX);
var encodeExtra = (extra) => {
  if (!extra) return ["-", "-", ""];
  if (extra.kind === "none") return ["0", "-", ""];
  if (extra.kind === "sheet") return ["n", "-", ""];
  return [String(extra.pct), extra.scope === "first" ? "f" : extra.scope === "all" ? "a" : "-", cleanExtraName(extra.name ?? "")];
};
var decodeExtra = (bx, bs, name) => {
  if (bx === "-") return void 0;
  if (bx === "0") return { kind: "none" };
  if (bx === "n") return { kind: "sheet" };
  const pct = Number(bx);
  if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) return null;
  if (bs !== "-" && bs !== "f" && bs !== "a") return null;
  return { kind: "pct", pct, name: name || void 0, scope: bs === "f" ? "first" : bs === "a" ? "all" : void 0 };
};
var parseExtraInput = (text) => {
  const num = String.raw`(?<!\d)(\d{1,3}(?:[.,]\d{1,2})?)(?!\d)`;
  const m = text.match(new RegExp(`${num}\\s*%`)) ?? text.match(new RegExp(num));
  if (!m || m.index === void 0) return null;
  const pct = Number(m[1].replace(",", "."));
  if (!(pct > 0 && pct < 100)) return null;
  const rest = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/^[\s\-–—,.;:]+|[\s\-–—,.;:]+$/g, "");
  return { pct: Math.round(pct * 100) / 100, name: cleanExtraName(rest) };
};
var encodeState = (table, st) => {
  const { offers } = table;
  const idx = (list, v) => v === void 0 ? "-" : String(list.indexOf(v));
  const o0 = optionsFor(offers, {});
  const o1 = optionsFor(offers, { course: st.sel.course });
  const o2 = optionsFor(offers, { course: st.sel.course, shift: st.sel.shift });
  const o3 = optionsFor(offers, { course: st.sel.course, shift: st.sel.shift, modality: st.sel.modality });
  return [
    "s",
    tableTag(table),
    idx(o0.courses, st.sel.course),
    idx(o1.shifts, st.sel.shift),
    idx(o2.modalities, st.sel.modality),
    idx(o3.campuses, st.sel.campus),
    st.sel.ingress ?? "-",
    st.pl < 0 ? "-" : String(st.pl),
    ...encodeExtra(st.extra)
  ].join(":").replace(/:$/, "");
};
var decodeState = (table, id) => {
  const p = id.split(":");
  if (p.length === 8) p.push("-", "-");
  if (p.length < 10 || p[0] !== "s" || p[1] !== tableTag(table)) return null;
  const extraName = p.slice(10).join(":");
  const { offers } = table;
  const pick = (list, raw) => {
    if (raw === "-") return void 0;
    const v = list[Number(raw)];
    if (v === void 0) throw new Error("\xEDndice inv\xE1lido");
    return v;
  };
  try {
    const sel = {};
    sel.course = pick(optionsFor(offers, {}).courses, p[2]);
    sel.shift = pick(optionsFor(offers, { course: sel.course }).shifts, p[3]);
    sel.modality = pick(optionsFor(offers, { ...sel }).modalities, p[4]);
    sel.campus = pick(optionsFor(offers, { ...sel }).campuses, p[5]);
    if (p[6] !== "-") {
      if (!INGRESS_TYPES.some((t) => t.key === p[6])) return null;
      sel.ingress = p[6];
    }
    const pl = p[7] === "-" ? -1 : Number(p[7]);
    if (!Number.isInteger(pl) || pl < -1 || pl > COMPARE) return null;
    const extra = decodeExtra(p[8], p[9], extraName);
    if (extra === null) return null;
    return { sel, extra, pl };
  } catch {
    return null;
  }
};
var WELCOME = "\u{1F44B} Ol\xE1! Eu sou o bot de pre\xE7os do *R9*.\n\nDigite o *nome do curso* (ou parte dele) e eu te passo os valores.\nEx.: _direito_, _adm_, _an\xE1lise de sistemas_";
var NEW_QUERY_BUTTON = { id: "novo", title: "\u{1F504} Nova consulta" };
var AREA_WELCOME = "\u{1F44B} Ol\xE1! Eu sou o *R9Hub*, o bot de pre\xE7os da Est\xE1cio.\n\nDigite o *nome do curso* (ou parte dele) e eu te passo os valores.\nEx.: _direito_, _adm_, _an\xE1lise de sistemas_";
var welcomeFor = (table) => [{ kind: "text", body: table.scope === "area" ? AREA_WELCOME : WELCOME }];
var courseList = (table, query, page) => {
  const courses = optionsFor(table.offers, {}).courses;
  const found = searchCourses(courses, query);
  if (!found.length) {
    return [{ kind: "text", body: `N\xE3o encontrei nenhum curso com "${cut(query, 40)}". \u{1F914}

Tente s\xF3 uma parte do nome, por exemplo: _adm_, _direito_, _enfermagem_.` }];
  }
  if (found.length === 1) return nextStep(table, { sel: { course: found[0] }, pl: -1 });
  const start = page * PAGE_SIZE;
  const slice = found.slice(start, start + PAGE_SIZE);
  const hasMore = found.length > start + PAGE_SIZE;
  const rows = slice.map((course) => {
    const title = titleCase(course);
    return {
      id: encodeState(table, { sel: { course }, pl: -1 }),
      title: cut(title, 24),
      description: title.length > 24 ? cut(title, 72) : void 0
    };
  });
  if (hasMore) rows.push({ id: `p:${page + 1}:${cut(query, 150)}`, title: "Ver mais cursos \u27A1\uFE0F", description: `${found.length - start - PAGE_SIZE} curso(s) a mais` });
  return [{
    kind: "list",
    body: `Encontrei *${found.length}* cursos com "${cut(query, 40)}". Qual deles?`,
    button: "Escolher curso",
    rows: rows.slice(0, LIST_MAX)
  }];
};
var choice = (body, button, options) => {
  if (options.length <= 3 && options.every((o) => !o.description && o.title.length <= 20)) {
    return { kind: "buttons", body, buttons: options.map((o) => ({ id: o.id, title: cut(o.title, 20) })) };
  }
  return {
    kind: "list",
    body,
    button,
    rows: options.slice(0, LIST_MAX).map((o) => ({ id: o.id, title: cut(o.title, 24), description: o.description && cut(o.description, 72) }))
  };
};
var scopeText = (scope) => scope === "first" ? "s\xF3 no 1\xBA semestre" : "no curso todo";
var resolveExtra = (offer, extra) => {
  if (extra?.kind === "sheet" && offer.negotiation) {
    return { pct: offer.negotiation.pct, name: "", scope: offer.negotiation.scope };
  }
  if (extra?.kind === "pct" && extra.scope) return { pct: extra.pct / 100, name: extra.name ?? "", scope: extra.scope };
  return null;
};
var header = (sel, extra) => {
  const parts = [
    sel.course && `\u{1F393} *${titleCase(sel.course)}*`,
    [sel.shift && titleCase(sel.shift), sel.modality && (sel.modality === "EAD" ? "EAD" : titleCase(sel.modality))].filter(Boolean).join(" \xB7 "),
    sel.campus && `\u{1F4CD} ${titleCase(sel.campus)}`,
    sel.ingress && `\u{1F6AA} ${ingressLabel(sel.ingress)}`,
    extra && `\u{1F381} ${extra.name || "Bolsa extra"} de ${formatPct(extra.pct)} ${scopeText(extra.scope)}`
  ].filter(Boolean);
  return parts.join("\n");
};
var TYPE_EXTRA_PREFIX = "d:";
var TYPE_EXTRA_PROMPT = "\u270F\uFE0F Digite o *percentual* e o *nome da bolsa*, numa mensagem s\xF3.\n\nEx.: _15 Bolsa Indica\xE7\xE3o_ ou _12,5% Conv\xEAnio Empresa_\n\nPara voltar \xE0 lista, digite *cancelar*.";
var extraChoice = (table, sel) => ({
  kind: "buttons",
  body: `${header(sel)}

Tem *bolsa extra*? (desconto a mais, sobre o valor da oferta)`,
  buttons: [
    { id: encodeState(table, { sel, extra: { kind: "none" }, pl: -1 }), title: "Sem bolsa extra" },
    { id: TYPE_EXTRA_PREFIX + encodeState(table, { sel, pl: -1 }), title: "\u270F\uFE0F Digitar % e nome" }
  ]
});
var CAMPUS_PAGE_PREFIX = "u:";
var pagedChoice = (body, button, options, page, pageId) => {
  if (options.length <= LIST_MAX) return choice(body, button, options);
  const pages = Math.ceil(options.length / PAGE_SIZE);
  const p = Math.min(Math.max(0, page), pages - 1);
  const slice = options.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
  const left = options.length - (p + 1) * PAGE_SIZE;
  const more = left > 0 ? { id: pageId(p + 1), title: "Ver mais unidades \u27A1\uFE0F", description: `Mais ${left} op\xE7\xE3o(\xF5es)` } : { id: pageId(0), title: "\u2B05\uFE0F Voltar ao come\xE7o", description: "Primeiras op\xE7\xF5es da lista" };
  return choice(body, button, [...slice, more]);
};
var nextStep = (table, raw, campusPage = 0) => {
  const { offers } = table;
  const sel = normalizeSelection(offers, raw.sel);
  if (!sel.course) return welcomeFor(table);
  const st = { sel, extra: raw.extra, pl: raw.pl };
  const opts = optionsFor(offers, sel);
  const top = header(sel);
  const opt = (patch, title, description) => ({ id: encodeState(table, { sel: { ...sel, ...patch }, pl: -1 }), title, description });
  if (!sel.shift) {
    return [choice(`${top}

Qual *turno*?`, "Escolher turno", opts.shifts.map((v) => opt({ shift: v }, titleCase(v))))];
  }
  if (!sel.modality) {
    return [choice(
      `${top}

Qual *modalidade*?`,
      "Escolher modalidade",
      opts.modalities.map((v) => opt({ modality: v }, v === "EAD" ? "EAD" : titleCase(v)))
    )];
  }
  if (!sel.campus) {
    const area = table.scope === "area";
    const options = opts.campuses.map((v) => {
      const label = area ? campusLabel(v) : null;
      return opt({ campus: v }, label ?? titleCase(v), label ? titleCase(v) : void 0);
    });
    if (area) options.sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
    const here = encodeState(table, { sel, pl: -1 });
    return [pagedChoice(`${top}

Qual *unidade*?`, "Escolher unidade", options, campusPage, (n) => `${CAMPUS_PAGE_PREFIX}${n}:${here}`)];
  }
  if (raw.sel.ingress === void 0 && opts.ingresses.length > 1) {
    return [choice(
      `${header({ ...sel, ingress: void 0 })}

Qual a *forma de ingresso*?`,
      "Escolher ingresso",
      opts.ingresses.map((k) => opt({ ingress: k }, ingressLabel(k)))
    )];
  }
  const offer = findOffer(offers, sel);
  if (!offer) return [{ kind: "text", body: "N\xE3o achei essa combina\xE7\xE3o na tabela. Digite o nome do curso para come\xE7ar de novo." }];
  if (!st.extra || st.extra.kind === "sheet" && !offer.negotiation) return [extraChoice(table, sel)];
  if (st.extra.kind === "pct" && !st.extra.scope) {
    const { pct, name } = st.extra;
    const to = (scope) => encodeState(table, { sel, extra: { kind: "pct", pct, name, scope }, pl: -1 });
    return [{
      kind: "buttons",
      body: `${header(sel)}

A ${name ? `*${name}*` : "bolsa extra"} de *${formatPct(pct / 100)}* vale para:`,
      buttons: [{ id: to("first"), title: "S\xF3 1\xBA semestre" }, { id: to("all"), title: "Curso todo" }]
    }];
  }
  const extra = resolveExtra(offer, st.extra);
  const entry = parcelaLeveEntryOr(table.parcelaLeveEntry);
  if (st.pl < 0 && parcelaLeveAvailable(offer, entry)) {
    const base = computeQuote(offer, { extra, parcelaLeveEntry: entry });
    const rows = [0, ...PARCELA_LEVE_OPTIONS].map((n) => {
      const q = computeQuote(offer, { extra, parcelaLeveMonths: n, parcelaLeveEntry: entry });
      const after = q.afterParcelaLeve?.firstSemester ?? q.afterParcelaLeve?.continuous;
      return {
        id: encodeState(table, { sel, extra: st.extra, pl: n }),
        title: n === 0 ? "Sem Parcela Leve" : `Parcela Leve ${n}`,
        description: n === 0 ? `${formatBRL(base.firstPayment)}/m\xEAs desde o in\xEDcio` : `${n}\xD7 ${formatBRL(entry)}, depois ${formatBRL(after ?? null)}/m\xEAs`
      };
    });
    rows.push({
      id: encodeState(table, { sel, extra: st.extra, pl: COMPARE }),
      title: "Com e sem (m\xEAs a m\xEAs)",
      description: `Os dois jeitos, com o nome dos meses (Parcela Leve ${COMPARISON_DEFAULT_PARCELA_LEVE})`
    });
    return [{ kind: "list", body: `${header(sel, extra)}

Vai usar *Parcela Leve*? (${formatBRL(entry)} nas primeiras mensalidades)`, button: "Escolher", rows }];
  }
  return finalMessages(table, offer, { sel, extra: st.extra, pl: Math.max(0, st.pl) });
};
var finalMessages = (table, offer, st) => {
  const compare = st.pl === COMPARE;
  const extra = resolveExtra(offer, st.extra);
  const entry = parcelaLeveEntryOr(table.parcelaLeveEntry);
  const quote = computeQuote(offer, { extra, parcelaLeveMonths: compare ? COMPARISON_DEFAULT_PARCELA_LEVE : st.pl, parcelaLeveEntry: entry });
  const template = compare ? COMPARISON_MESSAGE_TEMPLATE : table.template && table.template.trim() ? table.template : DEFAULT_MESSAGE_TEMPLATE;
  const text = renderMessage(template, quote);
  const buttons = [NEW_QUERY_BUTTON];
  if (parcelaLeveAvailable(offer, entry)) buttons.push({ id: encodeState(table, { sel: st.sel, extra: st.extra, pl: -1 }), title: "Mudar Parcela Leve" });
  buttons.push({ id: encodeState(table, { sel: st.sel, pl: -1 }), title: "Mudar bolsa extra" });
  return [
    { kind: "text", body: text },
    { kind: "buttons", body: "\u261D\uFE0F Encaminhe a mensagem acima para o candidato (segure a mensagem \u2192 Encaminhar).", buttons }
  ];
};
var GREETINGS = /* @__PURE__ */ new Set(["OI", "OLA", "OIE", "BOM DIA", "BOA TARDE", "BOA NOITE", "MENU", "INICIO", "AJUDA", "HELP", "COMECAR", "NOVO", "NOVA CONSULTA"]);
var STALE = [{ kind: "text", body: "\u{1F504} A tabela de pre\xE7os foi atualizada. Digite o nome do curso para come\xE7ar de novo." }];
function replyTo(input, table, pending = null) {
  if (!table || !table.offers.length) {
    return { messages: [{ kind: "text", body: "A tabela de pre\xE7os ainda n\xE3o foi carregada. Tente de novo mais tarde. \u{1F64F}" }] };
  }
  if (input.type === "other") return { messages: welcomeFor(table) };
  if (input.type === "text") {
    const text = input.text.trim();
    const norm = normalize2(text).replace(/[!?.,]/g, "").trim();
    if (pending) {
      const st2 = decodeState(table, pending);
      if (!st2) return { messages: STALE, pending: null };
      if (norm === "CANCELAR" || norm === "VOLTAR") return { messages: nextStep(table, st2), pending: null };
      const typed = parseExtraInput(text);
      if (typed) {
        return { messages: nextStep(table, { ...st2, extra: { kind: "pct", pct: typed.pct, name: typed.name || void 0 }, pl: -1 }), pending: null };
      }
    }
    const after = pending ? null : void 0;
    if (!norm || GREETINGS.has(norm) || norm.length < 2) return { messages: welcomeFor(table), pending: after };
    return { messages: courseList(table, text, 0), pending: after };
  }
  const { id } = input;
  if (id === NEW_QUERY_BUTTON.id) return { messages: welcomeFor(table) };
  if (id.startsWith("p:")) {
    const [, page, ...rest] = id.split(":");
    return { messages: courseList(table, rest.join(":"), Math.max(0, Number(page) || 0)) };
  }
  if (id.startsWith(CAMPUS_PAGE_PREFIX)) {
    const [, page, ...rest] = id.split(":");
    const st2 = decodeState(table, rest.join(":"));
    if (!st2) return { messages: STALE };
    return { messages: nextStep(table, st2, Math.max(0, Number(page) || 0)) };
  }
  if (id.startsWith(TYPE_EXTRA_PREFIX)) {
    const stateId = id.slice(TYPE_EXTRA_PREFIX.length);
    if (!decodeState(table, stateId)) return { messages: STALE };
    return { messages: [{ kind: "text", body: TYPE_EXTRA_PROMPT }], pending: stateId };
  }
  const st = decodeState(table, id);
  if (!st) return { messages: STALE };
  return { messages: nextStep(table, st) };
}
function tableDateNotice(table) {
  const when = table?.uploaded_at ? formatUpdatedAt(table.uploaded_at, "America/Sao_Paulo") : "";
  return when ? { kind: "text", body: `\u{1F4C5} Tabela de pre\xE7os atualizada em *${when}*.` } : null;
}

// server/whatsappWebhook.ts
var env = (name) => (process.env[name] || "").trim();
var GRAPH_VERSION = () => env("WHATSAPP_GRAPH_VERSION") || "v23.0";
var cache = /* @__PURE__ */ new Map();
var CACHE_MS = 6e4;
var scopeForNumber = (phoneNumberId) => {
  const area = env("WHATSAPP_AREA_PHONE_NUMBER_ID");
  return area && phoneNumberId === area ? "area" : "taquara";
};
var senderNumber = (scope) => scope === "area" ? env("WHATSAPP_AREA_PHONE_NUMBER_ID") : env("WHATSAPP_PHONE_NUMBER_ID");
async function rpc(name, args = {}) {
  const url = cleanUrl(env("SUPABASE_URL") || DEFAULT_SUPABASE_URL);
  const key = env("SUPABASE_ANON_KEY") || DEFAULT_SUPABASE_ANON_KEY;
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(args)
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
async function loadTable(scope) {
  const hit = cache.get(scope);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.table;
  let raw;
  if (scope === "area") {
    try {
      raw = await rpc("bot_course_price_data_area");
    } catch (err) {
      console.error("[whatsapp] bot das unidades sem bot_course_price_data_area (rodou supabase/bot-unidades.sql?)", err);
      raw = await rpc("bot_course_price_data");
    }
  } else {
    raw = await rpc("bot_course_price_data");
  }
  const data = raw;
  const table = data && data.id && Array.isArray(data.offers) ? {
    id: String(data.id),
    scope,
    offers: data.offers,
    template: typeof data.template === "string" ? data.template : null,
    uploaded_at: typeof data.uploaded_at === "string" ? data.uploaded_at : null,
    // Só vem depois de rodar supabase/textos-e-parcela-leve.sql; sem ele, R$ 79.
    parcelaLeveEntry: data.parcela_leve_entrada == null ? null : Number(data.parcela_leve_entrada)
  } : null;
  cache.set(scope, { table, at: Date.now() });
  return table;
}
var scoped = (scope, phone) => scope === "area" ? `area:${phone}` : phone;
var pendingKey = (phone, secret, scope = "taquara") => createHmac("sha256", secret).update(`pending:${scoped(scope, phone)}`).digest("hex");
async function getPending(phone, scope) {
  try {
    const value = await rpc("bot_pending_get", { p_key: pendingKey(phone, env("WHATSAPP_APP_SECRET"), scope) });
    return typeof value === "string" && value ? value : null;
  } catch (err) {
    console.error("[whatsapp] n\xE3o consegui ler a espera da bolsa (rodou supabase/bot-whatsapp.sql?)", err);
    return null;
  }
}
async function setPending(phone, scope, state) {
  try {
    await rpc("bot_pending_set", { p_key: pendingKey(phone, env("WHATSAPP_APP_SECRET"), scope), p_state: state });
  } catch (err) {
    console.error("[whatsapp] n\xE3o consegui guardar a espera da bolsa (rodou supabase/bot-whatsapp.sql?)", err);
  }
}
var dayKey = (phone, secret, scope = "taquara") => createHmac("sha256", secret).update(`day:${scoped(scope, phone)}`).digest("hex");
var todaySP = () => (/* @__PURE__ */ new Date()).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
var greetedToday = /* @__PURE__ */ new Map();
async function firstReplyToday(phone, scope) {
  const key = dayKey(phone, env("WHATSAPP_APP_SECRET"), scope);
  const today = todaySP();
  if (greetedToday.get(key) === today) return false;
  try {
    const first = await rpc("bot_first_today", { p_key: key }) === true;
    if (greetedToday.size > 5e3) greetedToday.clear();
    greetedToday.set(key, today);
    return first;
  } catch (err) {
    console.error("[whatsapp] n\xE3o consegui conferir a 1\xAA mensagem do dia (rodou supabase/bot-whatsapp.sql?)", err);
    return false;
  }
}
function validSignature(rawBody, header2, appSecret) {
  if (!header2 || !appSecret) return false;
  const expected = `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(header2.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}
function extractMessages(payload) {
  const out = [];
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const to = change.value?.metadata?.phone_number_id;
      for (const m of change.value?.messages ?? []) {
        let input = { type: "other" };
        if (m.type === "text" && m.text?.body) input = { type: "text", text: m.text.body };
        const replyId = m.interactive?.button_reply?.id || m.interactive?.list_reply?.id || m.button?.payload;
        if (m.type === "interactive" && replyId) input = { type: "reply", id: replyId };
        if (m.type === "button" && replyId) input = { type: "reply", id: replyId };
        out.push({ from: m.from, id: m.id, input, to });
      }
    }
  }
  return out;
}
function toGraphMessage(to, m) {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  if (m.kind === "text") return { ...base, type: "text", text: { body: m.body, preview_url: false } };
  if (m.kind === "buttons") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: m.body },
        action: { buttons: m.buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })) }
      }
    };
  }
  return {
    ...base,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: m.body },
      action: {
        button: m.button,
        sections: [{ title: "Op\xE7\xF5es", rows: m.rows.map((r) => r.description ? r : { id: r.id, title: r.title }) }]
      }
    }
  };
}
async function send(scope, to, messages) {
  const url = `https://graph.facebook.com/${GRAPH_VERSION()}/${senderNumber(scope)}/messages`;
  for (const m of messages) {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("WHATSAPP_TOKEN")}`, "Content-Type": "application/json" },
      body: JSON.stringify(toGraphMessage(to, m))
    });
    if (!res.ok) console.error("[whatsapp] falha ao enviar", res.status, await res.text());
  }
}
var seen = /* @__PURE__ */ new Set();
function GET(request) {
  const params = new URL(request.url).searchParams;
  const verify = env("WHATSAPP_VERIFY_TOKEN");
  if (params.get("hub.mode") === "subscribe" && verify && params.get("hub.verify_token") === verify) {
    return new Response(params.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}
async function POST(request) {
  const raw = await request.text();
  const secret = env("WHATSAPP_APP_SECRET");
  if (!secret) {
    console.error("[whatsapp] WHATSAPP_APP_SECRET n\xE3o configurado");
    return new Response("Not configured", { status: 500 });
  }
  if (!validSignature(raw, request.headers.get("x-hub-signature-256"), secret)) {
    return new Response("Invalid signature", { status: 401 });
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const messages = extractMessages(payload).filter((m) => !seen.has(m.id));
  if (!messages.length) return new Response("OK", { status: 200 });
  const tables = /* @__PURE__ */ new Map();
  const tableFor = async (scope) => {
    if (!tables.has(scope)) {
      try {
        tables.set(scope, await loadTable(scope));
      } catch (err) {
        console.error("[whatsapp] n\xE3o consegui ler a tabela de pre\xE7os", scope, err);
        tables.set(scope, null);
      }
    }
    return tables.get(scope) ?? null;
  };
  for (const m of messages) {
    seen.add(m.id);
    if (seen.size > 2e3) seen.clear();
    try {
      const scope = scopeForNumber(m.to);
      const table = await tableFor(scope);
      const pending = m.input.type === "text" && table ? await getPending(m.from, scope) : null;
      const reply = replyTo(m.input, table, pending);
      if (reply.pending !== void 0 && (reply.pending !== null || pending !== null)) await setPending(m.from, scope, reply.pending);
      const notice = tableDateNotice(table);
      const out = notice && await firstReplyToday(m.from, scope) ? [notice, ...reply.messages] : reply.messages;
      await send(scope, m.from, out);
    } catch (err) {
      console.error("[whatsapp] erro ao responder", m.from.slice(-4), err);
    }
  }
  return new Response("OK", { status: 200 });
}
export {
  GET,
  POST,
  dayKey,
  extractMessages,
  pendingKey,
  scopeForNumber,
  toGraphMessage,
  validSignature
};
