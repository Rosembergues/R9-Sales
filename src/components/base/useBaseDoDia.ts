import { useCallback, useEffect, useMemo, useState } from 'react';
import { errorText } from '../../lib/errors';
import { todayLocalIso } from '../../lib/dates';
import {
  apagarContato, carregarDia, contatosAnteriores, linhasEsperadas, salvarContato, salvarDocumentos, ultimaImportacao,
  type BaseDiaRow, type ContatoInput, type ContatoRow, type DesistenciaRow, type DocumentosRow, type ImportacaoRow,
} from '../../lib/baseContatosService';

/** Um candidato na base do dia, com tudo o que a tela mostra. */
export interface CandidatoDoDia {
  oportunidade: string;
  /** Linhas de base_dia do candidato (uma por base). */
  linhas: BaseDiaRow[];
  bases: string[];
  /** Contatos de hoje (de todos os consultores). */
  contatosHoje: ContatoRow[];
  documentos: DocumentosRow | null;
  desistencia: DesistenciaRow | null;
  /** Contatos em dias anteriores. */
  historico: number;
}

/** Estado e ações da tela Base do dia. */
export function useBaseDoDia(userId: string) {
  const [importacao, setImportacao] = useState<ImportacaoRow | null>(null);
  const [linhas, setLinhas] = useState<BaseDiaRow[]>([]);
  const [contatos, setContatos] = useState<ContatoRow[]>([]);
  const [documentos, setDocumentos] = useState<DocumentosRow[]>([]);
  const [desistencias, setDesistencias] = useState<DesistenciaRow[]>([]);
  const [historico, setHistorico] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const imp = await ultimaImportacao(todayLocalIso());
      setImportacao(imp);
      if (!imp) {
        setLinhas([]); setContatos([]); setDocumentos([]); setDesistencias([]); setHistorico(new Map());
      } else {
        const dia = await carregarDia(imp.data_base, linhasEsperadas(imp));
        setLinhas(dia.linhas);
        setContatos(dia.contatos);
        setDocumentos(dia.documentos);
        setDesistencias(dia.desistencias);
        // O selo do histórico chega depois: a lista não espera por ele.
        const ops = [...new Set(dia.linhas.map(l => l.oportunidade))];
        contatosAnteriores(imp.data_base, ops)
          .then(setHistorico)
          .catch(err => console.warn('Erro ao contar o histórico.', err));
      }
      setError(null);
    } catch (err) {
      setError(errorText(err, 'Erro ao carregar a base do dia.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const candidatos = useMemo(() => {
    const contatosPorOp = new Map<string, ContatoRow[]>();
    for (const c of contatos) contatosPorOp.set(c.oportunidade, [...(contatosPorOp.get(c.oportunidade) ?? []), c]);
    const docs = new Map(documentos.map(d => [d.oportunidade, d]));
    const des = new Map(desistencias.map(d => [d.oportunidade, d]));
    const porOp = new Map<string, CandidatoDoDia>();
    for (const l of linhas) {
      let c = porOp.get(l.oportunidade);
      if (!c) {
        c = {
          oportunidade: l.oportunidade,
          linhas: [],
          bases: [],
          contatosHoje: contatosPorOp.get(l.oportunidade) ?? [],
          documentos: docs.get(l.oportunidade) ?? null,
          desistencia: des.get(l.oportunidade) ?? null,
          historico: historico.get(l.oportunidade) ?? 0,
        };
        porOp.set(l.oportunidade, c);
      }
      c.linhas.push(l);
      c.bases.push(l.base);
    }
    return [...porOp.values()];
  }, [linhas, contatos, documentos, desistencias, historico]);

  const meuContato = useCallback(
    (c: CandidatoDoDia) => c.contatosHoje.find(x => x.consultor_id === userId) ?? null,
    [userId],
  );

  /** Grava o meu contato de hoje com este candidato (cria ou atualiza). */
  const gravarContato = async (c: CandidatoDoDia, base: string, mudancas: Partial<ContatoInput>) => {
    if (!importacao) throw new Error('Não há base publicada.');
    const atual = meuContato(c);
    const input: ContatoInput = {
      data_base: importacao.data_base,
      oportunidade: c.oportunidade,
      base: atual?.base || base,
      consultor_id: userId,
      mensagem: atual?.mensagem ?? false,
      ligacao: atual?.ligacao ?? '',
      parecer: atual?.parecer ?? '',
      observacao: atual?.observacao ?? '',
      acao: atual?.acao ?? '',
      acao_ref: atual?.acao_ref ?? '',
      ...mudancas,
    };
    // Desmarcou tudo: apaga, para não sobrar um contato vazio no histórico.
    const vazio = !input.mensagem && !input.ligacao && !input.parecer && !input.observacao.trim() && !input.acao;
    if (vazio) {
      if (atual) {
        await apagarContato(atual.id);
        setContatos(prev => prev.filter(x => x.id !== atual.id));
      }
      return null;
    }
    const row = await salvarContato(input);
    setContatos(prev => [...prev.filter(x => x.id !== row.id), row]);
    return row;
  };

  const gravarDocumentos = async (oportunidade: string, pendentes: string[], emAnalise: boolean, observacao: string) => {
    const row = await salvarDocumentos(oportunidade, pendentes, emAnalise, observacao);
    setDocumentos(prev => [...prev.filter(d => d.oportunidade !== row.oportunidade), row]);
  };

  const registrarDesistencia = (row: DesistenciaRow) =>
    setDesistencias(prev => [...prev.filter(d => d.oportunidade !== row.oportunidade), row]);

  return {
    importacao, candidatos, loading, error, reload,
    meuContato, gravarContato, gravarDocumentos, registrarDesistencia,
  };
}

export type BaseDoDiaState = ReturnType<typeof useBaseDoDia>;
