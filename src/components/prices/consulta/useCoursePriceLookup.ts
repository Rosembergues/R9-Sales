import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import {
  COMPARISON_DEFAULT_PARCELA_LEVE,
  COMPARISON_MESSAGE_TEMPLATE,
  DEFAULT_MESSAGE_TEMPLATE,
  type BonusScope,
  type MessageStyle,
  defaultStartMonth,
  type ExtraBonus,
  type ParsedCoursePriceSheet,
  type Selection,
  computeQuote,
  findOffer,
  normalizeBrPhone,
  normalizeSelection,
  parcelaLeveAvailable,
  parcelaLeveEntryOr,
  optionsFor,
  renderMessage,
  whatsappLink,
} from '../../../lib/coursePrices';
import {
  type StoredCoursePriceTable,
  cachedCoursePriceTable,
  cachedMessageTemplate,
  cachedParcelaLeveEntry,
  describeCoursePriceError,
  loadActiveCoursePriceTable,
  loadMessageTemplate,
  loadParcelaLeveEntry,
  readCoursePriceFile,
  saveCoursePriceTable,
  saveMessageTemplate,
  saveParcelaLeveEntry,
} from '../../../lib/coursePricesService';
import { errorText } from '../../../lib/errors';

/** Estado e ações da Consulta de Preços. Os blocos da tela recebem o resultado como `st`. */
export function useCoursePriceLookup() {
  const { currentUser } = useAuth();

  // Tabela e modelo: abre com o que está no navegador e confere no servidor.
  const [table, setTable] = useState<StoredCoursePriceTable | null>(() => cachedCoursePriceTable());
  const [template, setTemplate] = useState<string>(() => cachedMessageTemplate() || DEFAULT_MESSAGE_TEMPLATE);
  const [parcelaLeveEntry, setParcelaLeveEntry] = useState<number>(() => cachedParcelaLeveEntry());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [t, tpl, entry] = await Promise.all([loadActiveCoursePriceTable(), loadMessageTemplate(), loadParcelaLeveEntry()]);
      setTable(t);
      setTemplate(tpl);
      setParcelaLeveEntry(entry);
    } catch (e) {
      setLoadError(describeCoursePriceError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const offers = useMemo(() => table?.offers ?? [], [table]);

  // Seleção (selects encadeados)
  const [selection, setSelectionRaw] = useState<Selection>({});
  const setSelection = useCallback((patch: Partial<Selection>) => {
    setSelectionRaw(prev => normalizeSelection(offers, { ...prev, ...patch }));
  }, [offers]);
  const clearSelection = useCallback(() => setSelectionRaw({}), []);

  // Tabela nova pode não ter o curso escolhido: reajusta.
  useEffect(() => {
    setSelectionRaw(prev => (prev.course ? normalizeSelection(offers, prev) : prev));
  }, [offers]);

  const options = useMemo(() => optionsFor(offers, selection), [offers, selection]);
  const offer = useMemo(() => findOffer(offers, selection), [offers, selection]);

  // Bolsa extra: "Possui bolsa extra?" → % e nome. Começa com a sugestão da planilha.
  const [extraEnabled, setExtraEnabled] = useState(false);
  const [extraPct, setExtraPct] = useState('');
  const [extraName, setExtraName] = useState('');
  const [extraScope, setExtraScope] = useState<BonusScope>('first');

  const toggleExtra = (enabled: boolean) => {
    setExtraEnabled(enabled);
    if (enabled && !extraPct && offer?.negotiation) {
      setExtraPct(String(Math.round(offer.negotiation.pct * 10000) / 100).replace('.', ','));
      setExtraScope(offer.negotiation.scope);
    }
  };

  const extraPctNumber = Number(extraPct.replace(',', '.'));
  const extraValid = extraEnabled && Number.isFinite(extraPctNumber) && extraPctNumber > 0 && extraPctNumber < 100;
  // Parcela Leve: 0 = sem; 1, 2 ou 3 primeiras mensalidades pelo valor de entrada (padrão R$ 79).
  const [parcelaLeveMonths, setParcelaLeveMonths] = useState(0);
  const canParcelaLeve = offer ? parcelaLeveAvailable(offer, parcelaLeveEntry) : false;

  const quote = useMemo(() => {
    if (!offer) return null;
    const extra: ExtraBonus | null = extraValid ? { pct: extraPctNumber / 100, name: extraName, scope: extraScope } : null;
    return computeQuote(offer, { extra, parcelaLeveMonths: canParcelaLeve ? parcelaLeveMonths : 0, parcelaLeveEntry });
  }, [offer, extraValid, extraPctNumber, extraName, extraScope, canParcelaLeve, parcelaLeveMonths, parcelaLeveEntry]);

  // Mensagem
  const [candidateName, setCandidateName] = useState('');
  const [phone, setPhone] = useState('');
  // Estilo do texto: padrão (modelo da equipe) ou mês a mês com e sem Parcela Leve.
  const [messageStyle, setMessageStyleRaw] = useState<MessageStyle>('padrao');
  const [startMonth, setStartMonth] = useState(() => defaultStartMonth());
  const setMessageStyle = (style: MessageStyle) => {
    setMessageStyleRaw(style);
    // O comparativo precisa de uma Parcela Leve: sem escolha, usa a 3.
    if (style === 'comparativo' && parcelaLeveMonths === 0) setParcelaLeveMonths(COMPARISON_DEFAULT_PARCELA_LEVE);
  };
  const generatedMessage = useMemo(
    () => (quote
      ? renderMessage(messageStyle === 'comparativo' ? COMPARISON_MESSAGE_TEMPLATE : template, quote,
        { candidateName, sellerName: currentUser?.name, startMonth })
      : ''),
    [quote, template, messageStyle, startMonth, candidateName, currentUser?.name],
  );
  // O vendedor pode ajustar o texto à mão; qualquer mudança nas escolhas refaz o texto.
  const [editedMessage, setEditedMessage] = useState<string | null>(null);
  useEffect(() => { setEditedMessage(null); }, [generatedMessage]);
  const message = editedMessage ?? generatedMessage;

  const phoneDigits = normalizeBrPhone(phone);
  const phoneInvalid = phone.trim() !== '' && !phoneDigits;
  const whatsappUrl = message ? whatsappLink(phone, message) : '';

  const [copied, setCopied] = useState(false);
  const copyMessage = async () => {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message);
    } catch {
      // Navegador sem permissão de área de transferência: cópia pelo jeito antigo.
      const ta = document.createElement('textarea');
      ta.value = message;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  // Atualização da tabela (admin)
  const [parsed, setParsed] = useState<ParsedCoursePriceSheet | null>(null);
  const [parsing, setParsing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  const readFile = async (file: File) => {
    setImportError(null);
    setImportSuccess(null);
    setParsed(null);
    setParsing(true);
    try {
      setParsed(await readCoursePriceFile(file));
    } catch (e) {
      setImportError(errorText(e, 'Não consegui ler a planilha.'));
    } finally {
      setParsing(false);
    }
  };

  const publish = async () => {
    if (!parsed || parsed.errors.length || !parsed.offers.length) return;
    setPublishing(true);
    setImportError(null);
    try {
      const saved = await saveCoursePriceTable(parsed, { id: currentUser?.id, name: currentUser?.name });
      setTable(saved);
      setParsed(null);
      setImportSuccess(`Tabela publicada: ${saved.offer_count} ofertas de ${saved.source_rows} linhas.`);
    } catch (e) {
      setImportError(describeCoursePriceError(e));
    } finally {
      setPublishing(false);
    }
  };

  const discardParsed = () => setParsed(null);

  // Modelo do texto (admin)
  const [templateDraft, setTemplateDraft] = useState<string | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateMessage, setTemplateMessage] = useState<string | null>(null);
  const startEditTemplate = () => { setTemplateDraft(template); setTemplateMessage(null); };
  const cancelEditTemplate = () => setTemplateDraft(null);
  const commitTemplate = async () => {
    if (templateDraft === null) return;
    setSavingTemplate(true);
    setTemplateMessage(null);
    try {
      const value = templateDraft.trim() ? templateDraft : DEFAULT_MESSAGE_TEMPLATE;
      await saveMessageTemplate(value, currentUser?.id);
      setTemplate(value);
      setTemplateDraft(null);
      setTemplateMessage('Modelo salvo para toda a equipe.');
    } catch (e) {
      setTemplateMessage(describeCoursePriceError(e));
    } finally {
      setSavingTemplate(false);
    }
  };

  // Valor da Parcela Leve (admin)
  const [entryDraft, setEntryDraft] = useState<string | null>(null);
  const [savingEntry, setSavingEntry] = useState(false);
  const [entryMessage, setEntryMessage] = useState<string | null>(null);
  const startEditEntry = () => { setEntryDraft(String(parcelaLeveEntry).replace('.', ',')); setEntryMessage(null); };
  const cancelEditEntry = () => setEntryDraft(null);
  const entryDraftNumber = entryDraft === null ? null : Number(entryDraft.trim().replace(',', '.'));
  const entryDraftInvalid = entryDraftNumber !== null && !(Number.isFinite(entryDraftNumber) && entryDraftNumber > 0);
  const commitEntry = async () => {
    if (entryDraftNumber === null || entryDraftInvalid) return;
    const value = parcelaLeveEntryOr(entryDraftNumber);
    setSavingEntry(true);
    setEntryMessage(null);
    try {
      await saveParcelaLeveEntry(value, currentUser?.id);
      setParcelaLeveEntry(value);
      setEntryDraft(null);
      setEntryMessage('Valor salvo. Vale no site agora e no bot em até 1 minuto.');
    } catch (e) {
      setEntryMessage(describeCoursePriceError(e));
    } finally {
      setSavingEntry(false);
    }
  };

  return {
    // dados
    table, loading, loadError, refresh, offers,
    // seleção
    selection, setSelection, clearSelection, options, offer, quote,
    // bolsa extra
    extraEnabled, toggleExtra, extraPct, setExtraPct, extraName, setExtraName, extraScope, setExtraScope,
    parcelaLeveMonths, setParcelaLeveMonths, canParcelaLeve,
    extraInvalid: extraEnabled && extraPct.trim() !== '' && !extraValid,
    // mensagem
    candidateName, setCandidateName, phone, setPhone, phoneInvalid, phoneDigits,
    messageStyle, setMessageStyle, startMonth, setStartMonth,
    message, setEditedMessage, messageEdited: editedMessage !== null, resetMessage: () => setEditedMessage(null),
    whatsappUrl, copyMessage, copied,
    // atualização (admin)
    parsed, parsing, publishing, importError, importSuccess, readFile, publish, discardParsed,
    // modelo (admin)
    template, templateDraft, setTemplateDraft, startEditTemplate, cancelEditTemplate, commitTemplate,
    savingTemplate, templateMessage,
    // valor da Parcela Leve (admin)
    parcelaLeveEntry, entryDraft, setEntryDraft, entryDraftInvalid, startEditEntry, cancelEditEntry, commitEntry,
    savingEntry, entryMessage,
  };
}

export type CoursePriceLookupState = ReturnType<typeof useCoursePriceLookup>;
