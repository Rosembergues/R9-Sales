import React, { useCallback, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, CircleDashed, Download, FileText, Loader2, Presentation, Upload, X } from 'lucide-react';
import modeloUrl from '../../../assets/relatorio-semanal-modelo.pptx?url';
import { useDropZone } from '../../common/useDropZone';
import { downloadBlob } from '../../../lib/download';
import { addDaysIso, todayLocalIso } from '../../../lib/dates';
import { errorText } from '../../../lib/errors';
import { readPdfPage } from '../../../lib/relatorioSemanal/pdfPage';
import { parseReport, shortPeriod } from '../../../lib/relatorioSemanal/parsers';
import { buildPptx, semanaDe } from '../../../lib/relatorioSemanal/pptxFill';
import { renderCurvePng } from '../../../lib/relatorioSemanal/curveChart';
import { buildRelatorio, duplicateWarnings, groupLabel, KIND_LABEL, type LoadedReport } from '../../../lib/relatorioSemanal/relatorio';
import type { ParsedReport, PdfPage } from '../../../lib/relatorioSemanal/types';
import { useBoletosDoMes } from './useBoletosDoMes';

interface Arquivo {
  id: string;
  file: File;
  page?: PdfPage;
  erro?: string;
}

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

/** Ferramenta "Relatório Semanal": PDFs do Power BI → PowerPoint "Resultados de Captação" preenchido. */
export const RelatorioSemanalPage: React.FC = () => {
  const [dataIso, setDataIso] = useState(todayLocalIso());
  const [semanaAnterior, setSemanaAnterior] = useState(false);
  const [arquivos, setArquivos] = useState<Arquivo[]>([]);
  const [lendo, setLendo] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const boletos = useBoletosDoMes(dataIso);

  const handleFiles = useCallback(async (files: File[]) => {
    const pdfs = files.filter((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (!pdfs.length) return;
    setLendo(true);
    setErroGeral(null);
    const novos: Arquivo[] = [];
    for (const file of pdfs) {
      const id = `${file.name}-${file.size}-${file.lastModified}`;
      try {
        novos.push({ id, file, page: await readPdfPage(await file.arrayBuffer(), true) });
      } catch (err) {
        novos.push({ id, file, erro: errorText(err, `Não consegui abrir "${file.name}".`) });
      }
    }
    // Reenviar o mesmo arquivo substitui o anterior.
    setArquivos((prev) => [...prev.filter((a) => !novos.some((n) => n.id === a.id)), ...novos]);
    setLendo(false);
  }, []);

  const { dragging, zoneProps, inputProps } = useDropZone({ accept: '.pdf', multiple: true, disabled: lendo, onFiles: handleFiles });

  // A leitura depende da data (o ano das datas dos gráficos vem dela), então é refeita quando ela muda.
  const lidos = useMemo(
    () =>
      arquivos.map((a): Arquivo & { report?: ParsedReport } => {
        if (!a.page) return a;
        try {
          return { ...a, report: parseReport(a.page, a.file.name, dataIso) };
        } catch (err) {
          return { ...a, erro: errorText(err, `Não consegui ler "${a.file.name}".`) };
        }
      }),
    [arquivos, dataIso]
  );

  const validos: LoadedReport[] = lidos.flatMap((a) => (a.report ? [{ fileName: a.file.name, report: a.report }] : []));
  const avisos = duplicateWarnings(validos);
  const relatorio = buildRelatorio(validos, dataIso, boletos.ranking ?? undefined);
  const excesso = relatorio.grupos.length > 3;

  const semanaIso = semanaAnterior ? addDaysIso(dataIso, -7) : dataIso;
  const semana = semanaDe(semanaIso);
  const mes = MESES[Number(dataIso.slice(5, 7)) - 1];
  const temAlgo = relatorio.grupos.length > 0 || Boolean(relatorio.tecnico);

  const gerar = async () => {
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
          Solte os PDFs do Power BI (Funil de Captação - Sava, Ranking Unidades e Curva Funil de cada BU, e Cursos
          Técnicos). A BU e o período saem do próprio PDF. O ranking de boletos vem das vendas lançadas aqui no site.
          O resultado é o PowerPoint "Resultados de Captação" preenchido, pronto para baixar.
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

      <div
        {...zoneProps}
        aria-label="PDFs do Power BI: arraste aqui ou clique para selecionar"
        className={`rounded-2xl border-2 border-dashed p-8 flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[#0052cc] ${
          dragging ? 'border-[#0052cc] bg-blue-50' : 'border-gray-300 bg-white hover:bg-gray-50'
        }`}
      >
        <input {...inputProps} />
        {lendo ? <Loader2 className="w-6 h-6 text-[#0052cc] animate-spin" /> : <Upload className="w-6 h-6 text-slate-400" />}
        <p className="text-xs font-semibold text-slate-600">{lendo ? 'Lendo os PDFs...' : 'Arraste os PDFs aqui ou clique para selecionar'}</p>
        <p className="text-[10px] text-slate-400">Pode soltar todos de uma vez (.pdf)</p>
      </div>

      {lidos.length > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white divide-y divide-gray-100">
          {lidos.map((a) => (
            <div key={a.id} className="flex items-start gap-3 px-4 py-2.5">
              {a.report ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-800 truncate">{a.file.name}</p>
                <p className={`text-[11px] ${a.report ? 'text-slate-500' : 'text-red-600'}`}>
                  {a.report
                    ? `${KIND_LABEL[a.report.kind]} · ${
                        a.report.kind === 'tecnico' ? `Técnico ${shortPeriod(a.report.period)}` : groupLabel(a.report.bu, a.report.period)
                      }`
                    : a.erro}
                </p>
              </div>
              <button
                onClick={() => setArquivos((prev) => prev.filter((x) => x.id !== a.id))}
                className="text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
                title="Remover"
                aria-label={`Remover ${a.file.name}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {(avisos.length > 0 || excesso || erroGeral) && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1">
          {[...avisos, ...(excesso ? ['O modelo comporta até 3 BUs/períodos. Remova os PDFs que sobram.'] : []), ...(erroGeral ? [erroGeral] : [])].map((m, i) => (
            <div key={i} className="flex items-start gap-2 text-xs text-amber-800">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{m}</span>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
        <p className="text-[11px] font-black uppercase tracking-wide text-slate-700">O que vai no PowerPoint</p>
        {relatorio.grupos.length === 0 && !relatorio.tecnico && (
          <p className="flex items-center gap-2 text-xs text-slate-400">
            <FileText className="w-4 h-4" /> Nenhum relatório carregado ainda.
          </p>
        )}
        {relatorio.grupos.map((g) => (
          <div key={`${g.bu}${g.period}`} className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-800 w-44">{groupLabel(g.bu, g.period)}</span>
            <Etapa ok={Boolean(g.funil)} label="Funil" />
            <Etapa ok={Boolean(g.ranking)} label="Rank de unidades" />
            <Etapa ok={Boolean(g.curva)} label="Curva" />
          </div>
        ))}
        {relatorio.tecnico && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-800 w-44">Curso Técnico {shortPeriod(relatorio.tecnico.period)}</span>
            <Etapa ok label="Funil" />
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
          Slide sem PDF sai do arquivo (não fica com número antigo). A tabela "Curva da semana" mostra {ddmm(semana[0])} a{' '}
          {ddmm(semana[6])}.
        </p>
      </div>

      <div className="flex justify-center">
        <button
          onClick={gerar}
          disabled={!temAlgo || excesso || gerando || lendo}
          className="px-5 py-2.5 bg-[#0052cc] hover:bg-[#00478f] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
        >
          {gerando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          Gerar PowerPoint
        </button>
      </div>
    </div>
  );
};
