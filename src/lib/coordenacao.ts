// Regras dos relatórios da Coordenação (portadas do app desktop "R9 Central de Relatórios").
// Tudo aqui trabalha sobre linhas já lidas da planilha (matriz de células), sem depender do navegador.

import { excelSerialToDate } from './dates';
import { stripAccents } from './text';
import { faixaDoPercentual, limitesAtuais, type FaixaCor } from './limites';

export type Row = unknown[];

/**
 * Um curso acompanhado pela Coordenação (tabela coordenacao_cursos, editada em
 * Configurações → Cursos da Coordenação). A ordem da lista é a ordem das linhas na arte.
 */
export interface CursoCoordenacao {
  /** Nome como vem nas planilhas (comparado sem acento e sem caixa). Também é o nome da pasta no .zip. */
  curso: string;
  coordenador: string;
  /** Meta de fechamento do ciclo; null = usa a META FECH da planilha de indicadores. */
  metaFechamento: number | null;
}

export interface ConfigCoordenacao {
  cursos: CursoCoordenacao[];
  /** Crescimento sobre o ano anterior aplicado ao AA para a Meta Dia (1,2 = +20%). */
  fatorCrescimento: number;
}

/** Maiúsculas, espaços simples e sem acentos — para comparar nomes vindos de fontes diferentes. */
export function normalizar(valor: unknown): string {
  return stripAccents(valor).trim().toUpperCase().replace(/\s+/g, ' ');
}

/** Acha o nome cadastrado de um curso vindo da planilha (sem acento e sem caixa), ou null se não for acompanhado. */
const buscaDeCursos = (cursos: string[]) => {
  const lookup = new Map(cursos.map((c) => [normalizar(c), c]));
  return (valor: unknown) => lookup.get(normalizar(valor)) ?? null;
};

/** Problemas da lista antes de gravar: nome vazio, coordenador vazio, curso repetido, meta inválida. */
export function validarCursos(cursos: CursoCoordenacao[], fatorCrescimento: number): string[] {
  const erros: string[] = [];
  if (!cursos.length) erros.push('Cadastre pelo menos um curso.');
  if (!(fatorCrescimento > 0)) erros.push('O crescimento sobre o ano anterior precisa ser maior que zero.');
  const vistos = new Set<string>();
  cursos.forEach((c, i) => {
    const nome = c.curso.trim();
    const linha = `Linha ${i + 1}`;
    if (!nome) erros.push(`${linha}: falta o nome do curso.`);
    if (!c.coordenador.trim()) erros.push(`${linha}${nome ? ` (${nome})` : ''}: falta o coordenador.`);
    if (c.metaFechamento !== null && !(c.metaFechamento >= 0)) erros.push(`${linha} (${nome}): meta de fechamento inválida.`);
    const chave = normalizar(nome);
    if (chave && vistos.has(chave)) erros.push(`${linha}: o curso ${nome} aparece duas vezes.`);
    vistos.add(chave);
  });
  return erros;
}

export function numero(valor: unknown): number {
  if (valor === null || valor === undefined || valor === '') return 0;
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  const texto = String(valor).trim().replace(/^R\$\s*/i, '');
  // "1.234,56" e "1.234" (pt-BR, ponto = milhar) ou "1234.56" (ponto decimal, como o Excel grava).
  const limpo = texto.includes(',')
    ? texto.replace(/\./g, '').replace(',', '.')
    : /^-?\d{1,3}(\.\d{3})+$/.test(texto)
      ? texto.replace(/\./g, '')
      : texto;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : 0;
}

const vazio = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

// ---------------------------------------------------------------------------
// 1) Desempenho de cursos x meta
// ---------------------------------------------------------------------------

export type CorDesempenho = 'verde' | 'amarelo' | 'vermelho' | 'sem_meta';

interface LinhaDesempenho {
  coordenador: string;
  curso: string;
  metaDia: number;
  atual: number;
  metaFech: number;
  pct: number | null;
  cor: CorDesempenho;
}

export interface Desempenho {
  linhas: LinhaDesempenho[];
  total: { metaDia: number; atual: number; metaFech: number; pct: number | null };
  ausentes: string[];
}

/** Cor pelo % atingido (fração: 1 = 100%); faixas em Configurações → Limites e Alertas (padrão 100% e 80%). */
export const corDoPercentual = (pct: number | null, faixa: FaixaCor = limitesAtuais().coordenacao): CorDesempenho =>
  pct === null ? 'sem_meta' : faixaDoPercentual(Math.round(pct * 10000) / 100, faixa);

/**
 * Lê a planilha "Export" de indicadores. O cabeçalho repete o grupo
 * AA | META | ATUAL | META FECH | % AA | % META quatro vezes; o relatório usa o 3º grupo
 * (o mesmo que o app desktop lia em posições fixas).
 */
