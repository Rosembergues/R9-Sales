import { useState } from 'react';
import { Loader2, Pencil, X } from 'lucide-react';
import { errorText } from '../../lib/errors';

export interface CampoTexto<T> {
  key: keyof T & string;
  label: string;
  ajuda?: string;
  /** Caixa de várias linhas. */
  longo?: boolean;
}

interface TextosEditorProps<T extends object> {
  titulo: string;
  descricao: string;
  campos: CampoTexto<T>[];
  valores: T;
  padrao: T;
  onSalvar: (valores: T) => Promise<void>;
  onFechar: () => void;
}

/** Painel do admin para trocar textos fixos de uma tela (Fechamento Diário, Bom Dia). */
export function TextosEditor<T extends object>({ titulo, descricao, campos, valores, padrao, onSalvar, onFechar }: TextosEditorProps<T>) {
  const [rascunho, setRascunho] = useState<T>(valores);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const valorDe = (k: keyof T) => String(rascunho[k] ?? '');
  const mudar = (k: keyof T, v: string) => setRascunho(r => ({ ...r, [k]: v }));

  const salvar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      await onSalvar(rascunho);
      onFechar();
    } catch (e) {
      setErro(errorText(e, 'Não foi possível salvar os textos.'));
    } finally {
      setSalvando(false);
    }
  };

  const input = 'w-full px-3 py-2 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0052cc]/40';

  return (
    <section className="bg-white rounded-2xl border border-blue-200 p-4 space-y-3 shadow-sm" aria-label={titulo}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><Pencil className="w-3.5 h-3.5" /> {titulo}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{descricao}</p>
        </div>
        <button type="button" onClick={onFechar} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer" aria-label="Fechar edição de textos">
          <X className="w-4 h-4" />
        </button>
      </div>

      {campos.map(c => (
        <label key={c.key} className="block">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{c.label}</span>
          {c.longo ? (
            <textarea value={valorDe(c.key)} onChange={e => mudar(c.key, e.target.value)} rows={2} className={`${input} resize-y`} />
          ) : (
            <input value={valorDe(c.key)} onChange={e => mudar(c.key, e.target.value)} className={input} />
          )}
          {c.ajuda && <span className="block text-[11px] text-slate-400 mt-1">{c.ajuda}</span>}
        </label>
      ))}

      {erro && <p className="text-xs text-red-600" role="alert">{erro}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={salvar}
          disabled={salvando}
          className="h-10 px-4 rounded-xl bg-[#0052cc] hover:bg-[#00478f] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          {salvando && <Loader2 className="w-4 h-4 animate-spin" />} Salvar textos
        </button>
        <button type="button" onClick={() => setRascunho(padrao)} className="h-10 px-4 rounded-xl border border-gray-200 text-xs font-semibold text-slate-600 cursor-pointer">
          Restaurar padrão
        </button>
        <button type="button" onClick={onFechar} className="h-10 px-4 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer">
          Cancelar
        </button>
      </div>
    </section>
  );
}
