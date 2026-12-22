import React from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

/** Peças pequenas usadas nas telas do menu Base. */

export const Banner: React.FC<{ tone: 'red' | 'green' | 'amber'; children: React.ReactNode; onClose?: () => void }> = ({ tone, children, onClose }) => {
  const style = {
    red: 'text-red-700 bg-red-50 border-red-200',
    green: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    amber: 'text-amber-800 bg-amber-50 border-amber-200',
  }[tone];
  return (
    <div className={`p-3 text-xs rounded-xl border flex items-center gap-2 ${style}`}>
      {tone === 'green' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
      <span className="flex-1">{children}</span>
      {onClose && <button onClick={onClose} className="opacity-60 hover:opacity-100 cursor-pointer" aria-label="Fechar aviso"><X className="w-3.5 h-3.5" /></button>}
    </div>
  );
};

/** Janela simples (título, conteúdo e rodapé opcional). */
export const Modal: React.FC<{ title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }> = ({ title, subtitle, onClose, children, footer, wide }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" onClick={onClose}>
    <div className={`relative w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} bg-white rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col`} onClick={e => e.stopPropagation()} role="dialog" aria-label={title}>
      <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-gray-100 bg-gray-50/70 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-gray-900 truncate">{title}</h2>
          {subtitle && <p className="text-[11px] text-gray-500 mt-0.5">{subtitle}</p>}
        </div>
        <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-700 rounded-xl hover:bg-gray-200/60 transition-colors cursor-pointer" aria-label="Fechar"><X className="w-5 h-5" /></button>
      </div>
      <div className="p-6 overflow-y-auto flex-1">{children}</div>
      {footer && <div className="px-6 py-4 border-t border-gray-100 bg-gray-50/70 flex items-center justify-end gap-2 shrink-0">{footer}</div>}
    </div>
  </div>
);
