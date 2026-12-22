import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Download, Loader2, RefreshCw } from 'lucide-react';
import { downloadBlob } from '../../lib/download';
import { errorText } from '../../lib/errors';
import { isoToBr } from '../../lib/dates';
import type { ConfigBases } from '../../lib/baseDefinicoes';
import { tamanhoLegivel } from '../../lib/baseBackup';
import { BACKUP_SQL_FALTANDO, gerarBackup, guardarBackup, lerBackup, listarBackups, type BackupRow } from '../../lib/baseBackupService';
import { linhasEsperadas, ultimasImportacoes, type ImportacaoRow } from '../../lib/baseContatosService';
import { Banner } from './ui';

export const baixarZip = (b: { arquivo: string; bytes: Uint8Array }) =>
  downloadBlob(new Blob([b.bytes as BlobPart], { type: 'application/zip' }), b.arquivo);

const VISIVEIS = 10;
/** Dias de base buscados (cerca de um semestre). */
const DIAS = 120;

/** Backups dos dias de base: baixar o .zip guardado ou guardar o de um dia que ainda não tem. */
export const BackupsBase: React.FC<{ config: ConfigBases; versao: number }> = ({ config, versao }) => {
  const [dias, setDias] = useState<{ data: string; imp: ImportacaoRow | null; backup: BackupRow | null }[] | null>(null);
  const [todos, setTodos] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [faltaSql, setFaltaSql] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const [imps, backups] = await Promise.all([
        ultimasImportacoes(DIAS),
        listarBackups().catch((err: Error) => {
          // Sem a tabela dá para baixar do mesmo jeito: o .zip é montado na hora.
          if (err.message !== BACKUP_SQL_FALTANDO) throw err;
          setFaltaSql(true);
          return [];
        }),
      ]);
      const porDia = new Map<string, { data: string; imp: ImportacaoRow | null; backup: BackupRow | null }>();
      for (const imp of imps) if (!porDia.has(imp.data_base)) porDia.set(imp.data_base, { data: imp.data_base, imp, backup: null });
      for (const b of backups) porDia.set(b.data_base, { data: b.data_base, imp: porDia.get(b.data_base)?.imp ?? null, backup: b });
      setDias([...porDia.values()].sort((a, b) => b.data.localeCompare(a.data)));
    } catch (err) {
      setErro(errorText(err, 'Erro ao carregar os backups.'));
      setDias([]);
    }
  }, []);
  useEffect(() => { void carregar(); }, [carregar, versao]);

  const rodar = async (chave: string, acao: () => Promise<unknown>) => {
    setOcupado(chave);
    setErro(null);
    try {
      await acao();
    } catch (err) {
      setErro(errorText(err, 'Não foi possível concluir.'));
    } finally {
      setOcupado(null);
    }
  };

  if (!dias || (!dias.length && !erro)) return null;
  const botao = 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer whitespace-nowrap';

  return (
    <section className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
      <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2"><Archive className="w-4 h-4 text-[#0052cc]" /> Backups</h3>
      <p className="text-[11px] text-gray-500 mt-0.5">
        Um .zip por dia, com uma planilha de cada base e outra com todos os contatos. O do dia anterior é guardado quando a base nova é publicada.
      </p>
      {erro && <div className="mt-3"><Banner tone="red" onClose={() => setErro(null)}>{erro}</Banner></div>}
      {faltaSql && <div className="mt-3"><Banner tone="amber">{BACKUP_SQL_FALTANDO} Até lá dá para baixar o .zip de cada dia, mas ele não fica guardado.</Banner></div>}
      <ul className="mt-3 divide-y divide-gray-100">
        {(todos ? dias : dias.slice(0, VISIVEIS)).map(({ data, imp, backup }) => (
          <li key={data} className="py-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            <span className="font-bold text-gray-900 w-20 tabular-nums">{isoToBr(data)}</span>
            <span className="flex-1 min-w-[180px] text-gray-500">
              {backup
                ? <>Guardado em {new Date(backup.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · {backup.candidatos} candidatos, {backup.contatos} contatos · {tamanhoLegivel(backup.tamanho)}</>
                : <>{linhasEsperadas(imp)} linhas · <span className="text-amber-700 font-semibold">ainda não guardado</span></>}
            </span>
            {imp && !faltaSql && (
              <button disabled={!!ocupado} className={botao} title="Monta o .zip com o que está no hub agora e guarda"
                onClick={() => void rodar(`g${data}`, async () => { await guardarBackup(await gerarBackup(data, config)); await carregar(); })}>
                {ocupado === `g${data}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} {backup ? 'Refazer' : 'Guardar agora'}
              </button>
            )}
            <button disabled={!!ocupado} className={botao}
              onClick={() => void rodar(`b${data}`, async () => baixarZip(backup ? await lerBackup(data) : await gerarBackup(data, config)))}>
              {ocupado === `b${data}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Baixar .zip
            </button>
          </li>
        ))}
      </ul>
      {!todos && dias.length > VISIVEIS && (
        <button onClick={() => setTodos(true)} className="mt-2 text-[11px] font-semibold text-[#0052cc] hover:underline cursor-pointer">Ver os {dias.length} dias</button>
      )}
    </section>
  );
};
