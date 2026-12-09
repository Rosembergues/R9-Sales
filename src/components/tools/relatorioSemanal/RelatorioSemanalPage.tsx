import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, CircleDashed, Database, Download, FileSpreadsheet, Loader2, Presentation, X } from 'lucide-react';
import { useDropZone } from '../../common/useDropZone';
import { readSheetRows } from '../../../lib/readSheetRows';
import { lerCurvaExcel, type CurvaExcel } from '../../../lib/relatorioSemanal/curvaExcel';
import modeloUrl from '../../../assets/relatorio-semanal-modelo.pptx?url';
import { downloadBlob } from '../../../lib/download';
import { addDaysIso, todayLocalIso } from '../../../lib/dates';
import { errorText } from '../../../lib/errors';
import { BU_LABEL, groupLabel, shortPeriod } from '../../../lib/relatorioSemanal/labels';
import { buildPptx, semanaDe } from '../../../lib/relatorioSemanal/pptxFill';
import { renderCurvePng } from '../../../lib/relatorioSemanal/curveChart';
import { MAX_ATRASO_DIAS, relatorioDoSistema } from '../../../lib/relatorioSemanal/fromSystem';
import { useBoletosDoMes } from './useBoletosDoMes';
import { useDadosDoSistema } from './useDadosDoSistema';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const Etapa: React.FC<{ ok: boolean; label: string }> = ({ ok, label }) => (
  <span
    className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
      ok ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-400'
    }`}
  >
    {ok ? <CheckCircle2 className="w-3 h-3" /> : <CircleDashed className="w-3 h-3" />}
    {label}
  </span>
);

/**
 * Ferramenta "Relatório Semanal": monta o PowerPoint "Resultados de Captação" com o que a
 * importação diária do Power BI já gravou no sistema (funil, ranking de unidades, curva,
 * técnico) e o ranking de boletos das vendas do site. Não precisa subir PDF.
 */
export const RelatorioSemanalPage: React.FC = () => {
  const [dataIso, setDataIso] = useState(todayLocalIso());
  const [semanaAnterior, setSemanaAnterior] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [curvasExcel, setCurvasExcel] = useState<CurvaExcel[]>([]);
  const [errosExcel, setErrosExcel] = useState<string[]>([]);
  const boletos = useBoletosDoMes(dataIso);

  const lerExcels = async (files: File[]) => {
    const lidos: CurvaExcel[] = [];
    const erros: string[] = [];
    for (const f of files) {
      try {
        lidos.push(lerCurvaExcel(f.name, await readSheetRows(f)));
      } catch (err) {
        erros.push(errorText(err, `Não consegui ler "${f.name}".`));
      }
    }
    setErrosExcel(erros);
    // Mesmo filtro de novo substitui o anterior (Excel exportado de novo).
    setCurvasExcel((atual) => [...atual.filter((a) => !lidos.some((l) => l.chave === a.chave)), ...lidos]);
  };
  const drop = useDropZone({ accept: '.xlsx,.xls', multiple: true, onFiles: (f) => void lerExcels(f) });
  const sistema = useDadosDoSistema(dataIso);

  const semanaIso = semanaAnterior ? addDaysIso(dataIso, -7) : dataIso;
  const semana = useMemo(() => semanaDe(semanaIso), [semanaIso]);
  const mes = MESES[Number(dataIso.slice(5, 7)) - 1];

  const resultado = useMemo(
    () =>
      sistema.dados
        ? relatorioDoSistema({ ...sistema.dados, dataIso, semana, boletos: boletos.ranking ?? undefined, curvasExcel })
        : null,
    [sistema.dados, dataIso, semana, boletos.ranking, curvasExcel]
  );
  const relatorio = resultado?.relatorio;
  const temAlgo = Boolean(relatorio && (relatorio.grupos.length > 0 || relatorio.tecnico));
  const faltando = [...new Set(resultado?.grupos.flatMap((g) => g.importacoesFaltando) ?? [])].sort();

  const gerar = async () => {
    if (!relatorio) return;
    setGerando(true);
    setErroGeral(null);
    try {
      const resp = await fetch(modeloUrl);
      if (!resp.ok) throw new Error('Não consegui carregar o modelo do PowerPoint.');
      const modelo = new Uint8Array(await resp.arrayBuffer());
      const bytes = await buildPptx(modelo, relatorio, { semanaIso, renderCurve: renderCurvePng });
      const nome = `RESULTADOS_DIARIOS_R9_${dataIso.slice(8, 10)}.${dataIso.slice(5, 7)}.pptx`;
      downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), nome);
    } catch (err) {
      setErroGeral(errorText(err, 'Não consegui gerar o PowerPoint.'));
    } finally {
      setGerando(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto animate-in fade-in duration-200 space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-[#0052cc] text-white flex items-center justify-center shrink-0">
            <Presentation className="w-4.5 h-4.5" />
          </div>
          <h2 className="text-lg font-black text-slate-900">Relatório Semanal</h2>
        </div>
        <p className="text-xs text-slate-500 mt-1.5 max-w-2xl">
          Monta o PowerPoint "Resultados de Captação" com os dados que a importação diária do Power BI já gravou no
          sistema (funil, ranking de unidades, curva e técnico) e o ranking de boletos das vendas lançadas aqui. Não
          precisa subir PDF: escolha a data da reunião e gere.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block space-y-1">
          <span className="text-[11px] font-black uppercase tracking-wide text-slate-700">Data da reunião</span>
          <input
            type="date"
            value={dataIso}
            onChange={(e) => e.target.value && setDataIso(e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-slate-800"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-black uppercase tracking-wide text-slate-700">Tabela "Curva da semana"</span>
          <select
            value={semanaAnterior ? 'anterior' : 'atual'}
            onChange={(e) => setSemanaAnterior(e.target.value === 'anterior')}
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-slate-800"
          >
            <option value="atual">Semana da reunião ({ddmm(semanaDe(dataIso)[0])} a {ddmm(semanaDe(dataIso)[6])})</option>
            <option value="anterior">
              Semana anterior ({ddmm(semanaDe(addDaysIso(dataIso, -7))[0])} a {ddmm(semanaDe(addDaysIso(dataIso, -7))[6])})
            </option>
          </select>
        </label>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
        <p className="text-[11px] font-black uppercase tracking-wide text-slate-700 flex items-center gap-1.5">
          <FileSpreadsheet className="w-3.5 h-3.5" /> Curva (opcional): Excel da Curva Funil
        </p>
        <div
          {...drop.zoneProps}
          className={`rounded-xl border-2 border-dashed px-4 py-5 text-center text-xs cursor-pointer transition-colors ${
            drop.dragging ? 'border-[#0052cc] bg-blue-50 text-[#0052cc]' : 'border-gray-200 text-slate-500 hover:border-slate-300'
          }`}
        >
          <input {...drop.inputProps} />
          Arraste aqui os Excel exportados da Curva Funil (Mat. Fin.), um por modalidade, ou clique para escolher.
          <span className="block text-[10px] text-slate-400 mt-1">
            Com eles a "Curva da semana" sai com todos os dias e a curva acumulada vai até o fim do ciclo. Sem eles, a
            curva sai da importação diária.
          </span>
        </div>
        {errosExcel.map((m, i) => (
          <p key={i} className="flex items-start gap-2 text-xs text-red-600">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {m}
          </p>
        ))}
        {curvasExcel.length > 0 && (
          <ul className="space-y-1">
            {curvasExcel.map((a) => (
              <li key={a.chave} className="flex items-center gap-2 text-xs text-slate-700">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="font-semibold">{groupLabel(a.bu, a.period)}</span>
                <span className="text-slate-500">· {a.modalidade} · {a.nome}</span>
                <button
                  type="button"
                  onClick={() => setCurvasExcel((l) => l.filter((x) => x.chave !== a.chave))}
                  className="ml-auto text-slate-400 hover:text-red-600 cursor-pointer"
                  aria-label={`Tirar ${a.nome}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(sistema.error || erroGeral || faltando.length > 0) && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2">
          {[sistema.error, erroGeral].filter(Boolean).map((m, i) => (
            <div key={i} className="flex items-start gap-2 text-xs text-amber-800">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{m}</span>
            </div>
          ))}
          {faltando.length > 0 && (
            <div className="flex items-start gap-2 text-xs text-amber-800">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p>
                  Sem importação do Power BI em {faltando.map(ddmm).join(', ')}: na "Curva da semana" os dias que dependem
                  delas ficam em branco. Para recuperar, no computador da importação rode (um por dia):
                </p>
                <pre className="text-[11px] bg-white/70 border border-amber-200 rounded-lg px-2 py-1 overflow-x-auto">
                  {faltando.map((d) => `python scripts\\run_daily_import.py --data ${d}`).join('\n')}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
        <p className="text-[11px] font-black uppercase tracking-wide text-slate-700 flex items-center gap-1.5">
          <Database className="w-3.5 h-3.5" /> O que vai no PowerPoint
        </p>
        {sistema.loading && (
          <p className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> carregando a importação do Power BI...
          </p>
        )}
        {resultado?.grupos.map((g) => (
          <div key={`${g.bu}${g.period}`} className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-800 w-44">{groupLabel(g.bu, g.period)}</span>
            <Etapa ok={Boolean(g.funil)} label={g.funil ? `Funil · ${ddmm(g.funil)}` : 'Funil · sem dado'} />
            <Etapa ok={Boolean(g.ranking)} label={g.ranking ? `Rank de unidades · ${ddmm(g.ranking)}` : 'Rank de unidades · sem dado'} />
            <Etapa
              ok={g.diasCurva > 0}
              label={g.curvaExcel ? `Curva · Excel (${g.curvaExcel.join(', ')})` : `Curva · ${g.diasCurva} dia(s) com dado`}
            />
          </div>
        ))}
        {resultado?.semDadoRecente.map((bu) => (
          <div key={bu} className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-400 w-44">{BU_LABEL[bu]}</span>
            <Etapa ok={false} label={`sem importação nos ${MAX_ATRASO_DIAS} dias antes da data (slides saem)`} />
          </div>
        ))}
        {resultado && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-800 w-44">
              Curso Técnico{resultado.tecnico ? ` ${shortPeriod(resultado.tecnico.period)}` : ''}
            </span>
            {resultado.tecnico ? (
              <>
                <Etapa ok label={`Funil · ${ddmm(resultado.tecnico.funil)}`} />
                <Etapa
                  ok={Boolean(resultado.tecnico.cursos)}
                  label={resultado.tecnico.cursos ? `Por curso · ${ddmm(resultado.tecnico.cursos)}` : 'Por curso · sem dado'}
                />
              </>
            ) : (
              <Etapa ok={false} label="sem importação recente (slide sai)" />
            )}
          </div>
        )}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-800 w-44">Rank de boletos · {mes}</span>
          {boletos.loading ? (
            <span className="text-[11px] text-slate-400 flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" /> carregando vendas...
            </span>
          ) : boletos.error ? (
            <span className="text-[11px] text-red-600">{boletos.error}</span>
          ) : (
            <Etapa
              ok={Boolean(boletos.ranking?.consultores.length)}
              label={boletos.ranking ? `${boletos.ranking.total} boletos · ${boletos.ranking.consultores.length} consultores` : 'sem dados'}
            />
          )}
        </div>
        <p className="text-[10px] text-slate-400">
          A data ao lado de cada item é a da importação usada (ela traz os números até o dia anterior). Slide sem dado sai
          do arquivo. A tabela "Curva da semana" mostra {ddmm(semana[0])} a {ddmm(semana[6])}. Do modelo saíram as
          linhas CLAS e SAVA do funil e a curva AA-1.
        </p>
      </div>

      <div className="flex justify-center">
        <button
          onClick={gerar}
          disabled={!temAlgo || gerando || sistema.loading}
          className="px-5 py-2.5 bg-[#0052cc] hover:bg-[#00478f] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
        >
          {gerando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          Gerar PowerPoint
        </button>
      </div>
    </div>
  );
};