function lerIndicadores(rows: Row[], grupo = 3) {
  const headerIdx = rows.findIndex((r) => r.some((c) => normalizar(c) === 'CURSO'));
  if (headerIdx < 0) throw new Error('Não encontrei a coluna "CURSO" na planilha de indicadores.');
  const header = rows[headerIdx].map(normalizar);
  const colCurso = header.indexOf('CURSO');
  const metas = header.flatMap((h, i) => (h === 'META' ? [i] : []));
  if (metas.length === 0) throw new Error('Não encontrei as colunas "META" na planilha de indicadores.');
  const colMeta = metas[Math.min(grupo, metas.length) - 1];
  const achar = (nome: string) => {
    const i = header.indexOf(nome, colMeta);
    if (i < 0) throw new Error(`Não encontrei a coluna "${nome}" depois de "META" na planilha de indicadores.`);
    return i;
  };
  const colAtual = achar('ATUAL');
  const colFech = achar('META FECH');
  const colAA = header.lastIndexOf('AA', colMeta);
  if (colAA < 0) throw new Error('Não encontrei a coluna "AA" antes de "META" na planilha de indicadores.');

  const dados = new Map<string, { aa: number; metaDia: number; atual: number; metaFech: number }>();
  for (const r of rows.slice(headerIdx + 1)) {
    const curso = normalizar(r[colCurso]);
    if (!curso || curso === 'TOTAL') continue;
    dados.set(curso, {
      aa: numero(r[colAA]),
      metaDia: numero(r[colMeta]),
      atual: numero(r[colAtual]),
      metaFech: numero(r[colFech]),
    });
  }
  return dados;
}

export function montarDesempenho(rows: Row[], config: ConfigCoordenacao): Desempenho {
  if (!config.cursos.length) throw new Error('Nenhum curso cadastrado. Cadastre em Configurações → Cursos da Coordenação.');
  const dados = lerIndicadores(rows);
  const ausentes: string[] = [];
  const total = { metaDia: 0, atual: 0, metaFech: 0, pct: null as number | null };

  const linhas = config.cursos.map(({ curso, coordenador, metaFechamento }) => {
    const valores = dados.get(normalizar(curso));
    if (!valores) ausentes.push(curso);
    // Forecast pela curva do ano anterior: a meta até hoje é o que o curso tinha feito nesta
    // mesma data no ciclo passado × o crescimento cadastrado.
    // Metas arredondadas antes do cálculo, para o % usar a mesma meta exibida.
    const metaDia = Math.round((valores?.aa ?? 0) * config.fatorCrescimento);
    const atual = valores?.atual ?? 0;
    // Meta de fechamento cadastrada; sem ela, a META FECH da planilha.
    const metaFech = Math.round(metaFechamento ?? valores?.metaFech ?? 0);
    const pct = metaDia ? atual / metaDia : null;
    total.metaDia += metaDia;
    total.atual += atual;
    total.metaFech += metaFech;
    return { coordenador, curso, metaDia, atual, metaFech, pct, cor: corDoPercentual(pct) };
  });
  total.pct = total.metaDia ? total.atual / total.metaDia : null;
  return { linhas, total, ausentes };
}

export const formatarInteiro = (n: number) => Math.round(n).toLocaleString('pt-BR');
export const formatarPct = (pct: number | null) =>
  pct === null ? '—' : `${(pct * 100).toFixed(2).replace('.', ',')}%`;

// ---------------------------------------------------------------------------
// 2) Classificados (relatório de graduação)
// ---------------------------------------------------------------------------

export const TURNOS_CLASSIFICADOS = ['MANHÃ', 'NOITE'];
export const FASES_CLASSIFICADOS = ['Classificado', 'Inscrito'];

// Colunas exportadas (D:L do relatório), localizadas pelo nome do cabeçalho.
const COLUNAS_CLASSIFICADOS = [
  'Periodo Acadêmico',
  'Modelo de Ensino',
  'Nome da oportunidade',
  'Nome da conta',
  'Curso',
  'Turno',
  'Telefone Celular',
  'Email',
  'Forma de Ingresso',
];

export interface Tabela {
  cabecalho: string[];
  linhas: unknown[][];
}

function indicePorNome(header: string[], nome: string, arquivo: string) {
  const i = header.indexOf(normalizar(nome));
  if (i < 0) throw new Error(`A coluna "${nome}" não foi encontrada no arquivo de ${arquivo}.`);
  return i;
}

/**
 * `periodos` = períodos em captação do cadastro (Configurações → Períodos Acadêmicos).
 * Só os inscritos desses períodos entram nas planilhas.
 */
