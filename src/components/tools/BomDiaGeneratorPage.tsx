import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, AlertCircle, Loader2, FileText, Sparkles, Database, Pencil } from 'lucide-react';
import { bomDiaDoSistema, type BusinessUnit } from '../../lib/bomDia';
import type { Snapshot } from '../../lib/relatorioSemanal/fromSystem';
import { BomDiaFullCard, BOM_DIA_CARD_WIDTH } from './BomDiaFullCard';
import { addDaysIso, numbersDate, todayLocalIso } from '../../lib/dates';
import { downloadUrl } from '../../lib/download';
import { errorText } from '../../lib/errors';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useTextosEditaveis } from '../../hooks/useTextosEditaveis';
import { BOM_DIA_PADRAO, type BomDiaTextos } from '../../lib/textosEditaveis';
import { TextosEditor } from '../common/TextosEditor';

const BU_TITLE: Record<BusinessUnit, string> = {
  presencial: 'BU Presencial',
  digital: 'BU Digital',
};

/** Quantos dias antes da data a tela procura a última importação. */
const DIAS_DE_BUSCA = 30;

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Linhas M.FIN que a importação diária gravou nos últimos dias até `dataIso`. */
function useMfinDoSistema(dataIso: string) {
  const [snaps, setSnaps] = useState<Snapshot[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelado = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const { data, error: e } = await supabase
          .from('official_funnel_snapshots')
          .select('academic_period, goal_group, stage, reference_date, aa, meta, atual, aa_final, meta_final')
          .eq('stage', 'mfin')
          .gte('reference_date', addDaysIso(dataIso, -DIAS_DE_BUSCA))
          .lte('reference_date', dataIso)
          .limit(1000);
        if (e) throw e;
        if (!cancelado) setSnaps((data ?? []) as Snapshot[]);
      } catch (err) {
        if (!cancelado) {
          setSnaps(null);
          setError(errorText(err, 'Não consegui ler a importação do Power BI.'));
        }
      } finally {
        if (!cancelado) setLoading(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [dataIso]);
  return { snaps, loading, error };
}

export const BomDiaGeneratorPage: React.FC = () => {
  const hoje = todayLocalIso();
  const [dataIso, setDataIso] = useState(hoje);
  const [errors, setErrors] = useState<string[]>([]);
  const fullCardRef = useRef<HTMLDivElement | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const sistema = useMfinDoSistema(dataIso);
  const { currentUser } = useAuth();
  const isAdmin = currentUser?.role === 'admin';
  const textos = useTextosEditaveis();
  const [editingTexts, setEditingTexts] = useState(false);

  const cards = useMemo(
    () => ({
      presencial: sistema.snaps ? bomDiaDoSistema(sistema.snaps, 'presencial', dataIso) : null,
      digital: sistema.snaps ? bomDiaDoSistema(sistema.snaps, 'digital', dataIso) : null,
    }),
    [sistema.snaps, dataIso]
  );
  const atrasadas = (['presencial', 'digital'] as BusinessUnit[]).filter((bu) => cards[bu] && cards[bu]!.importacao < dataIso);

  const temAsDuas = Boolean(cards.presencial && cards.digital);

  const handleDownload = useCallback(async () => {
    const node = fullCardRef.current;
    if (!node || !temAsDuas) return;
    setIsDownloading(true);
    try {
      const { toPng } = await import('html-to-image');
      const dataUrl = await toPng(node, { pixelRatio: 2.5, cacheBust: true });
      downloadUrl(dataUrl, `bom-dia-captacao-${dataIso}.png`);
    } catch {
      setErrors((prev) => [...prev, 'Não consegui gerar a imagem. Tente novamente.']);
    } finally {
      setIsDownloading(false);
    }
  }, [temAsDuas, dataIso]);

  const temAlgumCard = Boolean(cards.presencial || cards.digital);

  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const [preview, setPreview] = useState({ scale: 1, cardH: 0, wrapW: 0 });

  useLayoutEffect(() => {
    const wrap = previewWrapRef.current;
    const card = fullCardRef.current;
    if (!wrap || !card) return;
    const update = () =>
      setPreview({
        scale: Math.min(1, wrap.clientWidth / BOM_DIA_CARD_WIDTH),
        cardH: card.offsetHeight,
        wrapW: wrap.clientWidth,
      });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrap);
    ro.observe(card);
    return () => ro.disconnect();
  }, [temAlgumCard]);

  return (
    <div className="max-w-5xl mx-auto animate-in fade-in duration-200 space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-[#0052cc] text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-4.5 h-4.5" />
          </div>
          <h2 className="text-lg font-black text-slate-900">Gerador - Bom Dia Captação</h2>
        </div>
        <p className="text-xs text-slate-500 mt-1.5 max-w-2xl">
          Gera a arte de acompanhamento do dia com o M.FIN da BU Presencial e da BU Digital que a importação diária do
          Power BI já gravou no sistema. Não precisa subir PDF: escolha o dia e baixe a imagem.
        </p>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-4 flex flex-wrap items-end gap-4">
        <label className="block space-y-1">
          <span className="text-[11px] font-black uppercase tracking-wide text-slate-700">Dia do Bom Dia</span>
          <input
            type="date"
            value={dataIso}
            max={hoje}
            onChange={(e) => e.target.value && setDataIso(e.target.value)}
            className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-slate-800"
          />
        </label>
        <div className="flex flex-wrap gap-2 pb-1">
          {sistema.loading && (
            <span className="flex items-center gap-1.5 text-xs text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> carregando a importação...
            </span>
          )}
          {!sistema.loading &&
            sistema.snaps &&
            (['presencial', 'digital'] as BusinessUnit[]).map((bu) => {
              const r = cards[bu];
              return (
                <span
                  key={bu}
                  className={`flex items-center gap-1.5 text-xs font-bold rounded-lg px-3 py-1.5 border ${
                    r ? 'bg-white border-gray-200 text-slate-700' : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}
                >
                  <Database className="w-3.5 h-3.5" />
                  {r
                    ? `${BU_TITLE[bu]} · ${r.academicPeriod} · importação de ${ddmm(r.importacao)} (dados até ${ddmm(numbersDate(r.importacao))})`
                    : `${BU_TITLE[bu]} · sem importação nos ${DIAS_DE_BUSCA} dias antes`}
                </span>
              );
            })}
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setEditingTexts(v => !v)}
            className="ml-auto mb-1 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 bg-white hover:bg-gray-50 border border-gray-200 rounded-xl cursor-pointer"
            title="Trocar as descrições das BUs e a frase do rodapé da imagem (só admin)"
          >
            <Pencil className="w-3.5 h-3.5" /> Editar textos
          </button>
        )}
      </div>

      {isAdmin && editingTexts && (
        <TextosEditor<BomDiaTextos>
          titulo="Textos do Bom Dia"
          descricao="Aparecem na imagem gerada. A prévia abaixo muda depois de salvar."
          campos={[
            { key: 'presencial', label: 'Descrição da BU Presencial', longo: true },
            { key: 'digital', label: 'Descrição da BU Digital', longo: true },
            { key: 'rodape', label: 'Frase do rodapé', ajuda: 'Frase curta: o banner tem uma largura fixa.' },
          ]}
          valores={textos.bomDia}
          padrao={BOM_DIA_PADRAO}
          onSalvar={textos.salvarBomDia}
          onFechar={() => setEditingTexts(false)}
        />
      )}

      {(sistema.error || atrasadas.length > 0) && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1">
          {sistema.error && (
            <div className="flex items-start gap-2 text-xs text-amber-800">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{sistema.error}</span>
            </div>
          )}
          {atrasadas.length > 0 && (
            <div className="flex items-start gap-2 text-xs text-amber-800">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                Ainda não tem a importação de {ddmm(dataIso)} ({atrasadas.map((bu) => BU_TITLE[bu]).join(' e ')}): a arte
                sai com os números da última importação. Se o e-mail do Power BI já chegou, rode{' '}
                <code className="bg-white/70 px-1 rounded">python scripts\run_daily_import.py</code> e recarregue a página.
              </span>
            </div>
          )}
        </div>
      )}

      {errors.length > 0 && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 space-y-1">
          {errors.map((erro, i) => (
            <div key={i} className="flex items-start gap-2 text-xs text-red-700">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{erro}</span>
            </div>
          ))}
        </div>
      )}

      {!temAlgumCard && !sistema.loading && (
        <div className="flex items-center gap-2 text-xs text-slate-400 py-6 justify-center">
          <FileText className="w-4 h-4" />
          Nenhuma importação do Power BI até {ddmm(dataIso)}.
        </div>
      )}

      {temAlgumCard && (
        <div className="space-y-4 flex flex-col items-center">
          {!temAsDuas && (
            <p className="text-xs text-slate-400">
              Falta a importação de uma das BUs: o download sai quando as duas tiverem dado.
            </p>
          )}

          <div ref={previewWrapRef} className="w-full" style={{ height: preview.cardH * preview.scale }}>
            <div
              style={{
                width: BOM_DIA_CARD_WIDTH,
                transform: `scale(${preview.scale})`,
                transformOrigin: 'top left',
                marginLeft: Math.max(0, (preview.wrapW - BOM_DIA_CARD_WIDTH * preview.scale) / 2),
              }}
              className="rounded-2xl overflow-hidden shadow-md"
            >
              <BomDiaFullCard ref={fullCardRef} presencial={cards.presencial} digital={cards.digital} textos={textos.bomDia} />
            </div>
          </div>

          <button
            onClick={handleDownload}
            disabled={!temAsDuas || isDownloading}
            className="px-5 py-2.5 bg-[#0052cc] hover:bg-[#00478f] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
          >
            {isDownloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Baixar imagem
          </button>
        </div>
      )}
    </div>
  );
};
