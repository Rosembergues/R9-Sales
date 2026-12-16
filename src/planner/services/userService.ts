import type { Profile } from '../../types';
import type { TeamMember } from '../types';

/** Cor do avatar de cada pessoa no Planejamento (pela ordem de cadastro). */
const AVATAR_COLORS = [
  'bg-blue-600 text-white',
  'bg-emerald-600 text-white',
  'bg-violet-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-cyan-600 text-white',
  'bg-indigo-600 text-white',
  'bg-teal-600 text-white',
];

/** Iniciais: "Ana Souza" ou "ana.souza" → "AS"; um nome só → as 2 primeiras letras. */
export function getInitials(name: string): string {
  if (!name) return 'U';
  const parts = name.trim().split(/[._\s-]+/).filter(Boolean);
  if (!parts.length) return 'U';
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Perfil do R9 Hub → membro da equipe no Planejamento. */
export function toTeamMember(p: Profile, index: number): TeamMember {
  const name = p.name || (p.email ? p.email.split('@')[0] : 'Usuário');
  return {
    id: String(p.id),
    name,
    email: p.email || '',
    role: p.role === 'admin' ? 'admin' : 'member',
    avatarColor: AVATAR_COLORS[Math.abs(index) % AVATAR_COLORS.length],
    initials: getInitials(name),
  };
}