export function filtrarClassificados(rows: Row[], periodos: string[], cursos: string[]) {
  if (!cursos.length) throw new Error('Nenhum curso cadastrado. Cadastre em Configurações → Cursos da Coordenação.');
  if (!periodos.length) {
    throw new Error('Nenhum período acadêmico em captação. Cadastre ou reabra um em Configurações → Períodos Acadêmicos.');
  }
  const headerIdx = rows.slice(0, 100).findIndex((r) => r.some((c) => normalizar(c) === 'PERIODO ACADEMICO'));
  if (headerIdx < 0) {
    throw new Error('Não encontrei o cabeçalho "Periodo Acadêmico". Verifique se é o relatório de Classificados.');
  }
  const header = rows[headerIdx].map(normalizar);
  const col = (nome: string) => indicePorNome(header, nome, 'Classificados');
  const cPeriodo = col('Periodo Acadêmico');
  const cCurso = col('Curso');
  const cTurno = col('Turno');
  const cFase = col('Fase');
  const cPago = col('Valor Pago');
  const exportadas = COLUNAS_CLASSIFICADOS.map(col);

  const periodosAceitos = new Set(periodos.map(normalizar));
  const turnos = new Set(TURNOS_CLASSIFICADOS.map(normalizar));
  const fases = new Set(FASES_CLASSIFICADOS.map(normalizar));

  const cursoOficial = buscaDeCursos(cursos);
  const porCurso = new Map<string, unknown[][]>(cursos.map((c) => [c, []]));
  let total = 0;
  for (const r of rows.slice(headerIdx + 1)) {
    const curso = cursoOficial(r[cCurso]);
    if (!curso) continue;
    if (!periodosAceitos.has(normalizar(r[cPeriodo]))) continue;
    if (!turnos.has(normalizar(r[cTurno]))) continue;
    if (!fases.has(normalizar(r[cFase]))) continue;
    if (!vazio(r[cPago])) continue;
    porCurso.get(curso)!.push(exportadas.map((i) => r[i] ?? null));
    total++;
  }
  return { cabecalho: COLUNAS_CLASSIFICADOS, porCurso, total };
}

// ---------------------------------------------------------------------------
// 3) Trancados / Abandono
// ---------------------------------------------------------------------------

const COLUNAS_TRANCADOS = [
  'COD_MATRICULA',
  'NOM_ALUNO',
  'CPF_ALUNO',
  'END_EMAIL',
  'NUM_TELEF_CELULAR',
  'NOM_CAMPUS',
  'NOM_CURSO',
  'NOM_SITUACAO_ALUNO',
  'DT_SITUACAO_ATUAL',
  'VLR_TOTAL_EM_ABERTO',
];

/** Converte data serial do Excel (ou texto) em Date; devolve o valor original se não reconhecer. */
export function paraData(valor: unknown): unknown {
  return (typeof valor === 'number' && excelSerialToDate(valor)) || valor;
}

export function separarTrancados(rows: Row[], cursos: string[]) {
  if (!cursos.length) throw new Error('Nenhum curso cadastrado. Cadastre em Configurações → Cursos da Coordenação.');
  const headerIdx = rows.slice(0, 20).findIndex((r) => r.some((c) => normalizar(c) === 'COD_MATRICULA'));
  if (headerIdx < 0) throw new Error('Não encontrei a coluna "COD_MATRICULA". Verifique se é o relatório de Trancados.');
  const header = rows[headerIdx].map(normalizar);
  const cols = COLUNAS_TRANCADOS.map((nome) => indicePorNome(header, nome, 'Trancados'));
  const [cMatricula, , , , cTelefone, , cCurso, , cData, cValor] = cols;

  const cursoOficial = buscaDeCursos(cursos);
  const adimplentes = new Map<string, unknown[][]>(cursos.map((c) => [c, []]));
  const inadimplentes = new Map<string, unknown[][]>(cursos.map((c) => [c, []]));
  const vistos = new Set<string>();
  const stats = { lidos: 0, duplicados: 0, fora: 0, exportados: 0 };

  for (const r of rows.slice(headerIdx + 1)) {
    if (!r || r.every(vazio)) continue;
    stats.lidos++;
    const matricula = vazio(r[cMatricula]) ? '' : String(r[cMatricula]).trim();
    if (matricula) {
      if (vistos.has(matricula)) {
        stats.duplicados++;
        continue;
      }
      vistos.add(matricula);
    }
    const curso = cursoOficial(r[cCurso]);
    if (!curso) {
      stats.fora++;
      continue;
    }
    const valores = cols.map((i) => {
      const v = r[i];
      if (i === cTelefone) return vazio(v) ? '' : String(v).replace(/\D/g, '');
      if (i === cMatricula) return matricula;
      if (i === cData) return paraData(v);
      if (i === cValor) return vazio(v) ? null : numero(v);
      return typeof v === 'string' ? v.trim() : v ?? null;
    });
    (vazio(r[cValor]) ? adimplentes : inadimplentes).get(curso)!.push(valores);
    stats.exportados++;
  }
  return { cabecalho: COLUNAS_TRANCADOS, adimplentes, inadimplentes, stats };
}
