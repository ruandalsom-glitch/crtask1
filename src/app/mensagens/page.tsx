'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, getFastUser } from '@/lib/supabaseClient';
import { useDesktopAppStatus } from '@/lib/useIsDesktopApp';
import { 
  Calendar, Copy, Download, RefreshCw, Trash2, CheckCircle2, 
  Check, Users, MessageSquare, Clock, Plus, Edit2, X,
  ChevronDown, ChevronLeft, ChevronRight, Shield, Briefcase, ClipboardList, CheckSquare,
  GripVertical, Image as ImageIcon, Upload, ArrowUp, ArrowDown, ArrowUpDown,
  Eye, FileText, MoveVertical, Bell, BellRing, BellOff, Volume2, VolumeX, Monitor,
  Search, AtSign, User, Building2
} from 'lucide-react';
import mensagensConfig from '@/data/mensagens_config.json';

// =========================================================================
// CARGOS E COLABORADORES OFICIAIS
// =========================================================================
export const CARGOS_COLABORADORES: Record<string, string[]> = {
  'Supervisão': [
    'Kelly Bezerra',
    'Aris Junior'
  ],
  'Analistas': [
    'Raquel Nunes',
    'Fabiano de Jesus'
  ],
  'Assistentes': [
    'Athalya Shatner'
  ],
  'Auxiliares': [
    'Fabiola Pereira',
    'Matheus Santos',
    'Carolyni Carvalho',
    'Gabriel Santos',
    'Arieli Cruz',
    'Waldinei Macario'
  ]
};

// Helper para obter as iniciais de um colaborador (substituindo emotes por avatares profissionais)
function getInitials(name: string): string {
  if (!name || name === 'Nenhum') return '-';
  const clean = name.replace(/\(@?[^)]+\)/g, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Helper para normalizar strings (remove acentos e caixa alta)
function normalizeName(str?: string | null): string {
  if (!str) return '';
  return str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

// Mapeamento de correspondência entre nomes padrão de teste e contas de email reais no sistema
const KNOWN_COLLABORATOR_MAP: Record<string, string[]> = {
  'kelly bezerra': ['kelly.cbezerra', 'kelly'],
  'aris junior': ['aris.iorondi', 'aris'],
  'raquel nunes': ['raquel.aguiar', 'raquel'],
  'fabiano de jesus': ['fabiano.jsilva', 'fabiano'],
  'athalya shatner': ['athalya.ferreira', 'athalya'],
  'gabriel santos': ['gabriel.santos.op', 'gabriel'],
  'matheus santos': ['matheus.santos', 'matheus'],
  'carolyni carvalho': ['carolyni.carvalho', 'carolyni'],
  'fabiola pereira': ['fabiola.pereira', 'fabiola'],
  'arieli cruz': ['arieli.cruz', 'arieli'],
  'wallisson sousa': ['wallisson.sousa', 'wallisson'],
  'leticia rocha': ['leticia.rocha', 'leticia'],
  'estefany delogo': ['estefany.delogo', 'estefany', 'teffy'],
  'felipe orlando': ['felipe.orlando', 'felipe'],
  'davis marques': ['davis.lmarques', 'davis'],
  'ruan dalsom': ['ruan.dalsom', 'ruan']
};

// Verifica com alta precisão se o colaborador conectado está escalado na equipe da base
export function isUserInEquipe(
  user: { id?: string; email?: string } | null | undefined,
  equipe: Record<string, string>
): boolean {
  if (!user || !user.email) return false;

  const userEmail = normalizeName(user.email);
  const userHandle = userEmail.split('@')[0];
  const userParts = userHandle.split(/[._-]/).filter(p => p.length >= 2);

  const rawValues = Object.values(equipe);

  for (const rawVal of rawValues) {
    if (!rawVal || rawVal === 'Nenhum') continue;
    const val = normalizeName(rawVal);

    // 1. Verificação direta de email completo ou @handle (ex: "@raquel.aguiar" ou "raquel.aguiar")
    if (val.includes(userEmail) || val.includes(`@${userHandle}`) || val.includes(userHandle)) {
      return true;
    }

    // 2. Se for o Ruan, aceita em ambas as contas (masterdelivery e crexpress)
    if (userEmail.includes('ruan.dalsom') && (val.includes('ruan') || val.includes('dalsom'))) {
      return true;
    }

    // 3. Mapeamento de nomes padrão de teste para e-mails conhecidos
    for (const [collabName, handles] of Object.entries(KNOWN_COLLABORATOR_MAP)) {
      if (val.includes(collabName)) {
        if (handles.some(h => userEmail.includes(h) || userHandle.includes(h))) {
          return true;
        }
      }
    }

    // 4. Se o nome cadastrado bate com as partes do nome do usuário
    if (userParts.length >= 2) {
      const matchAll = userParts.every(part => val.includes(part));
      if (matchAll) return true;
    }
  }

  return false;
}

// Chaves de Armazenamento Local para Persistência Confiável de Alarmes
const DISMISSED_ALARMS_STORAGE_KEY = 'cr_task_dismissed_alarms_v2';
const SNOOZED_ALARMS_STORAGE_KEY = 'cr_task_snoozed_alarms_v2';
const SELECTED_BASE_STORAGE_KEY = 'cr_task_selected_base';

// =========================================================================
// SISTEMA DE ÁUDIO DO ALARME VIA WEB AUDIO API (NATIVO, SEM ARQUIVOS EXTERNOS)
// =========================================================================
let audioContextInstance: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioContextInstance) {
    audioContextInstance = new AudioContextClass();
  }
  if (audioContextInstance.state === 'suspended') {
    audioContextInstance.resume();
  }
  return audioContextInstance;
}

function playChimeNote(freq: number, startTime: number, duration: number, ctx: AudioContext) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0, startTime);
  gain.gain.linearRampToValueAtTime(0.3, startTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration);
}

// Toca uma sequência melódica nítida e agradável de sino / notificação
function playAlarmTune() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    playChimeNote(523.25, now, 0.45, ctx);        // Dó 5 (C5)
    playChimeNote(659.25, now + 0.16, 0.45, ctx); // Mi 5 (E5)
    playChimeNote(783.99, now + 0.32, 0.45, ctx); // Sol 5 (G5)
    playChimeNote(1046.50, now + 0.48, 0.9, ctx); // Dó 6 (C6 agudo)
  } catch (err) {
    console.warn('[Mensagens] Falha ao sintetizar áudio do alarme:', err);
  }
}

// Retorna a data local no formato YYYY-MM-DD (evita erro de virada de dia às 21h UTC-3)
function getLocalDateStr(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Normaliza strings de horário para formato HH:MM (aceita "8:00", "08:00", "08h30", "08.30", "14:30h")
function normalizeTime(t?: string | null): string {
  if (!t) return '';
  const clean = t.trim();
  const match = clean.match(/(\d{1,2})\s*[:hH\.]\s*(\d{2})/);
  if (match) {
    const hh = Number(match[1]);
    const mm = Number(match[2]);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
  }
  return '';
}

function parseTimeToMinutes(t?: string | null): number | null {
  const norm = normalizeTime(t);
  if (!norm) return null;
  const [hh, mm] = norm.split(':').map(Number);
  if (isNaN(hh) || isNaN(mm)) return null;
  return hh * 60 + mm;
}

// =========================================================================
// COMPONENTE: SELETOR DE COLABORADOR POR CARGO ESPECÍFICO (SEM EMOTES)
// =========================================================================
interface CargoCollaboratorSelectProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  cargo: 'Supervisão' | 'Analistas' | 'Assistentes' | 'Auxiliares';
  presets?: string[];
  placeholder?: string;
  allowCombination?: boolean;
  profiles?: any[];
  sectorName?: string;
}

function CargoCollaboratorSelect({
  label,
  value,
  onChange,
  cargo,
  presets = [],
  placeholder = 'Selecionar...',
  allowCombination = false,
  profiles = [],
  sectorName = 'Setor de Operações'
}: CargoCollaboratorSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [isTypingCustom, setIsTypingCustom] = useState(false);
  const [customValue, setCustomValue] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setIsTypingCustom(false);
        setSearch('');
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const members = CARGOS_COLABORADORES[cargo] || [];
  const CargoIcon = cargo === 'Supervisão' ? Shield :
                    cargo === 'Analistas' ? Briefcase :
                    cargo === 'Assistentes' ? ClipboardList : Users;

  // Formata os colaboradores cadastrados no Supabase com @handle e nome
  const systemCollaborators = useMemo(() => {
    return (profiles || []).map(p => {
      const email = p.email || '';
      const handle = email ? email.split('@')[0] : '';
      const nameParts = handle.split(/[._-]/).filter(Boolean);
      const formattedName = nameParts.map((s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()).join(' ');
      const avatarSrc = p.avatar_url || `https://api.dicebear.com/7.x/notionists/svg?seed=${email}`;
      return {
        id: p.id,
        email,
        handle: `@${handle}`,
        cleanHandle: handle,
        name: formattedName,
        avatarSrc,
        role: p.role || 'user'
      };
    });
  }, [profiles]);

  // Extrai lista de colaboradores a partir do valor (suporta 1 ou mais colaboradores)
  const selectedCollaborators = useMemo(() => {
    if (!value || value === 'Nenhum') return [];
    
    // Divide por vírgula ou " / "
    const parts = value.split(/,|\s\/\s/).map(p => p.trim()).filter(Boolean);
    
    return parts.map(part => {
      const match = part.match(/^(.*?)\s*\((@?[^)]+)\)$/);
      let rawName = match ? match[1].trim() : part;
      let rawHandle = match ? match[2].trim() : '';

      if (part.startsWith('@')) {
        rawHandle = part;
        rawName = part;
      }

      const matchedProfile = systemCollaborators.find(c => {
        if (rawHandle && (c.handle.toLowerCase() === rawHandle.toLowerCase() || `@${c.cleanHandle.toLowerCase()}` === rawHandle.toLowerCase())) {
          return true;
        }
        if (c.cleanHandle && part.toLowerCase().includes(c.cleanHandle.toLowerCase())) {
          return true;
        }
        if (c.name && normalizeName(rawName) === normalizeName(c.name)) {
          return true;
        }
        return false;
      });

      const finalName = matchedProfile?.name || (rawName.startsWith('@') ? (matchedProfile?.name || rawName) : rawName);
      const finalHandle = matchedProfile?.handle || rawHandle;
      const avatarSrc = matchedProfile?.avatarSrc || null;

      return {
        raw: part,
        name: finalName,
        handle: finalHandle,
        avatarSrc,
        cleanHandle: matchedProfile?.cleanHandle || (rawHandle ? rawHandle.replace('@', '') : '')
      };
    }).filter(c => c.name && c.name !== 'Nenhum');
  }, [value, systemCollaborators]);

  // Filtra por termo de busca
  const filteredSystemCollabs = useMemo(() => {
    if (!search.trim()) return systemCollaborators;
    const term = normalizeName(search);
    return systemCollaborators.filter(c => 
      normalizeName(c.name).includes(term) || 
      normalizeName(c.handle).includes(term) ||
      normalizeName(c.email).includes(term)
    );
  }, [systemCollaborators, search]);

  const filteredStandardMembers = useMemo(() => {
    if (!search.trim()) return members;
    const term = normalizeName(search);
    return members.filter(m => normalizeName(m).includes(term));
  }, [members, search]);

  // Alterna a seleção de um colaborador (permite múltiplos colaboradores no mesmo cargo)
  const handleToggleCollaborator = (itemRawValue: string, isSystemCollab = false, collabObj?: any) => {
    const isAlreadySelected = selectedCollaborators.some(sc => {
      if (collabObj?.cleanHandle && sc.cleanHandle) {
        return sc.cleanHandle.toLowerCase() === collabObj.cleanHandle.toLowerCase();
      }
      return normalizeName(sc.name) === normalizeName(itemRawValue) || 
             normalizeName(sc.raw) === normalizeName(itemRawValue);
    });

    let newItems: string[] = [];

    if (isAlreadySelected) {
      newItems = selectedCollaborators
        .filter(sc => {
          if (collabObj?.cleanHandle && sc.cleanHandle) {
            return sc.cleanHandle.toLowerCase() !== collabObj.cleanHandle.toLowerCase();
          }
          return normalizeName(sc.name) !== normalizeName(itemRawValue) &&
                 normalizeName(sc.raw) !== normalizeName(itemRawValue);
        })
        .map(sc => sc.raw);
    } else {
      const existingRaws = selectedCollaborators.map(sc => sc.raw);
      newItems = [...existingRaws, itemRawValue];
    }

    if (newItems.length === 0) {
      onChange('Nenhum');
    } else {
      onChange(newItems.join(', '));
    }
  };

  // Remove um colaborador específico clicando no 'x' do chip
  const handleRemoveCollaborator = (collab: any) => {
    const newItems = selectedCollaborators
      .filter(sc => sc.raw !== collab.raw && sc.name !== collab.name)
      .map(sc => sc.raw);

    if (newItems.length === 0) {
      onChange('Nenhum');
    } else {
      onChange(newItems.join(', '));
    }
  };

  return (
    <div className="relative w-full" ref={dropdownRef}>
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
          <CargoIcon className="w-3 h-3 text-slate-400 dark:text-blue-400" />
          <span>{label}</span>
        </label>
        <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-400">
          {cargo}
        </span>
      </div>

      {/* Botão de Disparo / Caixa com Chips lado a lado (Sem a menção do @ na frente) */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full text-left bg-white dark:bg-slate-900 border rounded-xl px-2.5 py-1.5 text-xs transition-all flex items-center justify-between cursor-pointer shadow-2xs min-h-[38px] ${
          isOpen
            ? 'border-blue-500 ring-1 ring-blue-500/20 bg-slate-50/50 dark:bg-slate-800'
            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
        }`}
      >
        <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1 py-0.5">
          {selectedCollaborators.length > 0 ? (
            selectedCollaborators.map((collab, idx) => (
              <span 
                key={collab.name + idx}
                className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 text-xs shrink-0 max-w-full group/chip hover:border-blue-300 dark:hover:border-blue-700 transition-all"
              >
                {collab.avatarSrc ? (
                  <img src={collab.avatarSrc} alt={collab.name} className="w-4 h-4 rounded-full object-cover shrink-0" />
                ) : (
                  <span className="w-4 h-4 rounded-md bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-bold text-[8px] flex items-center justify-center shrink-0">
                    {getInitials(collab.name)}
                  </span>
                )}
                <span className="truncate font-bold text-slate-800 dark:text-slate-100 text-[11px] max-w-[130px]">
                  {collab.name}
                </span>
                <span
                  role="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveCollaborator(collab);
                  }}
                  className="w-3.5 h-3.5 rounded-full hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
                  title={`Remover ${collab.name}`}
                >
                  <X className="w-2.5 h-2.5 stroke-[2.5]" />
                </span>
              </span>
            ))
          ) : (
            <span className="text-slate-400 font-normal truncate text-[11px]">
              {placeholder}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0 ml-1.5 text-slate-400">
          {selectedCollaborators.length > 0 && (
            <span 
              className="w-5 h-5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400 hover:text-blue-600 transition-colors"
              title="Adicionar outro colaborador"
            >
              <Plus className="w-3 h-3" />
            </span>
          )}
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180 text-slate-700 dark:text-slate-200' : ''}`} />
        </div>
      </button>

      {/* Menu Suspenso Multi-Colaborador */}
      {isOpen && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 py-1.5 animate-in fade-in zoom-in-95 duration-100 min-w-[280px] max-h-[390px] flex flex-col">
          {/* Cabeçalho do Cargo */}
          <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider shrink-0">
            <span className="flex items-center gap-1.5">
              <CargoIcon className="w-3.5 h-3.5 text-slate-500 dark:text-blue-400" />
              <span>{cargo}</span>
              {selectedCollaborators.length > 0 && (
                <span className="text-[10px] bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 px-1.5 py-0.2 rounded-full font-bold">
                  {selectedCollaborators.length} selecionado{selectedCollaborators.length > 1 ? 's' : ''}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setIsTypingCustom(false);
                setSearch('');
              }}
              className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline font-bold cursor-pointer"
            >
              Concluir
            </button>
          </div>

          {/* Campo de Busca Rápida de Colaborador */}
          <div className="p-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                placeholder="Buscar por nome ou @..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                onClick={e => e.stopPropagation()}
                className="w-full pl-8 pr-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 placeholder:text-slate-400"
              />
            </div>
          </div>

          {/* Área com Scroll Interno Fluido */}
          <div className="flex-1 overflow-y-auto overscroll-contain">
            {/* Opção Nenhum */}
            <div className="py-0.5 border-b border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  onChange('Nenhum');
                  setIsOpen(false);
                  setIsTypingCustom(false);
                  setSearch('');
                }}
                className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                  selectedCollaborators.length === 0 ? 'bg-slate-100 dark:bg-slate-800 font-bold text-slate-800 dark:text-white' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-500 dark:text-slate-400'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 font-bold text-[9px] flex items-center justify-center shrink-0">
                    -
                  </span>
                  <span className="italic font-medium">Nenhum</span>
                </div>
                {selectedCollaborators.length === 0 && <Check className="w-3.5 h-3.5 text-slate-600 dark:text-emerald-400 shrink-0" />}
              </button>
            </div>

            {/* Presets de Turno (se aplicável) */}
            {presets.length > 0 && (
              <div className="px-2 pt-1.5 pb-1 border-b border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap gap-1">
                  {presets.map(p => {
                    const isPresetSelected = selectedCollaborators.some(sc => sc.name === p || sc.raw === p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => handleToggleCollaborator(p)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                          isPresetSelected
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span>Turno {p}</span>
                        {isPresetSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SEÇÃO 1: Colaboradores do Setor (com @ e avatar) */}
            {filteredSystemCollabs.length > 0 && (
              <div className="py-1">
                <div className="px-3 py-1 bg-slate-50 dark:bg-slate-800/50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <AtSign className="w-3 h-3 text-blue-500" />
                    <span>Colaboradores do Setor (@)</span>
                  </span>
                  <span>{filteredSystemCollabs.length}</span>
                </div>
                {filteredSystemCollabs.map(collab => {
                  const isSelected = selectedCollaborators.some(sc => {
                    if (collab.cleanHandle && sc.cleanHandle) {
                      return sc.cleanHandle.toLowerCase() === collab.cleanHandle.toLowerCase();
                    }
                    return normalizeName(sc.name) === normalizeName(collab.name);
                  });

                  return (
                    <button
                      key={collab.id}
                      type="button"
                      onClick={() => handleToggleCollaborator(`${collab.name} (${collab.handle})`, true, collab)}
                      className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                        isSelected ? 'bg-blue-50 dark:bg-blue-950/60 font-bold text-blue-900 dark:text-blue-300' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <div className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-all ${
                          isSelected ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                        }`}>
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <img src={collab.avatarSrc} alt={collab.name} className="w-5 h-5 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0" />
                        <span className="truncate font-semibold">{collab.name}</span>
                        <span className="text-[10px] text-blue-600 dark:text-blue-400 font-mono font-bold shrink-0">{collab.handle}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* SEÇÃO 2: Nomes Padrão de Teste (Fase de Teste) */}
            {filteredStandardMembers.length > 0 && (
              <div className="py-1 border-t border-slate-100 dark:border-slate-800">
                <div className="px-3 py-1 bg-slate-50 dark:bg-slate-800/50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Users className="w-3 h-3 text-emerald-500" />
                    <span>Nomes Padrão (Fase de Teste)</span>
                  </span>
                  <span>{filteredStandardMembers.length}</span>
                </div>
                {filteredStandardMembers.map(member => {
                  const isSelected = selectedCollaborators.some(sc => normalizeName(sc.name) === normalizeName(member) || normalizeName(sc.raw) === normalizeName(member));

                  return (
                    <button
                      key={member}
                      type="button"
                      onClick={() => handleToggleCollaborator(member)}
                      className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                        isSelected ? 'bg-blue-50/80 dark:bg-blue-950/60 font-bold text-blue-900 dark:text-blue-300' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <div className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-all ${
                          isSelected ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                        }`}>
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-[9px] flex items-center justify-center shrink-0">
                          {getInitials(member)}
                        </span>
                        <span className="truncate">{member}</span>
                      </div>
                    </button>
                  );
                })}

                {/* Opção combinada para cargos com múltiplos membros padrão */}
                {members.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allSelected = members.every(m => selectedCollaborators.some(sc => normalizeName(sc.name) === normalizeName(m)));
                      if (allSelected) {
                        const remaining = selectedCollaborators.filter(sc => !members.some(m => normalizeName(sc.name) === normalizeName(m))).map(sc => sc.raw);
                        onChange(remaining.length > 0 ? remaining.join(', ') : 'Nenhum');
                      } else {
                        const existingRaws = selectedCollaborators.map(sc => sc.raw);
                        const toAdd = members.filter(m => !selectedCollaborators.some(sc => normalizeName(sc.name) === normalizeName(m)));
                        onChange([...existingRaws, ...toAdd].join(', '));
                      }
                    }}
                    className="w-full px-3 py-1.5 text-left text-xs flex items-center justify-between transition-colors cursor-pointer border-t border-slate-100 dark:border-slate-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50/60 dark:hover:bg-blue-950/40 font-bold"
                  >
                    <div className="flex items-center gap-2">
                      <Users className="w-3.5 h-3.5" />
                      <span>Selecionar todos os {members.length} {cargo}</span>
                    </div>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Opção Manual / Digitar Outro */}
          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 px-2 pb-1.5 shrink-0 bg-slate-50/50 dark:bg-slate-900">
            {isTypingCustom ? (
              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (customValue.trim()) {
                    handleToggleCollaborator(customValue.trim());
                    setCustomValue('');
                    setIsTypingCustom(false);
                  }
                }}
                className="flex items-center gap-1 my-0.5"
              >
                <input
                  type="text"
                  autoFocus
                  placeholder="Ex: @usuario ou Nome..."
                  value={customValue}
                  onChange={e => setCustomValue(e.target.value)}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 bg-[#0B2238] text-white rounded-lg text-xs font-semibold hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  OK
                </button>
                <button
                  type="button"
                  onClick={() => setIsTypingCustom(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            ) : (
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setIsTypingCustom(true)}
                  className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1 py-1 cursor-pointer"
                >
                  <Edit2 className="w-3 h-3" />
                  <span>Digitar outro nome ou @...</span>
                </button>
              </div>
            )}
          </div>

          {/* Barra de Rodapé: Limpar e Confirmar */}
          <div className="p-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onChange('Nenhum');
              }}
              className="text-[11px] text-slate-500 hover:text-red-600 dark:text-slate-400 font-semibold cursor-pointer"
            >
              Limpar todos
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setIsTypingCustom(false);
                setSearch('');
              }}
              className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1"
            >
              <span>Confirmar</span>
              {selectedCollaborators.length > 0 && (
                <span className="bg-white/20 px-1 rounded-full text-[10px]">
                  {selectedCollaborators.length}
                </span>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// PÁGINA PRINCIPAL: ENVIO DE MENSAGENS
// =========================================================================
interface MensagemItem {
  id: string;
  ultimo_check: string;
  tipo: string;
  mensagem: string;
  horario: string;
  obs?: string;
  imagem_url?: string;
  imagem_url_2?: string;
  texto_completo?: string;
  ordem?: number;
}

const IMG2_SEPARATOR = '||CR_IMG2||';
const SCHED_SEPARATOR = '||CR_SCHED||';

export interface VerificationInfo {
  state: 'blank' | 'green' | 'warning' | 'expired';
  ddMm: string;
  isoDate: string;
  diffDays: number | null;
}

export function parseVerificationInfo(
  rawVal?: string | null,
  referenceDateStr?: string
): VerificationInfo {
  if (!rawVal) {
    return { state: 'blank', ddMm: '', isoDate: '', diffDays: null };
  }
  const trimmed = rawVal.trim();
  const upper = trimmed.toUpperCase();

  // Ignora textos antigos (FIXA, TEMPORÁRIA) para que o espaço fique em branco até o líder verificar
  if (
    !trimmed ||
    upper.includes('FIXA') ||
    upper.includes('TEMPORARIA') ||
    upper.includes('TEMPORÁRIA')
  ) {
    return { state: 'blank', ddMm: '', isoDate: '', diffDays: null };
  }

  let isoDate = '';
  const cleanVal = upper.startsWith('VERIF:') ? trimmed.slice(6).trim() : trimmed;

  if (/^\d{4}-\d{2}-\d{2}$/.test(cleanVal)) {
    isoDate = cleanVal;
  } else {
    const dmMatch = cleanVal.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
    if (dmMatch) {
      const d = dmMatch[1].padStart(2, '0');
      const m = dmMatch[2].padStart(2, '0');
      const refYear = referenceDateStr ? Number(referenceDateStr.split('-')[0]) : new Date().getFullYear();
      const y = dmMatch[3] || String(refYear);
      isoDate = `${y}-${m}-${d}`;
    }
  }

  if (!isoDate) {
    return { state: 'blank', ddMm: '', isoDate: '', diffDays: null };
  }

  const [, mStr, dStr] = isoDate.split('-');
  const ddMm = `${dStr}/${mStr}`;

  const refStr = referenceDateStr || new Date().toISOString().split('T')[0];
  const vTime = new Date(isoDate + 'T12:00:00').getTime();
  const rTime = new Date(refStr + 'T12:00:00').getTime();

  if (isNaN(vTime) || isNaN(rTime)) {
    return { state: 'green', ddMm, isoDate, diffDays: 1 };
  }

  const diffDays = Math.max(0, Math.floor((rTime - vTime) / (1000 * 60 * 60 * 24)));

  // 0 a 4 dias (1~4 dias): Ícone redondo verde de verificado (✓)
  if (diffDays <= 4) {
    return { state: 'green', ddMm, isoDate, diffDays };
  }
  // 5 a 7 dias: Ícone redondo amarelo/laranja de atenção (!)
  if (diffDays <= 7) {
    return { state: 'warning', ddMm, isoDate, diffDays };
  }
  // Mais de 7 dias (7 dias+): Ícone redondo vermelho com traço branco (−)
  return { state: 'expired', ddMm, isoDate, diffDays };
}

export interface MessageScheduleConfig {
  mode: 'mute' | 'only'; // 'mute' = Evitar tocar nos dias selecionados | 'only' = Tocar apenas nos dias selecionados
  dates: string[];       // Datas específicas YYYY-MM-DD marcadas no calendário
}

const WEEKDAY_OPTIONS = [
  { dow: 1, short: 'Seg', full: 'Segunda-feira', code: 'SEG' },
  { dow: 2, short: 'Ter', full: 'Terça-feira', code: 'TER' },
  { dow: 3, short: 'Qua', full: 'Quarta-feira', code: 'QUA' },
  { dow: 4, short: 'Qui', full: 'Quinta-feira', code: 'QUI' },
  { dow: 5, short: 'Sex', full: 'Sexta-feira', code: 'SEX' },
  { dow: 6, short: 'Sáb', full: 'Sábado', code: 'SÁB' },
  { dow: 0, short: 'Dom', full: 'Domingo', code: 'DOM' },
];

const CALENDAR_MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

export function getCleanObsDisplay(rawObs?: string | null): string {
  if (!rawObs) return '';
  if (rawObs.includes(SCHED_SEPARATOR)) {
    return rawObs.split(SCHED_SEPARATOR)[0].trim();
  }
  return rawObs.trim();
}

export function getMonthDatesForWeekday(year: number, monthIndex: number, dow: number): string[] {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const result: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, monthIndex, d);
    if (dt.getDay() === dow) {
      result.push(`${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
  }
  return result;
}

export function buildScheduleSummaryLabel(config: MessageScheduleConfig, fallbackNote = ''): string {
  const sortedDates = [...(config.dates || [])].sort();
  if (sortedDates.length === 0) return fallbackNote.trim();

  // Identifica se todas as ocorrências de algum dia da semana do mês principal estão marcadas
  const firstDateParts = sortedDates[0].split('-').map(Number);
  const refYear = firstDateParts[0] || new Date().getFullYear();
  const refMonth = (firstDateParts[1] || (new Date().getMonth() + 1)) - 1;

  const matchedWeekdays: string[] = [];
  const coveredByFullWeekday = new Set<string>();

  for (const w of WEEKDAY_OPTIONS) {
    const allDatesOfW = getMonthDatesForWeekday(refYear, refMonth, w.dow);
    if (allDatesOfW.length > 0 && allDatesOfW.every(d => sortedDates.includes(d))) {
      matchedWeekdays.push(w.code);
      allDatesOfW.forEach(d => coveredByFullWeekday.add(d));
    }
  }

  const extraDates = sortedDates.filter(d => !coveredByFullWeekday.has(d));
  const extraFormatted = extraDates.slice(0, 3).map(d => {
    const [, m, day] = d.split('-');
    return `${day}/${m}`;
  });
  if (extraDates.length > 3) {
    extraFormatted.push(`+${extraDates.length - 3}`);
  }

  const parts = [...matchedWeekdays, ...extraFormatted];
  const summaryCore = parts.length > 0 ? parts.join(', ') : `${sortedDates.length} dia(s)`;

  return config.mode === 'mute' ? `NÃO TOCA: ${summaryCore}` : `TOCA: ${summaryCore}`;
}

export function parseMessageSchedule(
  rawObs?: string | null,
  referenceDateStr?: string
): { displayLabel: string; config: MessageScheduleConfig; hasLegacyRule: boolean; legacyWeekdays: number[] } {
  const raw = rawObs || '';
  if (raw.includes(SCHED_SEPARATOR)) {
    const [labelPart, jsonPart] = raw.split(SCHED_SEPARATOR);
    try {
      const parsed = JSON.parse(jsonPart);
      return {
        displayLabel: (labelPart || '').trim(),
        config: {
          mode: parsed?.mode === 'only' ? 'only' : 'mute',
          dates: Array.isArray(parsed?.dates) ? parsed.dates : []
        },
        hasLegacyRule: false,
        legacyWeekdays: []
      };
    } catch {}
  }

  const clean = raw.trim();
  const upper = clean.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Suporte automático a textos já existentes como "QUINTA", "TERÇA|QUINTA", "SEG Á SÁB"
  const legacyWeekdays: number[] = [];
  if (upper.includes('SEG A SAB') || upper.includes('SEGUNDA A SABADO')) {
    legacyWeekdays.push(1, 2, 3, 4, 5, 6);
  } else {
    if (upper.includes('DOMINGO') || /\bDOM\b/.test(upper)) legacyWeekdays.push(0);
    if (upper.includes('SEGUNDA') || /\bSEG\b/.test(upper)) legacyWeekdays.push(1);
    if (upper.includes('TERCA') || /\bTER\b/.test(upper)) legacyWeekdays.push(2);
    if (upper.includes('QUARTA') || /\bQUA\b/.test(upper)) legacyWeekdays.push(3);
    if (upper.includes('QUINTA') || /\bQUI\b/.test(upper)) legacyWeekdays.push(4);
    if (upper.includes('SEXTA') || /\bSEX\b/.test(upper)) legacyWeekdays.push(5);
    if (upper.includes('SABADO') || /\bSAB\b/.test(upper)) legacyWeekdays.push(6);
  }

  if (legacyWeekdays.length > 0 && referenceDateStr) {
    const [y, m] = referenceDateStr.split('-').map(Number);
    if (y && m) {
      const prefilledDates = legacyWeekdays.flatMap(dow => getMonthDatesForWeekday(y, m - 1, dow));
      return {
        displayLabel: clean,
        config: { mode: 'only', dates: Array.from(new Set(prefilledDates)).sort() },
        hasLegacyRule: true,
        legacyWeekdays
      };
    }
  }

  return {
    displayLabel: clean,
    config: { mode: 'mute', dates: [] },
    hasLegacyRule: legacyWeekdays.length > 0,
    legacyWeekdays
  };
}

export function serializeMessageSchedule(config: MessageScheduleConfig, customDisplayLabel?: string): string {
  const uniqueDates = Array.from(new Set(config.dates || [])).sort();
  if (uniqueDates.length === 0) {
    return (customDisplayLabel || '').trim();
  }
  const cleanConfig: MessageScheduleConfig = {
    mode: config.mode,
    dates: uniqueDates
  };
  const label = buildScheduleSummaryLabel(cleanConfig, customDisplayLabel);
  return `${label}${SCHED_SEPARATOR}${JSON.stringify(cleanConfig)}`;
}

export function isMessageScheduledForDate(
  item: MensagemItem,
  dateStr: string
): { shouldRing: boolean; isMutedExplicitly: boolean; badgeLabel: string } {
  const parsed = parseMessageSchedule(item.obs, dateStr);
  const { config, hasLegacyRule, legacyWeekdays, displayLabel } = parsed;

  if (config.dates.length > 0) {
    const isHit = config.dates.includes(dateStr);
    if (config.mode === 'mute') {
      return {
        shouldRing: !isHit,
        isMutedExplicitly: isHit,
        badgeLabel: displayLabel || buildScheduleSummaryLabel(config)
      };
    } else {
      return {
        shouldRing: isHit,
        isMutedExplicitly: !isHit,
        badgeLabel: displayLabel || buildScheduleSummaryLabel(config)
      };
    }
  }

  if (hasLegacyRule && legacyWeekdays.length > 0) {
    const dt = new Date(dateStr + 'T12:00:00');
    const dow = dt.getDay();
    const shouldRing = legacyWeekdays.includes(dow);
    return {
      shouldRing,
      isMutedExplicitly: !shouldRing,
      badgeLabel: displayLabel
    };
  }

  return {
    shouldRing: true,
    isMutedExplicitly: false,
    badgeLabel: displayLabel
  };
}

// =========================================================================
// COMPONENTE: CALENDÁRIO INTERATIVO E SELETOR DE DIAS DA SEMANA (SUSPENSO OU INLINE)
// =========================================================================
interface MessageDaysCalendarPickerProps {
  rawObs: string;
  referenceDate: string;
  onChange: (newSerializedObs: string) => void;
  onClose?: () => void;
  compact?: boolean;
}

function MessageDaysCalendarPicker({
  rawObs,
  referenceDate,
  onChange,
  onClose,
  compact = false
}: MessageDaysCalendarPickerProps) {
  const initialParsed = useMemo(() => parseMessageSchedule(rawObs, referenceDate), [rawObs, referenceDate]);
  const [mode, setMode] = useState<'mute' | 'only'>(initialParsed.config.mode);
  const [selectedDates, setSelectedDates] = useState<string[]>(initialParsed.config.dates);
  const [manualTextNote, setManualTextNote] = useState<string>(() => {
    if (initialParsed.config.dates.length === 0) return initialParsed.displayLabel;
    return '';
  });

  const [viewMonthDate, setViewMonthDate] = useState<Date>(() => {
    const [y, m] = (referenceDate || '').split('-').map(Number);
    if (y && m) return new Date(y, m - 1, 1);
    return new Date();
  });

  const viewYear = viewMonthDate.getFullYear();
  const viewMonth = viewMonthDate.getMonth();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayDow = new Date(viewYear, viewMonth, 1).getDay(); // 0=Dom .. 6=Sáb

  const emitChange = (nextMode: 'mute' | 'only', nextDates: string[], fallbackNote = manualTextNote) => {
    setMode(nextMode);
    setSelectedDates(nextDates);
    const serialized = serializeMessageSchedule({ mode: nextMode, dates: nextDates }, fallbackNote);
    onChange(serialized);
  };

  // Marca ou desmarca todas as ocorrências de um dia da semana (ex: todas as Quartas-feiras do mês vigente)
  const toggleWeekdayInMonth = (dow: number) => {
    const monthDatesForDow = getMonthDatesForWeekday(viewYear, viewMonth, dow);
    const allAlreadySelected = monthDatesForDow.length > 0 && monthDatesForDow.every(d => selectedDates.includes(d));

    let nextDates: string[];
    if (allAlreadySelected) {
      nextDates = selectedDates.filter(d => !monthDatesForDow.includes(d));
    } else {
      nextDates = Array.from(new Set([...selectedDates, ...monthDatesForDow])).sort();
    }
    emitChange(mode, nextDates);
  };

  // Marca ou desmarca um dia específico no calendário
  const toggleSingleDate = (dateStr: string) => {
    const exists = selectedDates.includes(dateStr);
    const nextDates = exists
      ? selectedDates.filter(d => d !== dateStr)
      : [...selectedDates, dateStr].sort();
    emitChange(mode, nextDates);
  };

  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
  const selectedInCurrentViewMonth = selectedDates.filter(d => d.startsWith(monthPrefix));

  return (
    <div className="flex flex-col gap-3 text-xs select-none">
      {/* 1. Escolha do Comportamento: Evitar Tocar vs Tocar Apenas */}
      <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
        <button
          type="button"
          onClick={() => emitChange('mute', selectedDates)}
          className={`py-1.5 px-2 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            mode === 'mute'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
          }`}
          title="A mensagem toca normalmente, EXCETO nos dias marcados abaixo"
        >
          <BellOff className="w-3.5 h-3.5 shrink-0" />
          <span>Evitar Tocar nos Dias</span>
        </button>

        <button
          type="button"
          onClick={() => emitChange('only', selectedDates)}
          className={`py-1.5 px-2 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            mode === 'only'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
          }`}
          title="A mensagem SÓ toca nos dias marcados abaixo"
        >
          <BellRing className="w-3.5 h-3.5 shrink-0" />
          <span>Tocar Só nos Dias</span>
        </button>
      </div>

      {/* 2. Botões Rápidos de Dias da Semana (ex: Quarta-Feira marca todas as quartas do mês vigente) */}
      <div className="bg-slate-50 dark:bg-slate-900/70 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Marcar dia da semana no mês ({CALENDAR_MONTH_NAMES[viewMonth]}):
          </span>
          {selectedDates.length > 0 && (
            <button
              type="button"
              onClick={() => emitChange(mode, [], '')}
              className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
            >
              Limpar ({selectedDates.length})
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1">
          {WEEKDAY_OPTIONS.map(w => {
            const wDates = getMonthDatesForWeekday(viewYear, viewMonth, w.dow);
            const isAllWSelected = wDates.length > 0 && wDates.every(d => selectedDates.includes(d));
            const isSomeWSelected = !isAllWSelected && wDates.some(d => selectedDates.includes(d));

            return (
              <button
                key={w.dow}
                type="button"
                onClick={() => toggleWeekdayInMonth(w.dow)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                  isAllWSelected
                    ? mode === 'mute'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                      : 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                    : isSomeWSelected
                    ? mode === 'mute'
                      ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700'
                      : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                }`}
                title={`Clique para marcar/desmarcar todas as ${w.full}s de ${CALENDAR_MONTH_NAMES[viewMonth]}`}
              >
                <span>{w.full.split('-')[0]}</span>
                {isAllWSelected && <Check className="w-3 h-3 stroke-[3]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Calendário do Mês Vigente para marcar/desmarcar dias específicos */}
      <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
        {/* Navegação do Mês */}
        <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setViewMonthDate(new Date(viewYear, viewMonth - 1, 1))}
            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
            title="Mês anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-extrabold text-xs text-slate-800 dark:text-slate-100 uppercase tracking-wider">
            {CALENDAR_MONTH_NAMES[viewMonth]} {viewYear}
          </span>
          <button
            type="button"
            onClick={() => setViewMonthDate(new Date(viewYear, viewMonth + 1, 1))}
            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
            title="Próximo mês"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Cabeçalho Dom..Sáb (Clicável também para marcar a coluna inteira) */}
        <div className="grid grid-cols-7 gap-1 mb-1 text-center">
          {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((label, dowIdx) => (
            <button
              key={label}
              type="button"
              onClick={() => toggleWeekdayInMonth(dowIdx)}
              className="py-1 text-[10px] font-extrabold uppercase text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
              title={`Marcar/desmarcar todos os dias de ${label} neste mês`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Grade de Dias 1..31 */}
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: firstDayDow }).map((_, idx) => (
            <div key={`empty_${idx}`} className="h-7" />
          ))}

          {Array.from({ length: daysInMonth }).map((_, idx) => {
            const dayNum = idx + 1;
            const dStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
            const isSelected = selectedDates.includes(dStr);
            const isTodayRef = dStr === referenceDate;

            return (
              <button
                key={dStr}
                type="button"
                onClick={() => toggleSingleDate(dStr)}
                className={`h-7 rounded-lg font-bold text-xs flex items-center justify-center transition-all cursor-pointer relative border ${
                  isSelected
                    ? mode === 'mute'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-2xs scale-[1.03]'
                      : 'bg-emerald-600 text-white border-emerald-600 shadow-2xs scale-[1.03]'
                    : isTodayRef
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-400 font-black'
                    : 'bg-slate-50/70 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-transparent hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title={
                  isSelected
                    ? mode === 'mute'
                      ? `Dia ${dayNum}: Alarme silenciado (clique para remover)`
                      : `Dia ${dayNum}: Alarme ativo neste dia (clique para remover)`
                    : `Clique para selecionar o dia ${dayNum}`
                }
              >
                {dayNum}
              </button>
            );
          })}
        </div>

        {/* Resumo inferior do calendário */}
        <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
          <span className="text-slate-500 dark:text-slate-400 font-medium truncate">
            {selectedInCurrentViewMonth.length === 0 ? (
              'Nenhum dia marcado neste mês (Toca todos os dias)'
            ) : mode === 'mute' ? (
              <span className="text-rose-600 dark:text-rose-400 font-bold">
                🔕 Evitando tocar em {selectedInCurrentViewMonth.length} dia(s) deste mês
              </span>
            ) : (
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                🔔 Tocando apenas em {selectedInCurrentViewMonth.length} dia(s) deste mês
              </span>
            )}
          </span>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-[11px] shadow-2xs cursor-pointer shrink-0 ml-2"
            >
              Concluir
            </button>
          )}
        </div>
      </div>

      {/* Caso não haja dias marcados, permite observação livre */}
      {!compact && selectedDates.length === 0 && (
        <div>
          <input
            type="text"
            value={manualTextNote}
            onChange={e => {
              setManualTextNote(e.target.value);
              onChange(e.target.value);
            }}
            placeholder="Ou digite uma observação livre (opcional)..."
            className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
          />
        </div>
      )}
    </div>
  );
}

function parseStoredImages(raw?: string | null, raw2?: string | null): { img1: string; img2: string } {
  if (!raw) return { img1: '', img2: (raw2 || '').trim() };
  if (raw.includes(IMG2_SEPARATOR)) {
    const [first, second] = raw.split(IMG2_SEPARATOR);
    return {
      img1: (first || '').trim(),
      img2: (second || raw2 || '').trim(),
    };
  }
  return {
    img1: raw.trim(),
    img2: (raw2 || '').trim(),
  };
}

function serializeStoredImages(img1?: string | null, img2?: string | null): string {
  const clean1 = (img1 || '').trim();
  const clean2 = (img2 || '').trim();
  if (clean1 && clean2) return `${clean1}${IMG2_SEPARATOR}${clean2}`;
  if (clean1) return clean1;
  if (clean2) return clean2;
  return '';
}

async function imageUrlToPngBlob(imageUrl: string): Promise<Blob | null> {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('data:image/png')) {
    const res = await fetch(imageUrl);
    return await res.blob();
  }
  try {
    const res = await fetch(imageUrl, { mode: 'cors' });
    const blob = await res.blob();
    if (blob.type === 'image/png') {
      return blob;
    }
  } catch {
    // Segue para conversão via Canvas
  }
  return await new Promise<Blob | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0);
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

export default function MensagensPage() {
  const queryClient = useQueryClient();

  // Data Selecionada (Padrão: Hoje no fuso horário LOCAL de Brasília, não UTC)
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateStr());
  const lastTrackedTodayRef = useRef<string>(getLocalDateStr());

  // Virada automática da meia-noite caso a aba fique aberta de um dia para o outro
  useEffect(() => {
    const checkDayRollover = () => {
      const currentLocalToday = getLocalDateStr();
      if (currentLocalToday !== lastTrackedTodayRef.current) {
        const previousToday = lastTrackedTodayRef.current;
        lastTrackedTodayRef.current = currentLocalToday;
        setSelectedDate(prev => (prev === previousToday ? currentLocalToday : prev));
      }
    };
    const timer = setInterval(checkDayRollover, 30000);
    return () => clearInterval(timer);
  }, []);

  // Bases restritas estritamente para: Sumarezinho, Recreio, Aldeota (persistida)
  const bases = useMemo(() => ['Sumarezinho', 'Recreio', 'Aldeota'], []);
  const [selectedBase, setSelectedBase] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(SELECTED_BASE_STORAGE_KEY);
      if (saved && ['Sumarezinho', 'Recreio', 'Aldeota'].includes(saved)) {
        return saved;
      }
    }
    return 'Sumarezinho';
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && selectedBase) {
      localStorage.setItem(SELECTED_BASE_STORAGE_KEY, selectedBase);
    }
  }, [selectedBase]);

  const [shareFeedbackMsg, setShareFeedbackMsg] = useState<string>('');
  const [isGeneratingImage, setIsGeneratingImage] = useState<boolean>(false);

  // Arraste e Reordenação de Mensagens (Drag & Drop) + Ordenação por Horário
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [horarioSort, setHorarioSort] = useState<'none' | 'asc' | 'desc'>('none');

  // Modal de Detalhe e Envio do Comunicado (Imagem centralizada + Texto + Copiar)
  const [selectedItemForDetail, setSelectedItemForDetail] = useState<MensagemItem | null>(null);
  const [detailText, setDetailText] = useState<string>('');
  const [detailImage, setDetailImage] = useState<string>('');
  const [detailImage2, setDetailImage2] = useState<string>('');
  const [isUploadingDetailImage, setIsUploadingDetailImage] = useState<boolean>(false);
  const [isUploadingDetailImage2, setIsUploadingDetailImage2] = useState<boolean>(false);
  const [isSavingDetail, setIsSavingDetail] = useState<boolean>(false);
  const [isCopiedText, setIsCopiedText] = useState<boolean>(false);
  const [isCopiedImage, setIsCopiedImage] = useState<boolean>(false);
  const [isCopiedImage2, setIsCopiedImage2] = useState<boolean>(false);
  const [isCopiedAll, setIsCopiedAll] = useState<boolean>(false);
  // Controle de etapa sequencial do botão Copiar para mensagens com 2 imagens (1 = Img 1 + Texto, 2 = Img 2 Solo)
  const [copyStepByItem, setCopyStepByItem] = useState<Record<string, 1 | 2>>({});
  const [isExtensionModalOpen, setIsExtensionModalOpen] = useState<boolean>(false);
  const [isDesktopModalOpen, setIsDesktopModalOpen] = useState<boolean>(false);
  const {
    isDesktopApp,
    needsUpdate: needsDesktopUpdate,
    latestVersion: latestDesktopVersion,
    releaseTitle: desktopReleaseTitle,
    releaseSummary: desktopReleaseSummary,
    mounted: desktopMounted
  } = useDesktopAppStatus();

  // Sistema de Alarme no Horário de Envio
  const [activeAlarmItem, setActiveAlarmItem] = useState<{
    item: MensagemItem;
    alarmKey: string;
  } | null>(null);
  const [isAlarmSoundEnabled, setIsAlarmSoundEnabled] = useState<boolean>(true);

  // Alarmes dispensados (persistidos em localStorage para nunca voltarem a tocar caso feche o app)
  const [dismissedAlarms, setDismissedAlarms] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = localStorage.getItem(DISMISSED_ALARMS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null ? parsed : {};
    } catch {
      return {};
    }
  });

  // Alarmes adiados (persistidos com timestamp de término do adiamento)
  const [snoozedAlarms, setSnoozedAlarms] = useState<Record<string, number>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = localStorage.getItem(SNOOZED_ALARMS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      const now = Date.now();
      const valid: Record<string, number> = {};
      Object.entries(parsed).forEach(([k, ts]) => {
        if (typeof ts === 'number' && ts > now) {
          valid[k] = ts;
        }
      });
      return valid;
    } catch {
      return {};
    }
  });

  const alarmAudioLoopRef = useRef<any>(null);

  // Modal de Adicionar / Editar Mensagem
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MensagemItem | null>(null);
  const [formMensagem, setFormMensagem] = useState('');
  const [formHorario, setFormHorario] = useState('08:00');
  const [formTipo, setFormTipo] = useState('GRUPO');
  const [formUltimoCheck, setFormUltimoCheck] = useState('');
  const [formObs, setFormObs] = useState('');
  const [formImagemUrl, setFormImagemUrl] = useState('');
  const [formImagemUrl2, setFormImagemUrl2] = useState('');
  const [formTextoCompleto, setFormTextoCompleto] = useState('');
  const [isUploadingFormImage1, setIsUploadingFormImage1] = useState(false);
  const [isUploadingFormImage2, setIsUploadingFormImage2] = useState(false);
  const [dragOverSlot, setDragOverSlot] = useState<'form1' | 'form2' | 'detail1' | 'detail2' | null>(null);

  // Calendário Suspenso de Dias por Mensagem (Direto na Tabela)
  const [calendarPopover, setCalendarPopover] = useState<{
    item: MensagemItem;
    top: number;
    left: number;
  } | null>(null);
  const calendarPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!calendarPopover) return;
    const handleOutside = (e: MouseEvent) => {
      if (calendarPopoverRef.current && !calendarPopoverRef.current.contains(e.target as Node)) {
        setCalendarPopover(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCalendarPopover(null);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [calendarPopover]);

  // Usuário Logado
  const { data: currentUser, isLoading: isLoadingUser } = useQuery({
    queryKey: ['current_user'],
    queryFn: () => getFastUser(),
    staleTime: 5 * 60 * 1000
  });

  // Verificação de permissão e cargo do usuário logado
  const { data: userAccessInfo, isLoading: isLoadingAccess } = useQuery({
    queryKey: ['user_operacional_access_v2', currentUser?.id],
    queryFn: async () => {
      if (!currentUser?.id) return { hasAccess: false, role: 'user' };
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', currentUser.id)
        .maybeSingle();

      const role = (profile?.role || 'user').toLowerCase().trim();
      if (role === 'admin' || role === 'administrador') {
        return { hasAccess: true, role };
      }

      const { data: memberWorkspaces } = await supabase
        .from('workspace_members')
        .select('workspaces(name)')
        .eq('user_id', currentUser.id);

      const hasOperac = memberWorkspaces?.some((item: any) => {
        const name = item.workspaces?.name || '';
        const norm = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return norm.includes('operac');
      });

      return { hasAccess: Boolean(hasOperac), role };
    },
    enabled: !!currentUser?.id,
    staleTime: 5 * 60 * 1000
  });

  const isAtreladoOperacional = userAccessInfo?.hasAccess;
  const isLeaderOrAdmin = useMemo(() => {
    const r = (userAccessInfo?.role || '').toLowerCase();
    return r === 'admin' || r === 'administrador' || r === 'leader' || r === 'lider' || r === 'líder';
  }, [userAccessInfo]);

  // Nome do Colaborador Ativo (quem está logado)
  const currentUserName = useMemo(() => {
    if (!currentUser) return 'Operador';
    const emailName = currentUser.email?.split('@')[0] || 'Operador';
    return emailName
      .split(/[._-]/)
      .map(part => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }, [currentUser]);

  // =========================================================================
  // GESTÃO DINÂMICA DE MENSAGENS (TEMPLATES POR BASE SALVOS NO SUPABASE)
  // =========================================================================
  const { data: dbTemplates, refetch: refetchTemplates } = useQuery({
    queryKey: ['mensagens_templates', selectedBase],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('mensagens_checklist')
        .select('*')
        .eq('data', '1970-01-01')
        .eq('base', selectedBase);

      if (error) {
        console.error('[Mensagens] Erro ao buscar templates customizados:', error);
        return [];
      }
      return data || [];
    },
    staleTime: 30 * 1000
  });

  // Lista efetiva de mensagens (Personalizadas do Supabase ou Padrão do JSON, ordenadas pela ordem personalizada ou filtro de horário)
  const mensagensList: MensagemItem[] = useMemo(() => {
    let baseList: MensagemItem[] = [];
    if (dbTemplates && dbTemplates.length > 0) {
      const list: MensagemItem[] = dbTemplates.map((row, idx) => {
        const orderNum = row.resp_tarde !== null && row.resp_tarde !== undefined && row.resp_tarde !== '' && !isNaN(Number(row.resp_tarde))
          ? Number(row.resp_tarde)
          : idx;
        const { img1, img2 } = parseStoredImages(row.resp_manha, row.apoio_manha);
        return {
          id: row.msg_id,
          ultimo_check: row.supervisor || '',
          tipo: row.enviado_por || 'GRUPO',
          mensagem: row.analista || '',
          horario: row.horario_envio || '',
          obs: row.assistente || '',
          imagem_url: img1,
          imagem_url_2: img2,
          texto_completo: row.resp_inter || row.analista || '',
          ordem: orderNum
        };
      });
      baseList = list.sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
    } else {
      const map = mensagensConfig.mensagens_por_base as Record<string, MensagemItem[]>;
      const defaultList = map[selectedBase] || [];
      baseList = defaultList.map((m, idx) => ({
        ...m,
        imagem_url: '',
        imagem_url_2: '',
        texto_completo: m.mensagem,
        ordem: idx
      }));
    }

    if (horarioSort === 'none') {
      return baseList;
    }

    const toMinutes = (raw?: string): number | null => {
      const norm = normalizeTime(raw);
      if (!norm) return null;
      const [hh, mm] = norm.split(':').map(Number);
      if (isNaN(hh) || isNaN(mm)) return null;
      return hh * 60 + mm;
    };

    return [...baseList].sort((a, b) => {
      const minA = toMinutes(a.horario);
      const minB = toMinutes(b.horario);
      if (minA === null && minB === null) return (a.ordem ?? 0) - (b.ordem ?? 0);
      if (minA === null) return 1; // Sem horário válido fica sempre no final
      if (minB === null) return -1;
      if (minA === minB) return (a.ordem ?? 0) - (b.ordem ?? 0);
      return horarioSort === 'asc' ? minA - minB : minB - minA;
    });
  }, [selectedBase, dbTemplates, horarioSort]);

  // Busca o estado do checklist no Supabase para a data e base atuais
  const { data: checklistRows, isLoading, refetch } = useQuery({
    queryKey: ['mensagens_checklist', selectedDate, selectedBase],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('mensagens_checklist')
        .select('*')
        .eq('data', selectedDate)
        .eq('base', selectedBase);

      if (error) {
        console.error('[Mensagens] Erro ao buscar checklist:', error);
        return [];
      }
      return data || [];
    },
    staleTime: 10 * 1000
  });

  // Realtime: Escuta alterações na tabela
  useEffect(() => {
    const channel = supabase
      .channel(`mensagens-realtime-${selectedDate}-${selectedBase}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'mensagens_checklist',
          filter: `base=eq.${selectedBase}`
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['mensagens_checklist', selectedDate, selectedBase] });
          queryClient.invalidateQueries({ queryKey: ['mensagens_templates', selectedBase] });
          queryClient.invalidateQueries({ queryKey: ['mensagens_equipe_global', selectedDate] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedDate, selectedBase, queryClient]);

  // Mapeia os checks por msg_id
  const checksMap = useMemo(() => {
    const map: Record<string, { checked: boolean; horario_envio: string; enviado_por: string }> = {};
    checklistRows?.forEach(row => {
      if (row.msg_id !== '__equipe__') {
        map[row.msg_id] = {
          checked: Boolean(row.checked),
          horario_envio: row.horario_envio || '',
          enviado_por: row.enviado_por || ''
        };
      }
    });
    return map;
  }, [checklistRows]);

  // Busca equipe compartilhada entre todas as bases no mesmo dia (para que todas as regiões tenham a mesma equipe)
  const { data: allBasesEquipeRows } = useQuery({
    queryKey: ['mensagens_equipe_global', selectedDate],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('mensagens_checklist')
        .select('*')
        .eq('data', selectedDate)
        .eq('msg_id', '__equipe__');
      if (error) return [];
      return data || [];
    },
    staleTime: 10 * 1000
  });

  // Busca informações do workspace operacional / setor visualizado no momento
  const { data: sectorWorkspace } = useQuery({
    queryKey: ['mensagens_sector_workspace'],
    queryFn: async () => {
      let activeWsId: string | null = null;
      if (typeof window !== 'undefined') {
        activeWsId = localStorage.getItem('monday_active_workspace');
      }

      const { data: workspaces } = await supabase
        .from('workspaces')
        .select('id, name');

      if (!workspaces || workspaces.length === 0) return null;

      // Se o workspace ativo salvo no localStorage for operacional, usa ele
      if (activeWsId) {
        const found = workspaces.find(w => w.id === activeWsId);
        if (found) {
          const norm = (found.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (norm.includes('operac')) return found;
        }
      }

      // Fallback padrão: localiza o Setor de Operações (pois o envio de mensagens é exclusivo dele)
      const opWs = workspaces.find(w => {
        const norm = (w.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return norm.includes('operac');
      });

      return opWs || workspaces[0];
    },
    staleTime: 10 * 60 * 1000
  });

  const sectorName = sectorWorkspace?.name || 'Setor de Operações';

  // Busca lista de perfis do sistema ESTRITAMENTE do setor operacional (filtrados por workspace_members)
  const { data: allProfiles = [] } = useQuery({
    queryKey: ['profiles_setor_operacional', sectorWorkspace?.id],
    queryFn: async () => {
      if (!sectorWorkspace?.id) return [];

      // 1. Busca os IDs dos membros vinculados a este setor
      const { data: members, error: membersError } = await supabase
        .from('workspace_members')
        .select('user_id')
        .eq('workspace_id', sectorWorkspace.id);

      if (membersError) {
        console.error('[Mensagens] Erro ao buscar membros do setor:', membersError);
        return [];
      }

      const memberIds = new Set((members || []).map(m => m.user_id));

      // 2. Busca os perfis
      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id, email, avatar_url, role')
        .order('email');

      if (profilesError) return [];

      // 3. Filtra estritamente apenas os colaboradores que pertencem ao setor operacional
      // e remove a conta de administrador pura do Ruan para evitar confusão com a de líder
      return (profiles || []).filter(p => {
        if (!memberIds.has(p.id)) return false;
        if (p.email === 'ruan.dalsom@crexpresstransportessp.com.br') return false;
        return true;
      });
    },
    enabled: !!sectorWorkspace?.id,
    staleTime: 5 * 60 * 1000
  });

  // Dados da Equipe da Base (com suporte a equipe individual por região e fallback diário)
  const equipeData = useMemo(() => {
    // 1. Tenta pegar a equipe específica da base selecionada
    const baseSpecificRow = checklistRows?.find(r => r.msg_id === '__equipe__' && r.base === selectedBase) 
      || allBasesEquipeRows?.find(r => r.msg_id === '__equipe__' && r.base === selectedBase);
    
    // 2. Se a base ainda não foi configurada individualmente, pega qualquer configuração de equipe do dia
    const fallbackRow = checklistRows?.find(r => r.msg_id === '__equipe__') 
      || allBasesEquipeRows?.find(r => r.msg_id === '__equipe__');

    const equipeRow = baseSpecificRow || fallbackRow;

    return {
      supervisor: equipeRow?.supervisor || 'Kelly Bezerra',
      analista: equipeRow?.analista || 'Raquel Nunes',
      assistente: equipeRow?.assistente || 'Athalya Shatner',
      resp_manha: equipeRow?.resp_manha || 'Manhã',
      resp_inter: equipeRow?.resp_inter || 'Fabiano de Jesus',
      resp_tarde: equipeRow?.resp_tarde || 'Gabriel Santos',
      apoio_manha: equipeRow?.apoio_manha || 'Matheus Santos',
      apoio_inter: equipeRow?.apoio_inter || 'Carolyni Carvalho',
      apoio_tarde: equipeRow?.apoio_tarde || 'Fabiola Pereira',
    };
  }, [checklistRows, allBasesEquipeRows, selectedBase]);

  // Verifica com precisão se o colaborador conectado está de fato escalado na equipe da região selecionada
  const isCurrentUserInEquipe = useMemo(() => {
    return isUserInEquipe(currentUser, equipeData);
  }, [currentUser, equipeData]);

  // Alterna o status do Checkbox (Registra o usuário conectado que está marcando)
  const handleToggleCheck = async (msgId: string) => {
    const current = checksMap[msgId];
    const willCheck = !current?.checked;
    const nowTime = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    if (willCheck) {
      dismissAlarm(undefined, msgId);
    } else {
      undismissAlarm(msgId);
    }

    // Atualização otimista com o usuário logado
    queryClient.setQueryData(['mensagens_checklist', selectedDate, selectedBase], (old: any[] = []) => {
      const filtered = old.filter(r => r.msg_id !== msgId);
      return [
        ...filtered,
        {
          data: selectedDate,
          base: selectedBase,
          msg_id: msgId,
          checked: willCheck,
          horario_envio: willCheck ? nowTime : '',
          enviado_por: willCheck ? currentUserName : '',
          updated_at: new Date().toISOString()
        }
      ];
    });

    const payload = {
      data: selectedDate,
      base: selectedBase,
      msg_id: msgId,
      checked: willCheck,
      horario_envio: willCheck ? nowTime : '',
      enviado_por: willCheck ? currentUserName : '',
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from('mensagens_checklist')
      .upsert(payload, { onConflict: 'data,base,msg_id' });

    if (error) {
      console.error('[Mensagens] Erro ao salvar check:', error);
      refetch();
    }
  };

  // Salva alteração de um campo da Equipe para a região/base selecionada
  const handleEquipeChange = async (field: string, value: string) => {
    const newEquipe = {
      ...equipeData,
      [field]: value
    };

    const payload = {
      data: selectedDate,
      base: selectedBase,
      msg_id: '__equipe__',
      checked: false,
      supervisor: newEquipe.supervisor,
      analista: newEquipe.analista,
      assistente: newEquipe.assistente,
      resp_manha: newEquipe.resp_manha,
      resp_inter: newEquipe.resp_inter,
      resp_tarde: newEquipe.resp_tarde,
      apoio_manha: newEquipe.apoio_manha,
      apoio_inter: newEquipe.apoio_inter,
      apoio_tarde: newEquipe.apoio_tarde,
      updated_at: new Date().toISOString()
    };

    // Atualização otimista para a base selecionada no React Query
    queryClient.setQueryData(['mensagens_checklist', selectedDate, selectedBase], (old: any[] = []) => {
      const filtered = old.filter(r => r.msg_id !== '__equipe__');
      return [...filtered, payload];
    });

    queryClient.setQueryData(['mensagens_equipe_global', selectedDate], (old: any[] = []) => {
      const filtered = old.filter(r => !(r.msg_id === '__equipe__' && r.base === selectedBase));
      return [...filtered, payload];
    });

    const { error } = await supabase
      .from('mensagens_checklist')
      .upsert([payload], { onConflict: 'data,base,msg_id' });

    if (error) {
      console.error('[Mensagens] Erro ao atualizar equipe:', error);
      refetch();
    }
  };

  // Replicar a equipe atual da base para todas as outras regiões (Sumarezinho, Recreio, Aldeota)
  const handleReplicateEquipeToAllBases = async () => {
    const payloads = bases.map(b => ({
      data: selectedDate,
      base: b,
      msg_id: '__equipe__',
      checked: false,
      supervisor: equipeData.supervisor,
      analista: equipeData.analista,
      assistente: equipeData.assistente,
      resp_manha: equipeData.resp_manha,
      resp_inter: equipeData.resp_inter,
      resp_tarde: equipeData.resp_tarde,
      apoio_manha: equipeData.apoio_manha,
      apoio_inter: equipeData.apoio_inter,
      apoio_tarde: equipeData.apoio_tarde,
      updated_at: new Date().toISOString()
    }));

    bases.forEach(b => {
      queryClient.setQueryData(['mensagens_checklist', selectedDate, b], (old: any[] = []) => {
        const filtered = old.filter(r => r.msg_id !== '__equipe__');
        const bPayload = payloads.find(p => p.base === b) || payloads[0];
        return [...filtered, bPayload];
      });
    });

    queryClient.setQueryData(['mensagens_equipe_global', selectedDate], payloads);

    const { error } = await supabase
      .from('mensagens_checklist')
      .upsert(payloads, { onConflict: 'data,base,msg_id' });

    if (error) {
      alert('Erro ao replicar equipe: ' + error.message);
    } else {
      setShareFeedbackMsg(`Equipe de ${selectedBase} replicada com sucesso para todas as bases!`);
      setTimeout(() => setShareFeedbackMsg(''), 4000);
    }
  };

  // Abre modal para adicionar nova mensagem
  const openAddModal = () => {
    setEditingItem(null);
    setFormMensagem('');
    setFormHorario('08:00');
    setFormTipo('GRUPO');
    setFormUltimoCheck('');
    setFormObs('');
    setFormImagemUrl('');
    setFormImagemUrl2('');
    setFormTextoCompleto('');
    setIsModalOpen(true);
  };

  // Abre modal para editar mensagem existente
  const openEditModal = (item: MensagemItem) => {
    setEditingItem(item);
    setFormMensagem(item.mensagem);
    setFormHorario(item.horario);
    setFormTipo(item.tipo);
    const verif = parseVerificationInfo(item.ultimo_check, selectedDate);
    setFormUltimoCheck(verif.isoDate ? `VERIF:${verif.isoDate}` : '');
    setFormObs(item.obs || '');
    setFormImagemUrl(item.imagem_url || '');
    setFormImagemUrl2(item.imagem_url_2 || '');
    setFormTextoCompleto(item.texto_completo || item.mensagem);
    setIsModalOpen(true);
  };

  // Marcar / Atualizar "Última Verificação" (Exclusivo para Líderes e Admins)
  const handleLeaderVerifyMessage = async (targetItem: MensagemItem, clearVerification = false) => {
    if (!isLeaderOrAdmin) return;
    const newVerifValue = clearVerification ? '' : `VERIF:${selectedDate}`;

    const isExistingInDb = dbTemplates && dbTemplates.length > 0;
    if (!isExistingInDb) {
      const defaultList = (mensagensConfig.mensagens_por_base as Record<string, MensagemItem[]>)[selectedBase] || [];
      const seedPayloads = defaultList.map((m, idx) => ({
        data: '1970-01-01',
        base: selectedBase,
        msg_id: m.id,
        checked: false,
        supervisor: m.id === targetItem.id ? newVerifValue : (m.ultimo_check || ''),
        enviado_por: m.tipo,
        analista: m.mensagem,
        horario_envio: m.horario,
        assistente: m.obs || '',
        resp_manha: '',
        resp_inter: m.mensagem,
        resp_tarde: String(idx),
        updated_at: new Date().toISOString()
      }));
      await supabase.from('mensagens_checklist').upsert(seedPayloads, { onConflict: 'data,base,msg_id' });
    }

    const payload = {
      data: '1970-01-01',
      base: selectedBase,
      msg_id: targetItem.id,
      checked: false,
      supervisor: newVerifValue,
      enviado_por: targetItem.tipo,
      analista: targetItem.mensagem,
      horario_envio: targetItem.horario,
      assistente: targetItem.obs || '',
      resp_manha: serializeStoredImages(targetItem.imagem_url, targetItem.imagem_url_2),
      resp_inter: targetItem.texto_completo || targetItem.mensagem || '',
      resp_tarde: String(targetItem.ordem ?? 0),
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from('mensagens_checklist')
      .upsert(payload, { onConflict: 'data,base,msg_id' });

    if (!error) {
      refetchTemplates();
      setShareFeedbackMsg(
        clearVerification
          ? `Verificação de "${targetItem.mensagem}" limpa.`
          : `Mensagem "${targetItem.mensagem}" verificada hoje (${selectedDate.split('-').slice(1).reverse().join('/')})!`
      );
      setTimeout(() => setShareFeedbackMsg(''), 3000);
    }
  };

  // Abre modal de detalhe do comunicado (com imagem centralizada no topo e campo de texto)
  const openDetailModal = (item: MensagemItem) => {
    setSelectedItemForDetail(item);
    setDetailText(item.texto_completo || item.mensagem || '');
    setDetailImage(item.imagem_url || '');
    setDetailImage2(item.imagem_url_2 || '');
    setIsCopiedText(false);
    setIsCopiedImage(false);
    setIsCopiedImage2(false);
  };

  // Escuta evento de Colar (Ctrl+V) de imagem quando o modal de detalhe estiver aberto
  useEffect(() => {
    if (!selectedItemForDetail) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            // Se a 1ª imagem já estiver preenchida e a 2ª estiver vazia, cola automaticamente na 2ª imagem
            const targetSlot: 1 | 2 = detailImage && !detailImage2 ? 2 : 1;
            handleUploadImage(file, targetSlot);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [selectedItemForDetail, detailImage, detailImage2]);

  // Upload de Imagem no Formulário de Criar/Editar Mensagem (Drag & Drop, Colar ou Clique)
  const handleUploadFormImage = async (file: File, slot: 1 | 2 = 1) => {
    if (!file.type.startsWith('image/')) {
      alert('Por favor, arraste ou selecione apenas arquivos de imagem (PNG, JPG, WEBP, GIF).');
      return;
    }
    try {
      if (slot === 2) setIsUploadingFormImage2(true);
      else setIsUploadingFormImage1(true);

      const fileExt = file.name.split('.').pop() || 'png';
      const cleanFileName = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;
      const filePath = `mensagens/${cleanFileName}`;
      const { error: upErr } = await supabase.storage.from('attachments').upload(filePath, file, { upsert: true });

      if (!upErr) {
        const { data: { publicUrl } } = supabase.storage.from('attachments').getPublicUrl(filePath);
        if (slot === 2) setFormImagemUrl2(publicUrl);
        else setFormImagemUrl(publicUrl);
      } else {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const dataUrl = ev.target?.result as string;
          if (slot === 2) setFormImagemUrl2(dataUrl);
          else setFormImagemUrl(dataUrl);
        };
        reader.readAsDataURL(file);
      }
    } catch (err: any) {
      alert('Erro no envio da imagem: ' + (err?.message || 'Falha ao carregar imagem'));
    } finally {
      if (slot === 2) setIsUploadingFormImage2(false);
      else setIsUploadingFormImage1(false);
    }
  };

  // Escuta evento de Colar (Ctrl+V) de imagem quando o modal de Criar/Editar Mensagem estiver aberto
  useEffect(() => {
    if (!isModalOpen) return;
    const handleFormPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            const targetSlot: 1 | 2 = formImagemUrl && !formImagemUrl2 ? 2 : 1;
            handleUploadFormImage(file, targetSlot);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handleFormPaste);
    return () => window.removeEventListener('paste', handleFormPaste);
  }, [isModalOpen, formImagemUrl, formImagemUrl2]);

  // Extrai arquivo de imagem arrastado via Drag & Drop
  const extractDroppedImageFile = (e: React.DragEvent): File | null => {
    const files = Array.from(e.dataTransfer?.files || []);
    const imgFile = files.find(f => f.type.startsWith('image/'));
    if (imgFile) return imgFile;

    const items = Array.from(e.dataTransfer?.items || []);
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) return f;
      }
    }
    return null;
  };

  // Upload de Imagem (Supabase Storage 'attachments' com fallback para Data URL)
  const handleUploadImage = async (file: File, slot: 1 | 2 = 1) => {
    try {
      if (slot === 2) setIsUploadingDetailImage2(true);
      else setIsUploadingDetailImage(true);

      const fileExt = file.name.split('.').pop() || 'png';
      const cleanFileName = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;
      const filePath = `mensagens/${cleanFileName}`;

      const { error: uploadError } = await supabase.storage
        .from('attachments')
        .upload(filePath, file, { upsert: true });

      if (uploadError) {
        console.warn('[Mensagens] Falha no storage, aplicando fallback local:', uploadError);
        // Fallback: Converte para Data URL Base64 para não travar o usuário
        const reader = new FileReader();
        reader.onload = (e) => {
          const dataUrl = e.target?.result as string;
          if (slot === 2) setDetailImage2(dataUrl);
          else setDetailImage(dataUrl);
          setShareFeedbackMsg(slot === 2 ? '2ª Imagem carregada!' : 'Imagem carregada!');
          setTimeout(() => setShareFeedbackMsg(''), 3000);
        };
        reader.readAsDataURL(file);
        return;
      }

      const { data: { publicUrl } } = supabase.storage
        .from('attachments')
        .getPublicUrl(filePath);

      if (slot === 2) setDetailImage2(publicUrl);
      else setDetailImage(publicUrl);
      setShareFeedbackMsg(slot === 2 ? '2ª Imagem enviada e anexada com sucesso!' : 'Imagem enviada e anexada com sucesso!');
      setTimeout(() => setShareFeedbackMsg(''), 3000);
    } catch (err: any) {
      alert('Erro no envio da imagem: ' + err.message);
    } finally {
      if (slot === 2) setIsUploadingDetailImage2(false);
      else setIsUploadingDetailImage(false);
    }
  };

  // Copiar Texto para Área de Transferência
  const handleCopyTextToClipboard = async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setIsCopiedText(true);
      setShareFeedbackMsg('Texto copiado com sucesso!');
      setTimeout(() => setIsCopiedText(false), 2500);
      setTimeout(() => setShareFeedbackMsg(''), 3000);
    } catch (err) {
      console.error('Erro ao copiar texto:', err);
    }
  };

  // Copiar Imagem SOLO (Sem legenda/texto) — Limpa qualquer legenda pendente no App Desktop e na Extensão
  const handleCopySoloImageToClipboard = async (imageUrl: string, customFeedback?: string) => {
    if (!imageUrl) return;
    try {
      setIsCopiedImage2(true);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crtask-copy-whatsapp', { detail: { text: '' } }));
      }
      // Escreve texto em branco (espaço) para que o CRTaskDesktop.exe execute ClearPendingBundle()
      // e não cole o texto da 1ª imagem junto com a 2ª imagem solo.
      try {
        await navigator.clipboard.writeText(' ');
        await new Promise((r) => setTimeout(r, 95));
      } catch {}

      const pngBlob = await imageUrlToPngBlob(imageUrl);
      if (pngBlob) {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': pngBlob })
        ]);
        setShareFeedbackMsg(customFeedback || '2ª Imagem (solo) copiada! Dê Ctrl+V nos grupos do WhatsApp.');
      } else {
        await navigator.clipboard.writeText(imageUrl);
        setShareFeedbackMsg('Link da 2ª imagem copiado!');
      }
      setTimeout(() => setIsCopiedImage2(false), 2500);
      setTimeout(() => setShareFeedbackMsg(''), 4500);
    } catch (err) {
      console.warn('Fallback copiar URL da 2ª imagem:', err);
      await navigator.clipboard.writeText(imageUrl);
      setShareFeedbackMsg('Link da 2ª imagem copiado!');
      setTimeout(() => setIsCopiedImage2(false), 2500);
      setTimeout(() => setShareFeedbackMsg(''), 4000);
    }
  };

  // Copiar Imagem para Área de Transferência (Para colar direto no WhatsApp)
  const handleCopyImageToClipboard = async (imageUrl: string) => {
    if (!imageUrl) return;
    try {
      setIsCopiedImage(true);
      const cleanTxt = (detailText || '').trim();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crtask-copy-whatsapp', { detail: { text: cleanTxt } }));
      }
      if (cleanTxt) {
        try {
          await navigator.clipboard.writeText(cleanTxt);
          await new Promise(r => setTimeout(r, 120));
        } catch {}
      }
      const pngBlob = await imageUrlToPngBlob(imageUrl);
      if (pngBlob) {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': pngBlob })
        ]);
        setShareFeedbackMsg('Imagem copiada para a área de transferência!');
      } else {
        await navigator.clipboard.writeText(imageUrl);
        setShareFeedbackMsg('Link da imagem copiado!');
      }
      setTimeout(() => setIsCopiedImage(false), 2000);
      setTimeout(() => setShareFeedbackMsg(''), 3000);
    } catch (err) {
      console.warn('Fallback copiar URL da imagem:', err);
      await navigator.clipboard.writeText(imageUrl);
      setShareFeedbackMsg('Link da imagem copiado!');
      setTimeout(() => setIsCopiedImage(false), 2000);
      setTimeout(() => setShareFeedbackMsg(''), 3000);
    }
  };

  // Copiar Pacote Completo (1 ou 2 Imagens + Texto JUNTOS em um único clique para colar com 1 único Ctrl+V no WhatsApp)
  const handleCopyAllToClipboard = async (
    imageUrl?: string,
    text?: string,
    imageUrl2?: string,
    customSuccessMsg?: string
  ) => {
    const cleanImg = (imageUrl || '').trim();
    const cleanImg2 = (imageUrl2 || '').trim();
    const cleanTxt = (text || '').trim();

    if (!cleanImg && !cleanImg2 && !cleanTxt) {
      alert('Esta mensagem não possui imagem nem texto para copiar.');
      return;
    }

    try {
      setIsCopiedAll(true);

      // Cenário Especial: Possui 2 Imagens (1ª Imagem + Texto + 2ª Imagem) em 1 único pacote de Clipboard!
      if (cleanImg && cleanImg2) {
        const [pngBlob1, pngBlob2] = await Promise.all([
          imageUrlToPngBlob(cleanImg),
          imageUrlToPngBlob(cleanImg2)
        ]);

        const img2DataUrl = pngBlob2
          ? await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve((reader.result as string) || '');
              reader.onerror = () => resolve('');
              reader.readAsDataURL(pngBlob2);
            })
          : cleanImg2;

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('crtask-copy-whatsapp', {
              detail: { text: cleanTxt, image2: img2DataUrl }
            })
          );
        }

        // 1. Avisa o CRTaskDesktop.exe que o próximo item de imagem é a 2ª imagem (e envia a legenda junto)
        try {
          await navigator.clipboard.writeText(`__CRTASK_IMG2_HEADER__\n${cleanTxt}`);
          await new Promise((r) => setTimeout(r, 115));
        } catch {}

        // 2. Envia a 2ª Imagem (PNG) para o slot secundário do CRTaskDesktop.exe
        if (pngBlob2) {
          try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob2 })]);
            await new Promise((r) => setTimeout(r, 130));
          } catch {}
        }

        // 3. Finaliza deixando a 1ª Imagem + Texto prontos na área de transferência principal
        if (pngBlob1) {
          try {
            const itemData: Record<string, Blob> = { 'image/png': pngBlob1 };
            if (cleanTxt) {
              itemData['text/plain'] = new Blob([cleanTxt], { type: 'text/plain' });
            }
            await navigator.clipboard.write([new ClipboardItem(itemData)]);
          } catch {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob1 })]);
          }
        }

        setShareFeedbackMsg(
          customSuccessMsg ||
            'Pacote completo copiado (1ª Imagem + Texto + 2ª Imagem)! Dê um único Ctrl+V no WhatsApp.'
        );
        setTimeout(() => setIsCopiedAll(false), 2500);
        setTimeout(() => setShareFeedbackMsg(''), 4500);
        return;
      }

      const singleImg = cleanImg || cleanImg2;

      // Cenário 1: Possui 1 Imagem e Texto
      if (singleImg && cleanTxt) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('crtask-copy-whatsapp', { detail: { text: cleanTxt, image2: '' } })
          );
        }
        const pngBlob = await imageUrlToPngBlob(singleImg);

        if (pngBlob) {
          try {
            // 1. Grava primeiro o texto isolado para que fique salvo no Histórico do Windows (Win + V)
            await navigator.clipboard.writeText(cleanTxt);
            await new Promise((r) => setTimeout(r, 120));

            // 2. Escreve imagem (PNG) e texto puro juntos na área de transferência atual (Ctrl + V)
            const clipboardItem = new ClipboardItem({
              'image/png': pngBlob,
              'text/plain': new Blob([cleanTxt], { type: 'text/plain' })
            });
            await navigator.clipboard.write([clipboardItem]);
            setShareFeedbackMsg(
              customSuccessMsg ||
                'Imagem e texto copiados! Dê Ctrl+V no WhatsApp (pode repetir em vários grupos).'
            );
            setTimeout(() => setIsCopiedAll(false), 2500);
            setTimeout(() => setShareFeedbackMsg(''), 4500);
            return;
          } catch (multiErr) {
            console.warn('ClipboardItem combinado falhou no browser, copiando imagem:', multiErr);
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
            setShareFeedbackMsg(customSuccessMsg || 'Imagem copiada para a área de transferência!');
            setTimeout(() => setIsCopiedAll(false), 2500);
            setTimeout(() => setShareFeedbackMsg(''), 4500);
            return;
          }
        }
      }

      // Cenário 2: Apenas 1 Imagem
      if (singleImg && !cleanTxt) {
        await handleCopySoloImageToClipboard(
          singleImg,
          customSuccessMsg || 'Imagem copiada para a área de transferência!'
        );
        setIsCopiedAll(true);
        setTimeout(() => setIsCopiedAll(false), 2500);
        return;
      }

      // Cenário 3: Apenas Texto
      if (cleanTxt && !singleImg) {
        await handleCopyTextToClipboard(cleanTxt);
        setIsCopiedAll(true);
        setTimeout(() => setIsCopiedAll(false), 2500);
        return;
      }
    } catch (err) {
      console.error('Erro ao copiar imagem + texto:', err);
      if (cleanTxt) {
        await navigator.clipboard.writeText(cleanTxt);
        setShareFeedbackMsg('Texto copiado com sucesso!');
      }
    } finally {
      setTimeout(() => setIsCopiedAll(false), 2500);
      setTimeout(() => setShareFeedbackMsg(''), 4500);
    }
  };

  // Copia tudo em 1 único fluxo (1ª Imagem + Texto + 2ª Imagem se houver)
  const handleSequentialCopyItem = async (
    item: MensagemItem,
    overrideImg1?: string,
    overrideImg2?: string,
    overrideText?: string
  ) => {
    const img1 = (overrideImg1 !== undefined ? overrideImg1 : item.imagem_url || '').trim();
    const img2 = (overrideImg2 !== undefined ? overrideImg2 : item.imagem_url_2 || '').trim();
    const txt = (overrideText !== undefined ? overrideText : item.texto_completo || item.mensagem || '').trim();

    const normTime = normalizeTime(item.horario);
    const key = `${selectedDate}_${selectedBase}_${item.id}_${normTime}`;
    const itemMins = parseTimeToMinutes(normTime);
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();

    // Só dispensa o alarme se ele já estiver tocando ou se o horário já tiver chegado
    // (evita silenciar uma mensagem futura caso o operador apenas clique em Copiar antes da hora)
    if (activeAlarmItem?.item.id === item.id || (itemMins !== null && nowMins >= itemMins)) {
      dismissAlarm(key, item.id);
    }

    await handleCopyAllToClipboard(img1, txt, img2);
  };

  // Gerenciamento Sonoro do Alarme
  const startAlarmSound = () => {
    if (!isAlarmSoundEnabled) return;
    playAlarmTune();
    if (alarmAudioLoopRef.current) clearInterval(alarmAudioLoopRef.current);
    alarmAudioLoopRef.current = setInterval(() => {
      playAlarmTune();
    }, 3500);
  };

  const stopAlarmSound = () => {
    if (alarmAudioLoopRef.current) {
      clearInterval(alarmAudioLoopRef.current);
      alarmAudioLoopRef.current = null;
    }
  };

  const dismissAlarm = (alarmKey?: string, itemId?: string) => {
    stopAlarmSound();
    if (alarmKey || itemId) {
      setDismissedAlarms(prev => {
        const next = { ...prev };
        if (alarmKey) next[alarmKey] = true;
        if (itemId) {
          next[`${selectedDate}_${selectedBase}_${itemId}`] = true;
        }
        try {
          if (typeof window !== 'undefined') {
            localStorage.setItem(DISMISSED_ALARMS_STORAGE_KEY, JSON.stringify(next));
          }
        } catch (e) {
          console.error('[Mensagens] Erro ao salvar alarme dispensado:', e);
        }
        return next;
      });
    }
    setActiveAlarmItem(null);
  };

  // Reativa o alarme de uma mensagem caso seja desmarcada ou tenha o horário editado
  const undismissAlarm = (itemId: string) => {
    setDismissedAlarms(prev => {
      const next = { ...prev };
      const prefixBase = `${selectedDate}_${selectedBase}_${itemId}`;
      const prefixGlobal = `${selectedDate}_${itemId}`;
      Object.keys(next).forEach(k => {
        if (k === prefixBase || k.startsWith(`${prefixBase}_`) || k === prefixGlobal) {
          delete next[k];
        }
      });
      try {
        if (typeof window !== 'undefined') {
          localStorage.setItem(DISMISSED_ALARMS_STORAGE_KEY, JSON.stringify(next));
        }
      } catch {}
      return next;
    });
  };

  const snoozeAlarm = (alarmKey: string) => {
    stopAlarmSound();
    setActiveAlarmItem(null);
    setShareFeedbackMsg('Alarme adiado em 5 minutos.');

    const snoozeUntil = Date.now() + 5 * 60 * 1000;
    setSnoozedAlarms(prev => {
      const next = { ...prev, [alarmKey]: snoozeUntil };
      try {
        if (typeof window !== 'undefined') {
          localStorage.setItem(SNOOZED_ALARMS_STORAGE_KEY, JSON.stringify(next));
        }
      } catch (e) {
        console.error('[Mensagens] Erro ao salvar alarme adiado:', e);
      }
      return next;
    });
  };

  const handleCopyAndMarkAlarm = async (item: MensagemItem, alarmKey: string) => {
    dismissAlarm(alarmKey, item.id);
    await handleCopyAllToClipboard(
      item.imagem_url,
      item.texto_completo || item.mensagem,
      item.imagem_url_2
    );
    if (!checksMap[item.id]?.checked) {
      await handleToggleCheck(item.id);
    }
    setShareFeedbackMsg('Comunicado copiado e marcado como enviado!');
  };

  const handleCopyAlarmOnly = async (item: MensagemItem, alarmKey: string) => {
    dismissAlarm(alarmKey, item.id);
    await handleCopyAllToClipboard(
      item.imagem_url,
      item.texto_completo || item.mensagem,
      item.imagem_url_2
    );
    setShareFeedbackMsg('Comunicado copiado para a área de transferência!');
  };

  // Monitoramento contínuo dos horários das mensagens para disparar o alarme
  // (Imune a throttling de abas em 2º plano, suporta múltiplas mensagens no mesmo horário e "Adiar 5 min")
  useEffect(() => {
    const checkSchedule = () => {
      // Regra de Negócio: Se o colaborador conectado NÃO faz parte da equipe escalada nesta base,
      // NENHUM alarme sonoro nem popup modal é acionado (silêncio total para outras bases/equipes)
      if (!isCurrentUserInEquipe) {
        return;
      }

      // Se já existe um popup de alarme aberto na tela, aguarda o operador interagir antes de subir o próximo da fila
      if (activeAlarmItem) {
        return;
      }

      const now = new Date();
      const localTodayStr = getLocalDateStr(now);
      const currentTotalMinutes = now.getHours() * 60 + now.getMinutes();

      // Dispara apenas na data local de hoje
      if (selectedDate !== localTodayStr) return;
      const todayStr = localTodayStr;

      const ALARM_CATCHUP_WINDOW_MINUTES = 10;

      for (const item of mensagensList) {
        if (!item.horario) continue;
        const normItemTime = normalizeTime(item.horario);
        const itemTotalMinutes = parseTimeToMinutes(normItemTime);
        if (!normItemTime || itemTotalMinutes === null) continue;

        // Respeita os dias configurados no calendário da mensagem (evita tocar nos dias silenciados)
        const scheduleStatus = isMessageScheduledForDate(item, todayStr);
        if (!scheduleStatus.shouldRing) {
          continue;
        }

        const isChecked = checksMap[item.id]?.checked;
        if (isChecked) continue;

        const alarmKey = `${todayStr}_${selectedBase}_${item.id}_${normItemTime}`;
        const itemKey = `${todayStr}_${selectedBase}_${item.id}`;

        // 1. Verifica se já foi dispensado (persistido no localStorage para esta base e data)
        if (dismissedAlarms[alarmKey] || dismissedAlarms[itemKey]) {
          continue;
        }

        // 2. Verifica se está em modo "adiado" (snooze) ou se o adiamento acabou de vencer
        const snoozedUntil = snoozedAlarms[alarmKey];
        if (snoozedUntil && Date.now() < snoozedUntil) {
          continue;
        }
        const isSnoozeDue = Boolean(snoozedUntil && Date.now() >= snoozedUntil);

        // 3. Janela de disparo: exatamente no horário OU até 10 min depois (cobre throttling em 2º plano e 2+ msgs no mesmo horário)
        //    OU retorno de "Adiar 5 min" vencido
        const minutesPast = currentTotalMinutes - itemTotalMinutes;
        const isWithinTriggerWindow = minutesPast >= 0 && minutesPast <= ALARM_CATCHUP_WINDOW_MINUTES;

        if (isWithinTriggerWindow || isSnoozeDue) {
          if (isSnoozeDue) {
            setSnoozedAlarms(prev => {
              const next = { ...prev };
              delete next[alarmKey];
              try {
                if (typeof window !== 'undefined') {
                  localStorage.setItem(SNOOZED_ALARMS_STORAGE_KEY, JSON.stringify(next));
                }
              } catch {}
              return next;
            });
          }

          setActiveAlarmItem({ item, alarmKey });
          startAlarmSound();
          break;
        }
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkSchedule();
      }
    };

    const interval = setInterval(checkSchedule, 3000);
    checkSchedule();
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [mensagensList, checksMap, selectedDate, selectedBase, dismissedAlarms, snoozedAlarms, isAlarmSoundEnabled, activeAlarmItem, isCurrentUserInEquipe]);

  // Se o usuário não estiver na equipe escalada desta base, garante que o alarme sonoro pare e o popup feche
  useEffect(() => {
    if (!isCurrentUserInEquipe && activeAlarmItem) {
      stopAlarmSound();
      setActiveAlarmItem(null);
    }
  }, [isCurrentUserInEquipe, activeAlarmItem]);

  // Atualiza o título da janela (usado pelo App Desktop na Bandeja ^ para abrir e notificar no Windows com a cor da região)
  // Notifica no tray do desktop APENAS se o usuário conectado estiver de fato escalado nesta base
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (activeAlarmItem && isCurrentUserInEquipe) {
      const msgTitle = activeAlarmItem.item.mensagem || 'Mensagem programada';
      const msgTime = activeAlarmItem.item.horario || '';
      document.title = `🔔 [ALARME] [BASE:${selectedBase.toUpperCase()}] ${msgTime ? msgTime + ' • ' : ''}${msgTitle} - CR Task`;
    } else {
      document.title = 'CR Task • Envio de Mensagens';
    }
  }, [activeAlarmItem, selectedBase, isCurrentUserInEquipe]);

  // Interrompe qualquer som se o componente for desmontado
  useEffect(() => {
    return () => {
      stopAlarmSound();
    };
  }, []);

  // Salvar alterações no Modal de Detalhe (Imagem 1, Imagem 2 + Texto)
  const handleSaveDetailModal = async () => {
    if (!selectedItemForDetail) return;
    setIsSavingDetail(true);

    try {
      const isExistingInDb = dbTemplates && dbTemplates.length > 0;
      if (!isExistingInDb) {
        const defaultList = (mensagensConfig.mensagens_por_base as Record<string, MensagemItem[]>)[selectedBase] || [];
        const seedPayloads = defaultList.map((m, idx) => ({
          data: '1970-01-01',
          base: selectedBase,
          msg_id: m.id,
          checked: false,
          supervisor: m.ultimo_check,
          enviado_por: m.tipo,
          analista: m.mensagem,
          horario_envio: m.horario,
          assistente: m.obs || '',
          resp_manha: '',
          resp_inter: m.mensagem,
          resp_tarde: String(idx),
          updated_at: new Date().toISOString()
        }));
        await supabase.from('mensagens_checklist').upsert(seedPayloads, { onConflict: 'data,base,msg_id' });
      }

      const normalizedImg1 = detailImage || detailImage2 || '';
      const normalizedImg2 = detailImage ? (detailImage2 || '') : '';
      const combinedImages = serializeStoredImages(normalizedImg1, normalizedImg2);

      const payload = {
        data: '1970-01-01',
        base: selectedBase,
        msg_id: selectedItemForDetail.id,
        checked: false,
        supervisor: selectedItemForDetail.ultimo_check,
        enviado_por: selectedItemForDetail.tipo,
        analista: selectedItemForDetail.mensagem,
        horario_envio: selectedItemForDetail.horario,
        assistente: selectedItemForDetail.obs || '',
        resp_manha: combinedImages,
        resp_inter: detailText || selectedItemForDetail.mensagem || '',
        resp_tarde: String(selectedItemForDetail.ordem ?? 0),
        updated_at: new Date().toISOString()
      };

      const { error } = await supabase
        .from('mensagens_checklist')
        .upsert(payload, { onConflict: 'data,base,msg_id' });

      if (error) throw error;

      setDetailImage(normalizedImg1);
      setDetailImage2(normalizedImg2);
      setSelectedItemForDetail({
        ...selectedItemForDetail,
        imagem_url: normalizedImg1,
        imagem_url_2: normalizedImg2,
        texto_completo: detailText
      });

      refetchTemplates();
      setShareFeedbackMsg('Comunicado e anexos salvos com sucesso!');
      setTimeout(() => setShareFeedbackMsg(''), 3500);
    } catch (err: any) {
      alert('Erro ao salvar: ' + err.message);
    } finally {
      setIsSavingDetail(false);
    }
  };

  // Reordenação de Mensagens (Drag & Drop e Botões de Subir/Descer)
  const saveReorderedList = async (newList: MensagemItem[]) => {
    setHorarioSort('none');
    const payloads = newList.map((item, idx) => ({
      data: '1970-01-01',
      base: selectedBase,
      msg_id: item.id,
      checked: false,
      supervisor: item.ultimo_check,
      enviado_por: item.tipo,
      analista: item.mensagem,
      horario_envio: item.horario,
      assistente: item.obs || '',
      resp_manha: serializeStoredImages(item.imagem_url, item.imagem_url_2),
      resp_inter: item.texto_completo || item.mensagem || '',
      resp_tarde: String(idx),
      updated_at: new Date().toISOString()
    }));

    queryClient.setQueryData(['mensagens_templates', selectedBase], payloads);

    const { error } = await supabase
      .from('mensagens_checklist')
      .upsert(payloads, { onConflict: 'data,base,msg_id' });

    if (error) {
      console.error('[Mensagens] Erro ao reordenar mensagens:', error);
      refetchTemplates();
    } else {
      setShareFeedbackMsg('Ordem das mensagens atualizada!');
      setTimeout(() => setShareFeedbackMsg(''), 3000);
    }
  };

  const handleMoveItem = async (fromIndex: number, direction: 'up' | 'down') => {
    const toIndex = direction === 'up' ? fromIndex - 1 : fromIndex + 1;
    if (toIndex < 0 || toIndex >= mensagensList.length) return;

    const updated = [...mensagensList];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);

    await saveReorderedList(updated);
  };

  const handleDropRow = async (targetIndex: number) => {
    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    const updated = [...mensagensList];
    const [moved] = updated.splice(draggedIndex, 1);
    updated.splice(targetIndex, 0, moved);

    setDraggedIndex(null);
    setDragOverIndex(null);
    await saveReorderedList(updated);
  };

  // Salva rapidamente os dias/calendário de uma mensagem direto pelo menu suspenso da tabela
  const handleQuickSaveMessageDays = async (targetItem: MensagemItem, newObs: string) => {
    const isExistingInDb = dbTemplates && dbTemplates.length > 0;
    if (!isExistingInDb) {
      const defaultList = (mensagensConfig.mensagens_por_base as Record<string, MensagemItem[]>)[selectedBase] || [];
      const seedPayloads = defaultList.map((m, idx) => ({
        data: '1970-01-01',
        base: selectedBase,
        msg_id: m.id,
        checked: false,
        supervisor: m.ultimo_check,
        enviado_por: m.tipo,
        analista: m.mensagem,
        horario_envio: m.horario,
        assistente: m.id === targetItem.id ? newObs : (m.obs || ''),
        resp_manha: '',
        resp_inter: m.mensagem,
        resp_tarde: String(idx),
        updated_at: new Date().toISOString()
      }));
      await supabase.from('mensagens_checklist').upsert(seedPayloads, { onConflict: 'data,base,msg_id' });
    }

    const payload = {
      data: '1970-01-01',
      base: selectedBase,
      msg_id: targetItem.id,
      checked: false,
      supervisor: targetItem.ultimo_check,
      enviado_por: targetItem.tipo,
      analista: targetItem.mensagem,
      horario_envio: targetItem.horario,
      assistente: newObs,
      resp_manha: serializeStoredImages(targetItem.imagem_url, targetItem.imagem_url_2),
      resp_inter: targetItem.texto_completo || targetItem.mensagem || '',
      resp_tarde: String(targetItem.ordem ?? 0),
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from('mensagens_checklist')
      .upsert(payload, { onConflict: 'data,base,msg_id' });

    if (!error) {
      refetchTemplates();
    }
  };

  const openRowCalendarPopover = (e: React.MouseEvent, item: MensagemItem) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const popW = 340;
    const popH = 430;
    let left = rect.left + rect.width / 2 - popW / 2;
    if (left < 12) left = 12;
    if (left + popW > window.innerWidth - 12) left = window.innerWidth - popW - 12;

    const spaceBelow = window.innerHeight - rect.bottom;
    const top = spaceBelow < popH && rect.top > popH
      ? Math.max(12, rect.top - popH - 8)
      : Math.min(window.innerHeight - popH - 12, rect.bottom + 8);

    setCalendarPopover({ item, top, left });
  };

  // Salva no Supabase (criação ou edição de templates da base)
  const handleSaveModalMessage = async (e: React.FormEvent) => {
    e.preventDefault();

    const isExistingInDb = dbTemplates && dbTemplates.length > 0;

    if (!isExistingInDb) {
      const defaultList = (mensagensConfig.mensagens_por_base as Record<string, MensagemItem[]>)[selectedBase] || [];
      const seedPayloads = defaultList.map((m, idx) => ({
        data: '1970-01-01',
        base: selectedBase,
        msg_id: m.id,
        checked: false,
        supervisor: m.ultimo_check,
        enviado_por: m.tipo,
        analista: m.mensagem,
        horario_envio: m.horario,
        assistente: m.obs || '',
        resp_manha: '',
        resp_inter: m.mensagem,
        resp_tarde: String(idx),
        updated_at: new Date().toISOString()
      }));

      await supabase.from('mensagens_checklist').upsert(seedPayloads, { onConflict: 'data,base,msg_id' });
    }

    const normalizedImg1 = formImagemUrl || formImagemUrl2 || '';
    const normalizedImg2 = formImagemUrl ? (formImagemUrl2 || '') : '';
    const targetId = editingItem ? editingItem.id : `msg_${Date.now()}`;
    const targetOrder = editingItem && editingItem.ordem !== undefined ? editingItem.ordem : mensagensList.length;
    const payload = {
      data: '1970-01-01',
      base: selectedBase,
      msg_id: targetId,
      checked: false,
      supervisor: formUltimoCheck,
      enviado_por: formTipo,
      analista: formMensagem,
      horario_envio: formHorario,
      assistente: formObs,
      resp_manha: serializeStoredImages(normalizedImg1, normalizedImg2),
      resp_inter: formTextoCompleto || formMensagem,
      resp_tarde: String(targetOrder),
      updated_at: new Date().toISOString()
    };

    const { error } = await supabase
      .from('mensagens_checklist')
      .upsert(payload, { onConflict: 'data,base,msg_id' });

    if (error) {
      console.error('[Mensagens] Erro ao salvar mensagem:', error);
      alert('Erro ao salvar mensagem.');
    } else {
      undismissAlarm(targetId);
      setIsModalOpen(false);
      refetchTemplates();
    }
  };

  // Exclui mensagem personalizada da base
  const handleDeleteMessage = async (item: MensagemItem) => {
    const confirmDelete = window.confirm(`Deseja remover a mensagem "${item.mensagem}" da base "${selectedBase}"?`);
    if (!confirmDelete) return;

    const isExistingInDb = dbTemplates && dbTemplates.length > 0;
    if (!isExistingInDb) {
      const defaultList = (mensagensConfig.mensagens_por_base as Record<string, MensagemItem[]>)[selectedBase] || [];
      const filtered = defaultList.filter(m => m.id !== item.id);
      const seedPayloads = filtered.map(m => ({
        data: '1970-01-01',
        base: selectedBase,
        msg_id: m.id,
        checked: false,
        supervisor: m.ultimo_check,
        enviado_por: m.tipo,
        analista: m.mensagem,
        horario_envio: m.horario,
        assistente: m.obs || '',
        updated_at: new Date().toISOString()
      }));
      await supabase.from('mensagens_checklist').upsert(seedPayloads, { onConflict: 'data,base,msg_id' });
    } else {
      await supabase
        .from('mensagens_checklist')
        .delete()
        .eq('data', '1970-01-01')
        .eq('base', selectedBase)
        .eq('msg_id', item.id);
    }

    refetchTemplates();
    setShareFeedbackMsg(`Mensagem removida da base ${selectedBase}!`);
    setTimeout(() => setShareFeedbackMsg(''), 4000);
  };

  // Restaurar mensagens originais da base
  const handleRestoreDefaultMessages = async () => {
    const ok = window.confirm(
      `Deseja restaurar a lista padrão de mensagens para a base "${selectedBase}"?\nIsso removerá as alterações customizadas desta base.`
    );
    if (!ok) return;

    await supabase
      .from('mensagens_checklist')
      .delete()
      .eq('data', '1970-01-01')
      .eq('base', selectedBase);

    refetchTemplates();
    setShareFeedbackMsg(`Lista padrão de ${selectedBase} restaurada com sucesso.`);
    setTimeout(() => setShareFeedbackMsg(''), 4000);
  };

  // Limpa/Reinicia os checks do dia
  const handleResetDayChecks = async () => {
    const ok = window.confirm(
      `Deseja realmente ZERAR todos os checks de hoje da base "${selectedBase}"?\nIsso permitirá iniciar um novo ciclo de envios.`
    );
    if (!ok) return;

    await supabase
      .from('mensagens_checklist')
      .delete()
      .eq('data', selectedDate)
      .eq('base', selectedBase)
      .neq('msg_id', '__equipe__');

    try {
      localStorage.removeItem(DISMISSED_ALARMS_STORAGE_KEY);
      localStorage.removeItem(SNOOZED_ALARMS_STORAGE_KEY);
      setDismissedAlarms({});
      setSnoozedAlarms({});
    } catch {}

    queryClient.invalidateQueries({ queryKey: ['mensagens_checklist', selectedDate, selectedBase] });
    setShareFeedbackMsg(`Checklist de hoje de ${selectedBase} reiniciado.`);
    setTimeout(() => setShareFeedbackMsg(''), 4000);
  };

  // =========================================================================
  // GERAÇÃO DO CANVAS HTML5 DE ALTA RESOLUÇÃO (COM LOGO CR E VISUAL PROFISSIONAL)
  // =========================================================================
  const generateReportCanvas = async (): Promise<HTMLCanvasElement> => {
    const scale = 2;
    const width = 1100 * scale;
    const headerH = 265 * scale;
    const thH = 38 * scale;
    const rowH = 34 * scale;
    const padding = 20 * scale;

    const totalRows = mensagensList.length;
    const height = headerH + thH + (totalRows * rowH) + (20 * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível obter contexto 2D');

    // 0. Fundo Geral
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    // 1. Bloco de Cabeçalho Corporativo
    ctx.fillStyle = '#0B2238';
    ctx.fillRect(0, 0, width, headerH);

    // Carregar Logo da CR Task
    try {
      const logoImg = new Image();
      logoImg.crossOrigin = 'anonymous';
      await new Promise<void>((resolve) => {
        logoImg.onload = () => resolve();
        logoImg.onerror = () => resolve();
        logoImg.src = '/logo.png';
      });

      if (logoImg.complete && logoImg.naturalWidth > 0) {
        const logoBoxSize = 56 * scale;
        const logoBoxX = padding;
        const logoBoxY = 18 * scale;

        ctx.fillStyle = '#051322';
        roundRect(ctx, logoBoxX, logoBoxY, logoBoxSize, logoBoxSize, 8 * scale);
        ctx.fill();
        ctx.strokeStyle = '#1E3A56';
        ctx.lineWidth = 1 * scale;
        ctx.stroke();

        ctx.drawImage(logoImg, logoBoxX + (6 * scale), logoBoxY + (6 * scale), logoBoxSize - (12 * scale), logoBoxSize - (12 * scale));
      }
    } catch (e) {
      console.warn('Não foi possível carregar a logo para o canvas:', e);
    }

    // Títulos Principais
    const textStartX = padding + (72 * scale);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${22 * scale}px "Segoe UI", Inter, sans-serif`;
    ctx.fillText('CR TASK • CONTROLE DIÁRIO DE MENSAGENS', textStartX, 40 * scale);

    ctx.fillStyle = '#94A3B8';
    ctx.font = `600 ${12 * scale}px "Segoe UI", Inter, sans-serif`;
    ctx.fillText('Checklist Operacional e Programação de Comunicados', textStartX, 60 * scale);

    // Caixa com Nome da Base e Data
    const rightBoxW = 280 * scale;
    const rightBoxH = 56 * scale;
    const rightBoxX = width - padding - rightBoxW;
    const rightBoxY = 18 * scale;

    ctx.fillStyle = '#051322';
    roundRect(ctx, rightBoxX, rightBoxY, rightBoxW, rightBoxH, 8 * scale);
    ctx.fill();
    ctx.strokeStyle = '#00FFA3';
    ctx.lineWidth = 1.5 * scale;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#00FFA3';
    ctx.font = `bold ${22 * scale}px "Segoe UI", Inter, sans-serif`;
    ctx.fillText(`BASE ${selectedBase.toUpperCase()}`, rightBoxX + (rightBoxW / 2), rightBoxY + (28 * scale));

    const dateFormatted = new Date(selectedDate + 'T12:00:00').toLocaleDateString('pt-BR');
    ctx.fillStyle = '#E2E8F0';
    ctx.font = `bold ${12 * scale}px "Segoe UI", Inter, sans-serif`;
    ctx.fillText(`Data: ${dateFormatted}`, rightBoxX + (rightBoxW / 2), rightBoxY + (48 * scale));

    // Linha divisória suave no cabeçalho
    ctx.strokeStyle = '#1E3A56';
    ctx.lineWidth = 1 * scale;
    ctx.beginPath();
    ctx.moveTo(padding, 92 * scale);
    ctx.lineTo(width - padding, 92 * scale);
    ctx.stroke();

    // 2. Caixa do Supervisor em Destaque (Sem emotes)
    const supY = 104 * scale;
    const supH = 28 * scale;
    ctx.fillStyle = '#1B5288';
    roundRect(ctx, padding, supY, width - (padding * 2), supH, 7 * scale);
    ctx.fill();
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1 * scale;
    ctx.stroke();

    const cleanCollabText = (txt: string) => {
      if (!txt || txt === 'Nenhum') return '-';
      return txt.replace(/\s*\(@?[^)]+\)/g, '').trim();
    };

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold ${13 * scale}px "Segoe UI", Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`SUPERVISÃO: ${cleanCollabText(equipeData.supervisor).toUpperCase()}`, width / 2, supY + (19 * scale));

    // 3. Grid de Responsáveis, Analistas, Assistentes e Apoios (Sem emotes)
    const colW = (width - (padding * 2) - (12 * scale)) / 2;
    const xCol1 = padding;
    const xCol2 = padding + colW + (12 * scale);

    const equipeRows = [
      [`Analistas: ${cleanCollabText(equipeData.analista)}`, `Assistente: ${cleanCollabText(equipeData.assistente)}`],
      [`Resp. Manhã: ${cleanCollabText(equipeData.resp_manha)}`, `Apoio Manhã: ${cleanCollabText(equipeData.apoio_manha)}`],
      [`Intermédio: ${cleanCollabText(equipeData.resp_inter)}`, `Apoio Intermédio: ${cleanCollabText(equipeData.apoio_inter)}`],
      [`Resp. Tarde: ${cleanCollabText(equipeData.resp_tarde)}`, `Apoio Tarde: ${cleanCollabText(equipeData.apoio_tarde)}`],
    ];

    let currY = 140 * scale;
    ctx.textAlign = 'left';
    ctx.font = `bold ${12 * scale}px "Segoe UI", Inter, sans-serif`;

    equipeRows.forEach(([c1, c2]) => {
      ctx.fillStyle = '#1E3D5C';
      roundRect(ctx, xCol1, currY, colW, 23 * scale, 6 * scale);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(c1, xCol1 + (12 * scale), currY + (16 * scale));

      ctx.fillStyle = '#1E3D5C';
      roundRect(ctx, xCol2, currY, colW, 23 * scale, 6 * scale);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(c2, xCol2 + (12 * scale), currY + (16 * scale));

      currY += 27 * scale;
    });

    // 4. Cabeçalho da Tabela
    const tableY = headerH;
    ctx.fillStyle = '#0B2238';
    ctx.fillRect(0, tableY, width, thH);

    const cols = [
      { name: 'Última Verificação', w: 140 * scale, align: 'center' },
      { name: 'Tipo', w: 130 * scale, align: 'center' },
      { name: 'Mensagens', w: 420 * scale, align: 'left' },
      { name: 'Horário', w: 90 * scale, align: 'center' },
      { name: 'Check', w: 70 * scale, align: 'center' },
      { name: 'Horário Check / Envio', w: 250 * scale, align: 'center' },
    ];

    let currX = 0;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold ${13 * scale}px "Segoe UI", Inter, sans-serif`;

    cols.forEach(col => {
      if (col.align === 'center') {
        ctx.textAlign = 'center';
        ctx.fillText(col.name, currX + col.w / 2, tableY + (24 * scale));
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(col.name, currX + (14 * scale), tableY + (24 * scale));
      }
      currX += col.w;

      ctx.strokeStyle = '#1E3A56';
      ctx.lineWidth = 1 * scale;
      ctx.beginPath();
      ctx.moveTo(currX, tableY);
      ctx.lineTo(currX, tableY + thH);
      ctx.stroke();
    });

    // 5. Linhas das Mensagens
    let rowY = tableY + thH;

    mensagensList.forEach((item, idx) => {
      ctx.fillStyle = idx % 2 === 1 ? '#F4F8FC' : '#FFFFFF';
      ctx.fillRect(0, rowY, width, rowH);

      const state = checksMap[item.id] || { checked: false, horario_envio: '', enviado_por: '' };
      const isChecked = state.checked;

      let cellX = 0;
      cols.forEach((col, cIdx) => {
        const cellW = col.w;

        if (cIdx === 0) {
          const verif = parseVerificationInfo(item.ultimo_check, selectedDate);
          if (verif.state !== 'blank' && verif.ddMm) {
            const centerX = cellX + cellW / 2;
            const centerY = rowY + rowH / 2;
            const iconR = 8 * scale;
            const iconX = centerX - (24 * scale);

            // Círculo colorido conforme os dias desde a última verificação
            ctx.beginPath();
            ctx.arc(iconX, centerY, iconR, 0, Math.PI * 2);
            ctx.fillStyle =
              verif.state === 'green'
                ? '#10B981'
                : verif.state === 'warning'
                ? '#F59E0B'
                : '#DC2626';
            ctx.fill();

            // Símbolo interno branco (✓, ! ou −)
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `900 ${11 * scale}px "Segoe UI", Inter, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const symbol =
              verif.state === 'green' ? '✓' : verif.state === 'warning' ? '!' : '−';
            ctx.fillText(symbol, iconX, centerY + (0.5 * scale));

            // Data dd/mm ao lado
            ctx.fillStyle =
              verif.state === 'green'
                ? '#047857'
                : verif.state === 'warning'
                ? '#B45309'
                : '#B91C1C';
            ctx.font = `bold ${12 * scale}px "Segoe UI", Inter, sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'alphabetic';
            ctx.fillText(verif.ddMm, iconX + (13 * scale), rowY + (22 * scale));
          }
        } else if (cIdx === 1) {
          const val = item.tipo || 'GRUPO';
          ctx.fillStyle = val.includes('STATUS') ? '#2563EB' : '#0F766E';
          ctx.font = `bold ${11 * scale}px "Segoe UI", Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(val, cellX + cellW / 2, rowY + (23 * scale));
        } else if (cIdx === 2) {
          const val = item.mensagem || '';
          ctx.fillStyle = '#0F172A';
          ctx.font = `bold ${12 * scale}px "Segoe UI", Inter, sans-serif`;
          ctx.textAlign = 'left';
          ctx.fillText(val, cellX + (14 * scale), rowY + (23 * scale));
        } else if (cIdx === 3) {
          const val = item.horario || '';
          ctx.fillStyle = '#334155';
          ctx.font = `${12 * scale}px "Segoe UI", Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(val, cellX + cellW / 2, rowY + (23 * scale));
        } else if (cIdx === 4) {
          const bx = cellX + (cellW - (18 * scale)) / 2;
          const by = rowY + (rowH - (18 * scale)) / 2;
          ctx.strokeStyle = '#0B2238';
          ctx.lineWidth = 2 * scale;
          ctx.strokeRect(bx, by, 18 * scale, 18 * scale);

          if (isChecked) {
            ctx.fillStyle = '#E6F4EA';
            ctx.fillRect(bx + (2 * scale), by + (2 * scale), 14 * scale, 14 * scale);
            ctx.fillStyle = '#16A34A';
            ctx.font = `bold ${15 * scale}px "Segoe UI", Inter, sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText('✓', bx + (9 * scale), by + (14 * scale));
          }
        } else if (cIdx === 5) {
          if (isChecked) {
            let txt = `✓ ${state.horario_envio}`;
            if (state.enviado_por) txt += ` (${state.enviado_por})`;
            ctx.fillStyle = '#15803D';
            ctx.font = `bold ${12 * scale}px "Segoe UI", Inter, sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText(txt, cellX + cellW / 2, rowY + (23 * scale));
          } else if (item.obs) {
            const cleanObs = getCleanObsDisplay(item.obs);
            if (cleanObs) {
              ctx.fillStyle = '#DC2626';
              ctx.font = `bold ${12 * scale}px "Segoe UI", Inter, sans-serif`;
              ctx.textAlign = 'center';
              ctx.fillText(cleanObs, cellX + cellW / 2, rowY + (23 * scale));
            }
          }
        }

        cellX += cellW;
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 1 * scale;
        ctx.beginPath();
        ctx.moveTo(cellX, rowY);
        ctx.lineTo(cellX, rowY + rowH);
        ctx.stroke();
      });

      rowY += rowH;
    });

    return canvas;
  };

  // Helper para desenhar retângulos arredondados no Canvas
  function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Copia o relatório como imagem para a Área de Transferência
  const handleCopyImage = async () => {
    setIsGeneratingImage(true);
    try {
      const canvas = await generateReportCanvas();
      canvas.toBlob(async blob => {
        if (!blob) {
          setIsGeneratingImage(false);
          return;
        }
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setShareFeedbackMsg('Relatório copiado com sucesso! Pressione Ctrl + V no WhatsApp.');
        setTimeout(() => setShareFeedbackMsg(''), 4500);
        setIsGeneratingImage(false);
      }, 'image/png');
    } catch (err) {
      console.error('Erro ao copiar imagem:', err);
      await handleDownloadImage();
      setIsGeneratingImage(false);
    }
  };

  // Faz o download da imagem em PNG
  const handleDownloadImage = async () => {
    setIsGeneratingImage(true);
    try {
      const canvas = await generateReportCanvas();
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      const cleanBase = selectedBase.toLowerCase().replace(/\s+/g, '_');
      link.download = `relatorio_mensagens_${cleanBase}_${selectedDate}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setShareFeedbackMsg('Imagem PNG baixada com sucesso.');
      setTimeout(() => setShareFeedbackMsg(''), 4000);
    } catch (err) {
      console.error('Erro ao baixar imagem:', err);
    } finally {
      setIsGeneratingImage(false);
    }
  };

  // Totalizadores de progresso
  const totalMsgs = mensagensList.length;
  const checkedCount = Object.values(checksMap).filter(v => v.checked).length;
  const progressPct = totalMsgs > 0 ? Math.round((checkedCount / totalMsgs) * 100) : 0;

  // Bloqueio de acesso para quem não é do setor Operacional (e não é admin)
  if (!isLoadingUser && !isLoadingAccess && isAtreladoOperacional === false) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-[#f8fafc] min-h-[70vh]">
        <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mb-4 border border-red-200 shadow-xs">
          <Shield className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2">
          Acesso Restrito ao Setor Operacional
        </h2>
        <p className="text-sm text-slate-500 max-w-md mb-6">
          Este módulo e seus comunicados estão disponíveis apenas para colaboradores vinculados ao setor Operacional.
        </p>
        <Link
          href="/"
          className="px-5 py-2.5 bg-[#0B2238] hover:bg-slate-800 text-white font-semibold text-xs rounded-xl shadow-xs transition-all cursor-pointer"
        >
          Voltar ao Início
        </Link>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-[#f8fafc] dark:bg-[#0b1120] overflow-y-auto">
      {/* Toast Feedback - Renderizado via Portal diretamente no body com z-index máximo para sempre ficar em primeiro plano */}
      {shareFeedbackMsg && typeof document !== 'undefined' && createPortal(
        <div className="fixed bottom-6 right-6 z-[999999] bg-slate-900 text-white px-5 py-3.5 rounded-xl shadow-2xl flex items-center gap-3 border border-slate-700 animate-in fade-in slide-in-from-bottom-4 duration-300 pointer-events-auto">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="text-sm font-semibold">{shareFeedbackMsg}</span>
        </div>,
        document.body
      )}

      {/* HEADER SUPERIOR VISUALMENTE ORGANIZADO EM 2 LINHAS LIMPAS */}
      <div className="bg-white dark:bg-[#0f172a] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-4 shrink-0 shadow-xs">
        <div className="w-full max-w-[1600px] mx-auto flex flex-col gap-3.5">
          {/* LINHA 1: Identidade do Sistema (Esquerda) + Seletor de Região Colorido e Data (Direita) */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            {/* Esquerda: Logo CR + Título em Linha Única */}
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 bg-slate-950 rounded-2xl border border-slate-800 shadow-lg shadow-slate-900/10 p-1.5 flex items-center justify-center shrink-0">
                <img src="/logo.png" alt="CR Task Logo" className="w-full h-full object-contain rounded-xl" />
              </div>
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight whitespace-nowrap">
                    CR Task • Envio de Mensagens
                  </h1>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 flex items-center gap-1.5 whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    Tempo Real
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Programação e acompanhamento diário de comunicados nas bases operacionais
                </p>
              </div>
            </div>

            {/* Direita Linha 1: Seletor de Região com Cores Próprias + Data + Atualizar */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Seletor de Bases com Identidade de Cor por Região */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-xl border border-slate-200 dark:border-slate-700 shadow-inner">
                {bases.map(b => {
                  const isSelected = selectedBase === b;
                  const activeColorClass =
                    b === 'Sumarezinho'
                      ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                      : b === 'Recreio'
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/30'
                      : 'bg-violet-600 text-white shadow-sm shadow-violet-600/30';
                  const dotColorClass =
                    b === 'Sumarezinho'
                      ? isSelected ? 'bg-white' : 'bg-blue-500'
                      : b === 'Recreio'
                      ? isSelected ? 'bg-white' : 'bg-emerald-500'
                      : isSelected ? 'bg-white' : 'bg-violet-500';

                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setSelectedBase(b)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 ${
                        isSelected
                          ? activeColorClass
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-700/60'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${dotColorClass}`}></span>
                      <span>{b}</span>
                    </button>
                  );
                })}
              </div>

              {/* Seletor de Data */}
              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 shadow-xs">
                <Calendar className="w-4 h-4 text-slate-400" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={e => setSelectedDate(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
                />
              </div>

              {/* Atualizar */}
              <button
                onClick={() => {
                  refetch();
                  refetchTemplates();
                }}
                className="p-2 text-slate-500 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl transition-colors cursor-pointer"
                title="Atualizar dados da nuvem"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* LINHA 2: Barra de Ferramentas Organizada (Destaque da Região + Alarme + App à esquerda | Ações à direita) */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
            {/* Esquerda Linha 2: Badge da Região em Destaque + Alarme + App Desktop */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Destaque Visual da Região Selecionada */}
              <div
                className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 border shadow-2xs ${
                  selectedBase === 'Sumarezinho'
                    ? 'bg-blue-50 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    : selectedBase === 'Recreio'
                    ? 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-violet-50 dark:bg-violet-950/80 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    selectedBase === 'Sumarezinho'
                      ? 'bg-blue-600'
                      : selectedBase === 'Recreio'
                      ? 'bg-emerald-600'
                      : 'bg-violet-600'
                  }`}
                ></span>
                <span>REGIÃO: {selectedBase.toUpperCase()}</span>
              </div>

              {/* Controle de Alarme Sonoro de Horário */}
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/90 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => {
                    const next = !isAlarmSoundEnabled;
                    setIsAlarmSoundEnabled(next);
                    if (!next) stopAlarmSound();
                    else getAudioContext();
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    isAlarmSoundEnabled
                      ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-700'
                  }`}
                  title={isAlarmSoundEnabled ? 'Alarme sonoro ativado (clique para mutar)' : 'Alarme sonoro mudo (clique para ativar)'}
                >
                  {isAlarmSoundEnabled ? <BellRing className="w-3.5 h-3.5 animate-bounce" /> : <BellOff className="w-3.5 h-3.5" />}
                  <span>{isAlarmSoundEnabled ? 'Alarme Ativo' : 'Alarme Mudo'}</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    getAudioContext();
                    playAlarmTune();
                    if (typeof document !== 'undefined') {
                      document.title = `🔔 [ALARME] [BASE:${selectedBase.toUpperCase()}] 08:00 • Teste de Alarme (${selectedBase}) - CR Task`;
                      setTimeout(() => {
                        if (!activeAlarmItem) {
                          document.title = 'CR Task • Envio de Mensagens';
                        }
                      }, 5000);
                    }
                    setShareFeedbackMsg(`Notificação de teste emitida para ${selectedBase}!`);
                    setTimeout(() => setShareFeedbackMsg(''), 3000);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 transition-all cursor-pointer"
                  title="Testar sinal sonoro e card de notificação da região selecionada"
                >
                  <Volume2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Testar Alarme</span>
                </button>
              </div>

              {/* Botão App Desktop Windows (aparece no navegador ou quando existe nova versão disponível) */}
              {desktopMounted && (!isDesktopApp || needsDesktopUpdate) && (
                <button
                  type="button"
                  onClick={() => setIsDesktopModalOpen(true)}
                  className={`flex items-center gap-1.5 border text-white font-bold text-xs px-3 py-1.5 rounded-xl shadow-xs transition-all cursor-pointer active:scale-95 ${
                    needsDesktopUpdate
                      ? 'bg-amber-600 hover:bg-amber-700 border-amber-500'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700'
                  }`}
                  title={needsDesktopUpdate ? `${desktopReleaseTitle} ${desktopReleaseSummary}` : 'Baixar Aplicativo CR Task para Windows (Fica na bandeja ^, toca alarme em 2º plano e já cola Imagem + Texto juntos no WhatsApp)'}
                >
                  <Monitor className={`w-3.5 h-3.5 ${needsDesktopUpdate ? 'text-white' : 'text-emerald-400'}`} />
                  <span>{needsDesktopUpdate ? `Atualizar App (v${latestDesktopVersion})` : 'App Desktop (PC)'}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-black uppercase ${
                    needsDesktopUpdate ? 'bg-white text-amber-800' : 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                  }`}>
                    v{latestDesktopVersion}
                  </span>
                </button>
              )}
            </div>

            {/* Direita Linha 2: Ações Principais (Nova Mensagem + Copiar Tabela WhatsApp + Baixar PNG) */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={openAddModal}
                className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl shadow-xs transition-all cursor-pointer hover:shadow-blue-500/20 active:scale-95"
                title="Adicionar nova mensagem à programação desta base"
              >
                <Plus className="w-4 h-4" />
                <span>Nova Mensagem</span>
              </button>

              <button
                onClick={handleCopyImage}
                disabled={isGeneratingImage}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl shadow-xs transition-all cursor-pointer hover:shadow-emerald-500/20 active:scale-95 disabled:opacity-50"
                title="Gera imagem da tabela e copia para colar (Ctrl+V) no WhatsApp"
              >
                <Copy className="w-4 h-4" />
                <span>{isGeneratingImage ? 'Gerando...' : 'Copiar Imagem (WhatsApp)'}</span>
              </button>

              <button
                onClick={handleDownloadImage}
                disabled={isGeneratingImage}
                className="flex items-center gap-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs px-3 py-2 rounded-xl shadow-xs transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                title="Baixar imagem da tabela em formato PNG"
              >
                <Download className="w-4 h-4 text-slate-500 dark:text-slate-300" />
                <span>Baixar PNG</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* CONTEÚDO PRINCIPAL */}
      <div className="w-full max-w-[1600px] mx-auto p-4 sm:p-6 space-y-6">
        
        {/* CARD DA EQUIPE RESPONSÁVEL COM SELEÇÃO DIRECIONADA POR CARGO */}
        <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 rounded-2xl p-6 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 dark:border-slate-700/80 pb-4 mb-5 gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-blue-50 dark:bg-blue-950/80 text-blue-600 dark:text-blue-400 rounded-xl border border-transparent dark:border-blue-800/60">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                    Equipe Responsável da Base • {selectedBase}
                  </h2>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    <Building2 className="w-3 h-3 text-blue-500" />
                    {sectorName}
                  </span>
                  {isCurrentUserInEquipe ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                      <BellRing className="w-3 h-3 text-emerald-600 dark:text-emerald-400 animate-pulse" />
                      Você está escalado (Alarme Ativo)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                      <BellOff className="w-3 h-3 text-slate-400" />
                      Não escalado nesta base (Silencioso)
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Escala operacional individual por base com colaboradores exclusivos do {sectorName}. Os alarmes tocam apenas para quem está escalado.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleReplicateEquipeToAllBases}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors shadow-2xs cursor-pointer active:scale-95"
                title="Replicar a equipe definida nesta base para Sumarezinho, Recreio e Aldeota"
              >
                <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>Replicar para todas as regiões</span>
              </button>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400">Usuário:</span>
                <span className="font-bold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                  {currentUserName}
                </span>
              </div>
            </div>
          </div>

          {/* Grid de Seleção da Equipe com Cargo Específico */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            
            {/* 1. Supervisor */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <CargoCollaboratorSelect
                label="Supervisor da Base"
                cargo="Supervisão"
                value={equipeData.supervisor}
                onChange={val => handleEquipeChange('supervisor', val)}
                placeholder="Selecione o supervisor..."
                profiles={allProfiles}
                sectorName={sectorName}
              />
            </div>

            {/* 2. Analistas */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <CargoCollaboratorSelect
                label="Analistas"
                cargo="Analistas"
                allowCombination
                value={equipeData.analista}
                onChange={val => handleEquipeChange('analista', val)}
                placeholder="Selecione os analistas..."
                profiles={allProfiles}
                sectorName={sectorName}
              />
            </div>

            {/* 3. Assistente */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <CargoCollaboratorSelect
                label="Assistente"
                cargo="Assistentes"
                value={equipeData.assistente}
                onChange={val => handleEquipeChange('assistente', val)}
                placeholder="Selecione o assistente..."
                profiles={allProfiles}
                sectorName={sectorName}
              />
            </div>

            {/* 4. Resp. Manhã */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <CargoCollaboratorSelect
                label="Responsável: Manhã"
                cargo="Auxiliares"
                value={equipeData.resp_manha}
                presets={['Manhã']}
                onChange={val => handleEquipeChange('resp_manha', val)}
                placeholder="Colaborador da manhã..."
                profiles={allProfiles}
                sectorName={sectorName}
              />
            </div>

            {/* 5. Intermédio */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <CargoCollaboratorSelect
                label="Responsável: Intermédio"
                cargo="Auxiliares"
                value={equipeData.resp_inter}
                presets={['Intermédio']}
                onChange={val => handleEquipeChange('resp_inter', val)}
                placeholder="Colaborador intermédio..."
                profiles={allProfiles}
                sectorName={sectorName}
              />
            </div>

            {/* 6. Resp. Tarde */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <CargoCollaboratorSelect
                label="Responsável: Tarde"
                cargo="Auxiliares"
                value={equipeData.resp_tarde}
                presets={['Tarde']}
                onChange={val => handleEquipeChange('resp_tarde', val)}
                placeholder="Colaborador da tarde..."
                profiles={allProfiles}
                sectorName={sectorName}
              />
            </div>

            {/* 7. Apoio Manhã */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <CargoCollaboratorSelect
                label="Apoio: Manhã"
                cargo="Auxiliares"
                value={equipeData.apoio_manha}
                presets={['Manhã']}
                onChange={val => handleEquipeChange('apoio_manha', val)}
                placeholder="Apoio da manhã..."
                profiles={allProfiles}
                sectorName={sectorName}
              />
            </div>

            {/* 8. Apoio Intermédio */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <CargoCollaboratorSelect
                label="Apoio: Intermédio"
                cargo="Auxiliares"
                value={equipeData.apoio_inter}
                presets={['Intermédio']}
                onChange={val => handleEquipeChange('apoio_inter', val)}
                placeholder="Apoio intermédio..."
                profiles={allProfiles}
                sectorName={sectorName}
              />
            </div>

            {/* 9. Apoio Tarde */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <CargoCollaboratorSelect
                label="Apoio: Tarde"
                cargo="Auxiliares"
                value={equipeData.apoio_tarde}
                presets={['Tarde']}
                onChange={val => handleEquipeChange('apoio_tarde', val)}
                placeholder="Apoio da tarde..."
                profiles={allProfiles}
                sectorName={sectorName}
              />
            </div>
          </div>
        </div>

        {/* BARRA DE PROGRESSO, FILTRO DE HORÁRIOS & GESTÃO DA BASE */}
        <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 rounded-2xl p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/80 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 border border-blue-100 dark:border-blue-800/60">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Progresso de Disparos • {selectedBase}
              </span>
              <div className="text-sm font-black text-slate-900 dark:text-white">
                {checkedCount} de {totalMsgs} comunicados enviados ({progressPct}%)
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Filtro / Classificação por Horário (Menor -> Maior e Maior -> Menor) */}
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/90 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 px-2 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                <span>Horário:</span>
              </span>
              <button
                type="button"
                onClick={() => setHorarioSort(prev => prev === 'asc' ? 'none' : 'asc')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                  horarioSort === 'asc'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-700'
                }`}
                title="Ordenar horários do menor para o maior (06:00 → 23:00)"
              >
                <ArrowUp className="w-3 h-3" />
                <span>Menor → Maior</span>
              </button>
              <button
                type="button"
                onClick={() => setHorarioSort(prev => prev === 'desc' ? 'none' : 'desc')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                  horarioSort === 'desc'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-700'
                }`}
                title="Ordenar horários do maior para o menor (23:00 → 06:00)"
              >
                <ArrowDown className="w-3 h-3" />
                <span>Maior → Menor</span>
              </button>
              {horarioSort !== 'none' && (
                <button
                  type="button"
                  onClick={() => setHorarioSort('none')}
                  className="px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                  title="Voltar para a ordem personalizada"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="w-40 sm:w-48 bg-slate-100 dark:bg-slate-800 rounded-full h-3 overflow-hidden border border-slate-200 dark:border-slate-700">
              <div
                className="bg-emerald-500 h-3 rounded-full transition-all duration-500 shadow-xs"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Botão Zerar Checks de Hoje */}
            <button
              onClick={handleResetDayChecks}
              className="text-xs text-slate-500 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-red-200 dark:hover:border-red-800 flex items-center gap-1.5 font-bold transition-all cursor-pointer shadow-2xs active:scale-95 shrink-0"
              title="Zerar os checks de hoje desta base"
            >
              <Trash2 className="w-3.5 h-3.5 text-red-500" />
              <span>Zerar checks de hoje</span>
            </button>
          </div>
        </div>

        {/* TABELA DE CHECKLIST OPERACIONAL */}
        <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#0B2238] text-white text-[11px] font-bold tracking-wider uppercase">
                  <th className="py-3 px-1 text-center w-[44px] min-w-[44px] border-r border-[#1E3A56]" title="Arraste para reordenar as mensagens">
                    <MoveVertical className="w-3.5 h-3.5 mx-auto text-slate-300" />
                  </th>
                  <th className="py-3 px-2 text-center w-[135px] min-w-[135px] border-r border-[#1E3A56]">Última Verificação</th>
                  <th className="py-3 px-2 text-center w-[95px] min-w-[95px] border-r border-[#1E3A56]">Tipo</th>
                  <th className="py-3 px-3 border-r border-[#1E3A56] min-w-[180px]">Mensagens (Clique para Anexo e Texto)</th>
                  <th
                    onClick={() =>
                      setHorarioSort(prev =>
                        prev === 'none' ? 'asc' : prev === 'asc' ? 'desc' : 'none'
                      )
                    }
                    className="py-3 px-2 text-center w-[85px] min-w-[85px] border-r border-[#1E3A56] cursor-pointer hover:bg-[#153454] transition-colors select-none"
                    title="Clique para ordenar por horário (Menor → Maior / Maior → Menor / Padrão)"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>Horário</span>
                      {horarioSort === 'asc' ? (
                        <ArrowUp className="w-3 h-3 text-emerald-400" />
                      ) : horarioSort === 'desc' ? (
                        <ArrowDown className="w-3 h-3 text-amber-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </div>
                  </th>
                  <th className="py-3 px-1 text-center w-[52px] min-w-[52px] border-r border-[#1E3A56]">Check</th>
                  <th className="py-3 px-2 text-center w-[160px] min-w-[150px] border-r border-[#1E3A56]">Horário Check / Envio</th>
                  <th className="py-3 px-1 text-center w-[125px] min-w-[125px]">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                {isLoading ? (
                  <tr>
                    <td colSpan={8} className="text-center py-12 text-slate-400 font-medium">
                      Carregando mensagens da base {selectedBase}...
                    </td>
                  </tr>
                ) : mensagensList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-12 text-slate-400 space-y-2">
                      <div>Nenhuma mensagem cadastrada para a base {selectedBase}.</div>
                      <button
                        onClick={openAddModal}
                        className="text-blue-600 dark:text-blue-400 hover:underline font-bold text-xs cursor-pointer"
                      >
                        + Clique aqui para adicionar a primeira mensagem
                      </button>
                    </td>
                  </tr>
                ) : (
                  mensagensList.map((item, index) => {
                    const state = checksMap[item.id] || { checked: false, horario_envio: '', enviado_por: '' };
                    const isChecked = state.checked;
                    const isBeingDragged = draggedIndex === index;
                    const isDragTarget = dragOverIndex === index;

                    return (
                      <tr
                        key={item.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', String(index));
                          setDraggedIndex(index);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverIndex !== index) setDragOverIndex(index);
                        }}
                        onDragLeave={() => {
                          if (dragOverIndex === index) setDragOverIndex(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleDropRow(index);
                        }}
                        onDragEnd={() => {
                          setDraggedIndex(null);
                          setDragOverIndex(null);
                        }}
                        className={`transition-colors group ${
                          isBeingDragged 
                            ? 'opacity-40 bg-blue-100/60 dark:bg-blue-950/40' 
                            : isDragTarget 
                            ? 'border-t-2 border-t-blue-600 bg-blue-50/80 dark:bg-blue-950/60' 
                            : index % 2 === 1 ? 'bg-slate-50/50 dark:bg-slate-800/35' : 'bg-white dark:bg-slate-900/20'
                        } hover:bg-blue-50/40 dark:hover:bg-slate-800/80`}
                      >
                        {/* Coluna de Reordenação (Arraste + Botões Subir/Descer) */}
                        <td 
                          className="py-2 px-1 text-center border-r border-slate-100 dark:border-slate-700/80 select-none w-[44px] min-w-[44px]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-center gap-0.5">
                            <div 
                              className="cursor-grab active:cursor-grabbing p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 rounded transition-colors"
                              title="Arraste para cima ou para baixo para reordenar"
                            >
                              <GripVertical className="w-3.5 h-3.5" />
                            </div>
                            <div className="flex flex-col -space-y-1">
                              <button
                                type="button"
                                disabled={index === 0}
                                onClick={() => handleMoveItem(index, 'up')}
                                className="p-0.5 text-slate-300 dark:text-slate-500 hover:text-slate-700 dark:hover:text-white disabled:opacity-20 cursor-pointer disabled:cursor-default"
                                title="Mover para cima"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={index === mensagensList.length - 1}
                                onClick={() => handleMoveItem(index, 'down')}
                                className="p-0.5 text-slate-300 dark:text-slate-500 hover:text-slate-700 dark:hover:text-white disabled:opacity-20 cursor-pointer disabled:cursor-default"
                                title="Mover para baixo"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </td>

                        {/* Última Verificação (Apenas Líderes/Admins podem marcar OK; exibe ícone redondo + dd/mm) */}
                        <td className="py-2 px-2 text-center border-r border-slate-100 dark:border-slate-700/80 whitespace-nowrap w-[135px] min-w-[135px]">
                          {(() => {
                            const verif = parseVerificationInfo(item.ultimo_check, selectedDate);

                            return (
                              <div className="flex items-center justify-center gap-1.5 min-h-[26px]">
                                {/* Quando já foi verificado: exibe o ícone redondo correspondente aos dias + data dd/mm */}
                                {verif.state !== 'blank' && (
                                  <div
                                    className="inline-flex items-center gap-1.5"
                                    title={
                                      verif.state === 'green'
                                        ? `Verificado em ${verif.ddMm} (${verif.diffDays === 0 ? 'Hoje' : `há ${verif.diffDays} dia(s)`} • Em dia)`
                                        : verif.state === 'warning'
                                        ? `Atenção: Verificado em ${verif.ddMm} (há ${verif.diffDays} dias • Entre 5 e 7 dias)`
                                        : `Vencido: Verificado em ${verif.ddMm} (há ${verif.diffDays} dias • Mais de 7 dias)`
                                    }
                                  >
                                    {/* Ícone Redondo de Status */}
                                    {verif.state === 'green' ? (
                                      <span className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-2xs shrink-0">
                                        <Check className="w-3 h-3 stroke-[3.2]" />
                                      </span>
                                    ) : verif.state === 'warning' ? (
                                      <span className="w-5 h-5 rounded-full bg-amber-500 text-white flex items-center justify-center font-black text-[11px] leading-none shadow-2xs shrink-0">
                                        !
                                      </span>
                                    ) : (
                                      <span className="w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center shadow-2xs shrink-0">
                                        <span className="w-2.5 h-[2.5px] bg-white rounded-full block" />
                                      </span>
                                    )}

                                    {/* Data no formato dd/mm ao lado */}
                                    <span
                                      className={`text-xs font-extrabold tracking-tight ${
                                        verif.state === 'green'
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : verif.state === 'warning'
                                          ? 'text-amber-700 dark:text-amber-400'
                                          : 'text-red-600 dark:text-red-400'
                                      }`}
                                    >
                                      {verif.ddMm}
                                    </span>
                                  </div>
                                )}

                                {/* Botão de OK exclusivo para Líderes de Setor / Admins */}
                                {isLeaderOrAdmin && (
                                  <div className="flex items-center gap-0.5">
                                    {(verif.state === 'blank' || verif.state !== 'green') ? (
                                      <button
                                        type="button"
                                        onClick={() => handleLeaderVerifyMessage(item, false)}
                                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold border transition-all cursor-pointer flex items-center gap-0.5 ${
                                          verif.state === 'blank'
                                            ? 'opacity-35 group-hover:opacity-100 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 border-slate-200 dark:border-slate-700 hover:border-emerald-300'
                                            : 'bg-emerald-50 dark:bg-emerald-950/70 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white border-emerald-200 dark:border-emerald-800'
                                        }`}
                                        title="Verificar mensagem hoje (Exclusivo para Líderes)"
                                      >
                                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                                        <span>OK</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleLeaderVerifyMessage(item, false)}
                                        className="opacity-0 group-hover:opacity-100 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 text-slate-500 dark:text-slate-400 hover:text-white transition-all cursor-pointer"
                                        title="Atualizar verificação para hoje"
                                      >
                                        OK
                                      </button>
                                    )}

                                    {verif.state !== 'blank' && (
                                      <button
                                        type="button"
                                        onClick={() => handleLeaderVerifyMessage(item, true)}
                                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition-opacity cursor-pointer"
                                        title="Deixar espaço em branco (Limpar verificação)"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Tipo */}
                        <td className="py-2.5 px-2 text-center border-r border-slate-100 dark:border-slate-700/80 whitespace-nowrap w-[95px] min-w-[95px]">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold text-[10px] tracking-wider uppercase border ${
                              item.tipo.includes('STATUS')
                                ? 'bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70'
                                : 'bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800/70'
                            }`}
                          >
                            {item.tipo}
                          </span>
                        </td>

                        {/* Mensagens (Clicável para abrir visualizador de anexo + texto + copiar) */}
                        <td 
                          className="py-2.5 px-3 border-r border-slate-100 dark:border-slate-700/80 cursor-pointer group/cell hover:bg-blue-50/70 dark:hover:bg-slate-800/90 transition-colors min-w-[180px]"
                          onClick={() => openDetailModal(item)}
                          title="Clique para abrir o comunicado, ver imagem e copiar texto"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-900 dark:text-slate-100 group-hover/cell:text-blue-600 dark:group-hover/cell:text-blue-400 transition-colors text-xs">
                                {item.mensagem}
                              </span>
                              {item.imagem_url && item.imagem_url_2 ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold border border-indigo-200 dark:border-indigo-800/70 shrink-0">
                                  <ImageIcon className="w-3 h-3" />
                                  <span>2 Imagens</span>
                                </span>
                              ) : (item.imagem_url || item.imagem_url_2) ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 text-[10px] font-bold border border-blue-200 dark:border-blue-800/70 shrink-0">
                                  <ImageIcon className="w-3 h-3" />
                                  <span>Imagem</span>
                                </span>
                              ) : null}
                              {item.texto_completo && item.texto_completo !== item.mensagem && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold border border-emerald-200 dark:border-emerald-800/70 shrink-0">
                                  <FileText className="w-3 h-3" />
                                  <span>Texto</span>
                                </span>
                              )}
                            </div>

                            <div className="opacity-0 group-hover/cell:opacity-100 transition-opacity flex items-center gap-1 text-[10px] font-semibold text-blue-600 dark:text-blue-300 bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-700 shadow-2xs shrink-0">
                              <Eye className="w-3 h-3" />
                              <span>Abrir</span>
                            </div>
                          </div>
                        </td>

                        {/* Horário */}
                        <td className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-300 font-semibold border-r border-slate-100 dark:border-slate-700/80 whitespace-nowrap w-[85px] min-w-[85px]">
                          <div className="flex items-center justify-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            <span>{item.horario}</span>
                          </div>
                        </td>

                        {/* Checkbox Interativo */}
                        <td className="py-2.5 px-1 text-center border-r border-slate-100 dark:border-slate-700/80 w-[52px] min-w-[52px]">
                          <button
                            type="button"
                            onClick={() => handleToggleCheck(item.id)}
                            className={`w-6 h-6 rounded-md border flex items-center justify-center mx-auto transition-all cursor-pointer ${
                              isChecked
                                ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                                : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 hover:border-blue-500'
                            }`}
                          >
                            {isChecked && <Check className="w-4 h-4 stroke-[3]" />}
                          </button>
                        </td>

                        {/* Horário Check / Envio (Exibe horário, quem marcou ou calendário suspenso de dias) */}
                        <td className="py-2.5 px-2 text-center border-r border-slate-100 dark:border-slate-700/80 whitespace-nowrap w-[160px] min-w-[150px]">
                          {(() => {
                            const schedInfo = isMessageScheduledForDate(item, selectedDate);
                            const cleanObs = schedInfo.badgeLabel || getCleanObsDisplay(item.obs);
                            if (isChecked) {
                              return (
                                <span className="text-emerald-700 dark:text-emerald-400 font-bold text-xs">
                                  ✓ {state.horario_envio} {state.enviado_por && `(${state.enviado_por})`}
                                </span>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={(e) => openRowCalendarPopover(e, item)}
                                className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer border max-w-full ${
                                  !schedInfo.shouldRing
                                    ? 'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/80'
                                    : cleanObs
                                    ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70 hover:bg-amber-100'
                                    : 'bg-slate-50 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border-dashed border-slate-200 dark:border-slate-700 hover:text-blue-600 hover:border-blue-300'
                                }`}
                                title="Clique para abrir o calendário suspenso e escolher os dias da semana ou datas do mês"
                              >
                                {!schedInfo.shouldRing ? (
                                  <>
                                    <BellOff className="w-3 h-3 shrink-0 text-rose-500" />
                                    <span className="truncate">{cleanObs || 'Silenciado hoje'}</span>
                                  </>
                                ) : cleanObs ? (
                                  <>
                                    <Calendar className="w-3 h-3 shrink-0 text-amber-600 dark:text-amber-400" />
                                    <span className="truncate">{cleanObs}</span>
                                  </>
                                ) : (
                                  <>
                                    <Calendar className="w-3 h-3 shrink-0" />
                                    <span>Dias / Silenciar</span>
                                  </>
                                )}
                              </button>
                            );
                          })()}
                        </td>

                        {/* Ações: Visualizar/Copiar, Calendário de Dias, Editar e Excluir */}
                        <td className="py-2 px-1 text-center whitespace-nowrap w-[125px] min-w-[125px]">
                          <div className="flex items-center justify-center gap-1">
                            {(item.imagem_url || item.imagem_url_2 || item.texto_completo) && (
                              <button
                                type="button"
                                onClick={() => handleSequentialCopyItem(item)}
                                className="w-7 h-7 flex items-center justify-center hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 rounded-lg transition-colors cursor-pointer"
                                title={
                                  item.imagem_url && item.imagem_url_2
                                    ? 'Copiar Pacote Completo (1ª Imagem + Texto + 2ª Imagem) para colar de uma só vez no WhatsApp'
                                    : 'Copiar Imagem + Texto juntos para colar no WhatsApp'
                                }
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => openRowCalendarPopover(e, item)}
                              className="w-7 h-7 flex items-center justify-center hover:bg-amber-100 dark:hover:bg-amber-950/70 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 rounded-lg transition-colors cursor-pointer"
                              title="Calendário Suspenso: Marcar dias da semana (ex: Quarta-feira) ou datas para evitar tocar"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => openDetailModal(item)}
                              className="w-7 h-7 flex items-center justify-center hover:bg-blue-100 dark:hover:bg-blue-950/70 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 rounded-lg transition-colors cursor-pointer"
                              title="Visualizar comunicado e copiar"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => openEditModal(item)}
                              className="w-7 h-7 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg transition-colors cursor-pointer"
                              title="Editar Configurações da Mensagem"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteMessage(item)}
                              className="w-7 h-7 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-950/70 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg transition-colors cursor-pointer"
                              title="Remover Mensagem"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* CALENDÁRIO SUSPENSO FLUTUANTE DE DIAS DA MENSAGEM (DIRETO NA TABELA) */}
      {calendarPopover && typeof document !== 'undefined' && createPortal(
        <div
          ref={calendarPopoverRef}
          style={{
            top: `${calendarPopover.top}px`,
            left: `${calendarPopover.left}px`
          }}
          className="fixed z-[99999] w-[340px] bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-3.5 animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="min-w-0 pr-2">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400 flex items-center gap-1">
                <Calendar className="w-3 h-3" />
                <span>Calendário de Dias da Mensagem</span>
              </div>
              <div className="text-xs font-bold text-slate-900 dark:text-white truncate mt-0.5">
                {calendarPopover.item.mensagem} ({calendarPopover.item.horario})
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCalendarPopover(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <MessageDaysCalendarPicker
            rawObs={calendarPopover.item.obs || ''}
            referenceDate={selectedDate}
            compact
            onChange={(newVal) => {
              setCalendarPopover(prev => prev ? { ...prev, item: { ...prev.item, obs: newVal } } : null);
              handleQuickSaveMessageDays(calendarPopover.item, newVal);
            }}
            onClose={() => {
              setShareFeedbackMsg(`Dias de "${calendarPopover.item.mensagem}" atualizados!`);
              setTimeout(() => setShareFeedbackMsg(''), 3000);
              setCalendarPopover(null);
            }}
          />
        </div>,
        document.body
      )}

      {/* MODAL DE ADICIONAR / EDITAR MENSAGEM */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 dark:border-slate-700 animate-in fade-in zoom-in-95 duration-200 my-4 max-h-[92vh] flex flex-col">
            <div className="bg-[#0B2238] px-6 py-4 flex items-center justify-between text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-5 h-5 text-emerald-400" />
                <h3 className="font-bold text-base">
                  {editingItem ? 'Editar Mensagem' : `Adicionar Mensagem (${selectedBase})`}
                </h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-300 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveModalMessage} className="p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Mensagem / Assunto *
                </label>
                <input
                  type="text"
                  required
                  value={formMensagem}
                  onChange={e => setFormMensagem(e.target.value)}
                  placeholder="Ex: BOM DIA, ADIANTAMENTO, REGULARIZE O MEI"
                  className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-[#0f172a] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-all"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Horário Programado *
                  </label>
                  <input
                    type="text"
                    required
                    value={formHorario}
                    onChange={e => setFormHorario(e.target.value)}
                    placeholder="Ex: 07:00, 14:30"
                    className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-[#0f172a] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Tipo de Envio
                  </label>
                  <select
                    value={formTipo}
                    onChange={e => setFormTipo(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-[#0f172a] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-all cursor-pointer"
                  >
                    <option value="GRUPO">GRUPO</option>
                    <option value="STATUS">STATUS</option>
                    <option value="GRUPO + STATUS">GRUPO + STATUS</option>
                  </select>
                </div>
              </div>

              {isLeaderOrAdmin && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1 flex items-center justify-between">
                    <span>Última Verificação (Exclusivo Líder)</span>
                    {formUltimoCheck && (
                      <button
                        type="button"
                        onClick={() => setFormUltimoCheck('')}
                        className="text-[10px] text-rose-500 hover:underline cursor-pointer"
                      >
                        Deixar em branco
                      </button>
                    )}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={formUltimoCheck.startsWith('VERIF:') ? formUltimoCheck.slice(6) : ''}
                      onChange={e => setFormUltimoCheck(e.target.value ? `VERIF:${e.target.value}` : '')}
                      className="flex-1 bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setFormUltimoCheck(`VERIF:${selectedDate}`)}
                      className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                      <span>Verificar Hoje</span>
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1.5 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
                  <span>Calendário de Dias (Evitar tocar ou programar dias no mês)</span>
                </label>
                <MessageDaysCalendarPicker
                  rawObs={formObs}
                  referenceDate={selectedDate}
                  onChange={newVal => setFormObs(newVal)}
                />
              </div>

              {/* Anexo de 1ª Imagem (Arrastar e Soltar, Colar Ctrl+V, Arquivo ou URL) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                    <span>1ª Imagem (Enviada com o Texto)</span>
                  </span>
                  {formImagemUrl && (
                    <button
                      type="button"
                      onClick={() => setFormImagemUrl('')}
                      className="text-[10px] text-red-500 hover:underline cursor-pointer"
                    >
                      Remover 1ª Imagem
                    </button>
                  )}
                </label>

                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragOverSlot !== 'form1') setDragOverSlot('form1');
                  }}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot('form1');
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverSlot(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot(null);
                    const file = extractDroppedImageFile(e);
                    if (file) {
                      handleUploadFormImage(file, 1);
                    } else {
                      const droppedUrl = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
                      if (droppedUrl && /^https?:\/\//i.test(droppedUrl.trim())) {
                        setFormImagemUrl(droppedUrl.trim());
                      }
                    }
                  }}
                  className={`block w-full rounded-xl border-2 border-dashed p-3 text-center transition-all cursor-pointer ${
                    dragOverSlot === 'form1'
                      ? 'border-blue-500 bg-blue-50/90 dark:bg-blue-500/20 scale-[1.01] shadow-sm'
                      : formImagemUrl
                      ? 'border-blue-200 dark:border-blue-500/40 bg-slate-50/80 dark:bg-[#0f172a] hover:border-blue-400'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0f172a] hover:border-blue-400 hover:bg-blue-50/30 dark:hover:bg-blue-500/5'
                  }`}
                >
                  <input
                    type="file"
                    accept="image/*"
                    disabled={isUploadingFormImage1}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleUploadFormImage(file, 1);
                      e.target.value = '';
                    }}
                  />
                  {isUploadingFormImage1 ? (
                    <div className="py-3 flex flex-col items-center justify-center gap-1.5 text-blue-600 dark:text-blue-400">
                      <Upload className="w-5 h-5 animate-bounce" />
                      <span className="text-xs font-bold">Enviando 1ª imagem...</span>
                    </div>
                  ) : formImagemUrl ? (
                    <div className="flex flex-col items-center gap-2">
                      <img src={formImagemUrl} alt="Pré-visualização 1" className="max-h-28 object-contain rounded-lg shadow-xs" />
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {dragOverSlot === 'form1' ? 'Solte para trocar a 1ª imagem!' : 'Arraste outra imagem aqui ou clique para trocar'}
                      </span>
                    </div>
                  ) : (
                    <div className="py-2.5 flex flex-col items-center justify-center gap-1">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                        dragOverSlot === 'form1'
                          ? 'bg-blue-600 text-white'
                          : 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400'
                      }`}>
                        <Upload className="w-4 h-4" />
                      </div>
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200 mt-0.5">
                        {dragOverSlot === 'form1' ? 'Solte a 1ª imagem aqui!' : 'Arraste e solte a 1ª imagem aqui'}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500">
                        ou clique para escolher arquivo • também aceita <span className="font-semibold">Ctrl+V</span>
                      </p>
                    </div>
                  )}
                </label>

                <input
                  type="text"
                  value={formImagemUrl}
                  onChange={e => setFormImagemUrl(e.target.value)}
                  placeholder="Ou cole a URL direta da 1ª imagem (opcional)..."
                  className="mt-1.5 w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-[#0f172a] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-all"
                />
              </div>

              {/* Anexo de 2ª Imagem (Opcional - Arrastar e Soltar, Colar Ctrl+V, Arquivo ou URL) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-amber-500" />
                    <span>2ª Imagem Opcional (Vai junto no mesmo Ctrl+V)</span>
                  </span>
                  {formImagemUrl2 && (
                    <button
                      type="button"
                      onClick={() => setFormImagemUrl2('')}
                      className="text-[10px] text-red-500 hover:underline cursor-pointer"
                    >
                      Remover 2ª Imagem
                    </button>
                  )}
                </label>

                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragOverSlot !== 'form2') setDragOverSlot('form2');
                  }}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot('form2');
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverSlot(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot(null);
                    const file = extractDroppedImageFile(e);
                    if (file) {
                      handleUploadFormImage(file, 2);
                    } else {
                      const droppedUrl = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
                      if (droppedUrl && /^https?:\/\//i.test(droppedUrl.trim())) {
                        setFormImagemUrl2(droppedUrl.trim());
                      }
                    }
                  }}
                  className={`block w-full rounded-xl border-2 border-dashed p-3 text-center transition-all cursor-pointer ${
                    dragOverSlot === 'form2'
                      ? 'border-amber-500 bg-amber-50/90 dark:bg-amber-500/20 scale-[1.01] shadow-sm'
                      : formImagemUrl2
                      ? 'border-amber-200 dark:border-amber-500/40 bg-amber-50/30 dark:bg-[#0f172a] hover:border-amber-400'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0f172a] hover:border-amber-400 hover:bg-amber-50/30 dark:hover:bg-amber-500/5'
                  }`}
                >
                  <input
                    type="file"
                    accept="image/*"
                    disabled={isUploadingFormImage2}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleUploadFormImage(file, 2);
                      e.target.value = '';
                    }}
                  />
                  {isUploadingFormImage2 ? (
                    <div className="py-3 flex flex-col items-center justify-center gap-1.5 text-amber-600 dark:text-amber-400">
                      <Upload className="w-5 h-5 animate-bounce" />
                      <span className="text-xs font-bold">Enviando 2ª imagem...</span>
                    </div>
                  ) : formImagemUrl2 ? (
                    <div className="flex flex-col items-center gap-2">
                      <img src={formImagemUrl2} alt="Pré-visualização 2" className="max-h-28 object-contain rounded-lg shadow-xs" />
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {dragOverSlot === 'form2' ? 'Solte para trocar a 2ª imagem!' : 'Arraste outra imagem aqui ou clique para trocar'}
                      </span>
                    </div>
                  ) : (
                    <div className="py-2 flex flex-col items-center justify-center gap-1">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                        dragOverSlot === 'form2'
                          ? 'bg-amber-500 text-white'
                          : 'bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      }`}>
                        <Upload className="w-4 h-4" />
                      </div>
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200 mt-0.5">
                        {dragOverSlot === 'form2' ? 'Solte a 2ª imagem aqui!' : 'Arraste e solte a 2ª imagem aqui (opcional)'}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500">
                        ou clique para escolher arquivo
                      </p>
                    </div>
                  )}
                </label>

                <input
                  type="text"
                  value={formImagemUrl2}
                  onChange={e => setFormImagemUrl2(e.target.value)}
                  placeholder="Ou cole a URL direta da 2ª imagem (opcional)..."
                  className="mt-1.5 w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-amber-500 focus:bg-white dark:focus:bg-[#0f172a] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-all"
                />
              </div>

              {/* Texto Completo / Mensagem para Disparo */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Texto Completo do Comunicado (Opcional - WhatsApp / Status)</span>
                </label>
                <textarea
                  rows={3}
                  value={formTextoCompleto}
                  onChange={e => setFormTextoCompleto(e.target.value)}
                  placeholder="Texto a ser copiado pelos operadores no momento do envio..."
                  className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs font-medium text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-[#0f172a] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-all resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-xs transition-all cursor-pointer"
                >
                  {editingItem ? 'Salvar Alterações' : 'Adicionar à Base'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DEDICADO: VISUALIZADOR DE COMUNICADO (ATÉ 2 IMAGENS + TEXTO + COPIAR SEQUENCIAL) */}
      {selectedItemForDetail && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl max-w-3xl w-full overflow-hidden border border-slate-200 dark:border-slate-700 animate-in fade-in zoom-in-95 duration-150 my-6 flex flex-col max-h-[92vh]">
            
            {/* Cabeçalho do Modal */}
            <div className="bg-[#0B2238] px-6 py-4 flex items-center justify-between text-white shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600/30 border border-blue-400/40 flex items-center justify-center text-blue-300 shrink-0">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-base text-white tracking-tight">
                      {selectedItemForDetail.mensagem}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-500/20 text-blue-300 border border-blue-400/30">
                      {selectedItemForDetail.tipo}
                    </span>
                    {detailImage && detailImage2 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-400/30">
                        2 Imagens + Texto (1 Único Ctrl+V)
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Programado para às <strong className="text-white">{selectedItemForDetail.horario}</strong> • Base {selectedBase}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItemForDetail(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Conteúdo com Scroll */}
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              
              {/* SEÇÃO 1: IMAGENS DO COMUNICADO (SUPORTE A 1 OU 2 IMAGENS) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* CARD DA 1ª IMAGEM (ENVIADA COM O TEXTO) */}
                <div
                  className="flex flex-col"
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragOverSlot !== 'detail1') setDragOverSlot('detail1');
                  }}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot('detail1');
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverSlot(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot(null);
                    const file = extractDroppedImageFile(e);
                    if (file) {
                      handleUploadImage(file, 1);
                    } else {
                      const droppedUrl = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
                      if (droppedUrl && /^https?:\/\//i.test(droppedUrl.trim())) {
                        setDetailImage(droppedUrl.trim());
                      }
                    }
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-blue-600" />
                      <span>1ª Imagem (Com Legenda)</span>
                    </label>
                    {detailImage && (
                      <span className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Anexada
                      </span>
                    )}
                  </div>

                  {detailImage ? (
                    <div className={`flex-1 flex flex-col items-center justify-between rounded-2xl p-3.5 gap-3 border transition-all ${
                      dragOverSlot === 'detail1'
                        ? 'bg-blue-50/80 dark:bg-blue-500/20 border-2 border-dashed border-blue-500 scale-[1.01]'
                        : 'bg-slate-900/5 dark:bg-[#0f172a] border-slate-200 dark:border-slate-700'
                    }`}>
                      <div className="relative group max-h-56 w-full flex items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-900">
                        <img
                          src={detailImage}
                          alt={`${selectedItemForDetail.mensagem} - 1ª Imagem`}
                          className="max-h-56 w-auto max-w-full object-contain mx-auto rounded-lg shadow-sm"
                        />
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap justify-center pt-1">
                        <button
                          type="button"
                          onClick={() => handleCopyAllToClipboard(detailImage, detailText, detailImage2)}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs border ${
                            isCopiedImage 
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700'
                          }`}
                          title="Copiar tudo para colar no WhatsApp"
                        >
                          <Copy className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{detailImage2 ? 'Copiar Tudo' : 'Copiar 1ª + Texto'}</span>
                        </button>

                        <label className="px-3 py-1.5 bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer shadow-2xs">
                          <Upload className="w-3.5 h-3.5 text-slate-500" />
                          <span>{isUploadingDetailImage ? 'Enviando...' : 'Trocar'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isUploadingDetailImage}
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleUploadImage(file, 1);
                            }}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => setDetailImage('')}
                          className="px-2.5 py-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-xl text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                          title="Remover 1ª imagem"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className={`flex-1 border-2 border-dashed rounded-2xl p-5 text-center transition-all flex flex-col items-center justify-center gap-2.5 ${
                      dragOverSlot === 'detail1'
                        ? 'border-blue-500 bg-blue-50/90 dark:bg-blue-500/20 scale-[1.01]'
                        : 'border-slate-200 dark:border-slate-700 hover:border-blue-400 bg-slate-50/50 dark:bg-[#0f172a] hover:bg-blue-50/20 dark:hover:bg-blue-500/5'
                    }`}>
                      <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center border border-blue-100 dark:border-blue-500/30">
                        <ImageIcon className="w-5 h-5 stroke-[1.5]" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          {dragOverSlot === 'detail1' ? 'Solte a 1ª imagem aqui!' : 'Arraste e solte a 1ª imagem aqui'}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Selecione um arquivo, arraste ou cole com Ctrl+V
                        </p>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap justify-center">
                        <label className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{isUploadingDetailImage ? 'Enviando...' : 'Selecionar 1ª Imagem'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isUploadingDetailImage}
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleUploadImage(file, 1);
                            }}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => {
                            const url = prompt('Cole o link direto da 1ª imagem (https://...):');
                            if (url && url.trim()) setDetailImage(url.trim());
                          }}
                          className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                        >
                          URL
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* CARD DA 2ª IMAGEM (OPCIONAL - ENVIADA JUNTO NO MESMO CTRL+V) */}
                <div
                  className="flex flex-col"
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragOverSlot !== 'detail2') setDragOverSlot('detail2');
                  }}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot('detail2');
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverSlot(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlot(null);
                    const file = extractDroppedImageFile(e);
                    if (file) {
                      handleUploadImage(file, 2);
                    } else {
                      const droppedUrl = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
                      if (droppedUrl && /^https?:\/\//i.test(droppedUrl.trim())) {
                        setDetailImage2(droppedUrl.trim());
                      }
                    }
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-amber-500" />
                      <span>2ª Imagem (Opcional • Vai Junto)</span>
                    </label>
                    {detailImage2 && (
                      <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        1 Único Ctrl+V
                      </span>
                    )}
                  </div>

                  {detailImage2 ? (
                    <div className={`flex-1 flex flex-col items-center justify-between rounded-2xl p-3.5 gap-3 border transition-all ${
                      dragOverSlot === 'detail2'
                        ? 'bg-amber-50/80 dark:bg-amber-500/20 border-2 border-dashed border-amber-500 scale-[1.01]'
                        : 'bg-amber-500/5 dark:bg-[#0f172a] border-amber-200/80 dark:border-amber-500/30'
                    }`}>
                      <div className="relative group max-h-56 w-full flex items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-900">
                        <img
                          src={detailImage2}
                          alt={`${selectedItemForDetail.mensagem} - 2ª Imagem`}
                          className="max-h-56 w-auto max-w-full object-contain mx-auto rounded-lg shadow-sm"
                        />
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap justify-center pt-1">
                        <button
                          type="button"
                          onClick={() => handleCopySoloImageToClipboard(detailImage2)}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs border ${
                            isCopiedImage2
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500'
                          }`}
                          title="Copiar apenas a 2ª Imagem avulsa"
                        >
                          {isCopiedImage2 ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{isCopiedImage2 ? '2ª Imagem Copiada!' : 'Só 2ª Img'}</span>
                        </button>

                        <label className="px-3 py-1.5 bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer shadow-2xs">
                          <Upload className="w-3.5 h-3.5 text-slate-500" />
                          <span>{isUploadingDetailImage2 ? 'Enviando...' : 'Trocar'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isUploadingDetailImage2}
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleUploadImage(file, 2);
                            }}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => setDetailImage2('')}
                          className="px-2.5 py-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-xl text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                          title="Remover 2ª imagem"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className={`flex-1 border-2 border-dashed rounded-2xl p-5 text-center transition-all flex flex-col items-center justify-center gap-2.5 ${
                      dragOverSlot === 'detail2'
                        ? 'border-amber-500 bg-amber-50/90 dark:bg-amber-500/20 scale-[1.01]'
                        : 'border-slate-200 dark:border-slate-700 hover:border-amber-400 bg-slate-50/50 dark:bg-[#0f172a] hover:bg-amber-50/20 dark:hover:bg-amber-500/5'
                    }`}>
                      <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-100 dark:border-amber-500/30">
                        <Plus className="w-5 h-5 stroke-[2]" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          {dragOverSlot === 'detail2' ? 'Solte a 2ª imagem aqui!' : 'Arraste e solte a 2ª imagem (Opcional)'}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Enviada junto com a 1ª Imagem + Texto em um único Ctrl+V
                        </p>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap justify-center">
                        <label className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{isUploadingDetailImage2 ? 'Enviando...' : 'Selecionar 2ª Imagem'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isUploadingDetailImage2}
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleUploadImage(file, 2);
                            }}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => {
                            const url = prompt('Cole o link direto da 2ª imagem (https://...):');
                            if (url && url.trim()) setDetailImage2(url.trim());
                          }}
                          className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                        >
                          URL
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* SEÇÃO 2: ESPAÇO PARA O TEXTO DA MENSAGEM */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-emerald-600" />
                    <span>Texto do Comunicado (WhatsApp / Status)</span>
                  </label>
                  <span className="text-[11px] text-slate-400 font-medium">
                    {detailText.length} caracteres
                  </span>
                </div>

                <textarea
                  rows={6}
                  value={detailText}
                  onChange={(e) => setDetailText(e.target.value)}
                  placeholder="Digite aqui o texto detalhado da mensagem para envio..."
                  className="w-full bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 text-xs font-medium text-slate-800 dark:text-slate-100 leading-relaxed outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-[#0f172a] transition-all resize-y shadow-2xs font-mono"
                />
              </div>

            </div>

            {/* Barra de Ações Inferior com Botão de Copiar Tudo em 1 Clique */}
            <div className="bg-slate-50 dark:bg-[#0f172a] border-t border-slate-200 dark:border-slate-700 px-6 py-3.5 flex items-center justify-between flex-wrap gap-3 shrink-0">
              <div className="flex items-center gap-2">
                {/* Botão de Marcar Check */}
                <button
                  type="button"
                  onClick={() => handleToggleCheck(selectedItemForDetail.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                    checksMap[selectedItemForDetail.id]?.checked
                      ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700'
                  }`}
                  title="Marcar ou desmarcar o check de hoje desta mensagem"
                >
                  <CheckCircle2 className={`w-3.5 h-3.5 ${checksMap[selectedItemForDetail.id]?.checked ? 'text-emerald-600' : 'text-slate-400'}`} />
                  <span>
                    {checksMap[selectedItemForDetail.id]?.checked 
                      ? `Enviado às ${checksMap[selectedItemForDetail.id]?.horario_envio}` 
                      : 'Marcar como Enviado'}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Botão Salvar Alterações */}
                <button
                  type="button"
                  onClick={handleSaveDetailModal}
                  disabled={isSavingDetail}
                  className="px-4 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs"
                  title="Salvar o texto e as imagens permanentemente para esta mensagem"
                >
                  {isSavingDetail ? 'Salvando...' : 'Salvar Alterações'}
                </button>

                {/* Botão Único de Copiar Tudo (1 ou 2 Imagens + Texto em 1 Único Ctrl+V) */}
                {(detailImage || detailImage2 || detailText) && (
                  <button
                    type="button"
                    onClick={() => handleSequentialCopyItem(selectedItemForDetail, detailImage, detailImage2, detailText)}
                    className="px-5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer shadow-xs bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95"
                    title="Copia tudo de uma vez para enviar no WhatsApp com um único Ctrl+V"
                  >
                    {isCopiedAll ? (
                      <>
                        <Check className="w-4 h-4 stroke-[3]" />
                        <span>
                          {detailImage && detailImage2
                            ? 'Copiado (2 Imagens + Texto)!'
                            : 'Copiado (Imagem + Texto)!'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>
                          {detailImage && detailImage2
                            ? 'Copiar Tudo (2 Imagens + Texto)'
                            : 'Copiar Imagem + Texto'}
                        </span>
                      </>
                    )}
                  </button>
                )}

                {/* Botão Copiar Texto em Destaque */}
                <button
                  type="button"
                  onClick={() => {
                    handleCopyTextToClipboard(detailText);
                    if (selectedItemForDetail) {
                      const normTime = normalizeTime(selectedItemForDetail.horario);
                      const key = `${selectedDate}_${selectedBase}_${selectedItemForDetail.id}_${normTime}`;
                      dismissAlarm(key, selectedItemForDetail.id);
                    }
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-95 ${
                    isCopiedText
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                  title="Copiar apenas o texto para colar no WhatsApp"
                >
                  {isCopiedText ? (
                    <>
                      <Check className="w-4 h-4 stroke-[3]" />
                      <span>Texto Copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Só Texto</span>
                    </>
                  )}
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* =========================================================================
          POPUP DE ALARME DE HORÁRIO DE ENVIO DE MENSAGEM (COM COR POR REGIÃO)
          ========================================================================= */}
      {activeAlarmItem && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[99999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-300">
          <div
            className={`bg-white dark:bg-[#1e293b] rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border-2 animate-in zoom-in-95 duration-200 ${
              selectedBase === 'Sumarezinho'
                ? 'border-blue-500'
                : selectedBase === 'Recreio'
                ? 'border-emerald-500'
                : 'border-violet-500'
            }`}
          >
            {/* Top Banner de Alarme Colorido por Região */}
            <div
              className={`px-6 py-4 flex items-center justify-between text-white ${
                selectedBase === 'Sumarezinho'
                  ? 'bg-gradient-to-r from-blue-600 via-blue-700 to-indigo-800'
                  : selectedBase === 'Recreio'
                  ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-800'
                  : 'bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-900'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center border border-white/30 animate-bounce shrink-0">
                  <BellRing className="w-6 h-6 text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-black uppercase tracking-wider bg-white text-slate-900 px-2.5 py-0.5 rounded-full shadow-xs">
                      📍 REGIÃO: {selectedBase.toUpperCase()}
                    </span>
                    <span className="text-[10px] font-black uppercase tracking-widest bg-black/30 px-2 py-0.5 rounded-full">
                      Alarme de Envio
                    </span>
                  </div>
                  <h3 className="text-lg font-black tracking-tight text-white mt-1">
                    Está na Hora de Enviar!
                  </h3>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={stopAlarmSound}
                  className="p-2 rounded-xl bg-white/20 hover:bg-white/30 text-white transition-colors cursor-pointer"
                  title="Silenciar áudio do alarme"
                >
                  <VolumeX className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => dismissAlarm(activeAlarmItem.alarmKey, activeAlarmItem.item.id)}
                  className="p-2 rounded-xl bg-white/20 hover:bg-white/30 text-white transition-colors cursor-pointer"
                  title="Fechar / Dispensar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Corpo do Alarme */}
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-2xl p-4">
                <div>
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Comunicado Programado
                  </span>
                  <span className="text-base font-black text-slate-900 dark:text-white">
                    {activeAlarmItem.item.mensagem}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    Horário
                  </span>
                  <span className="text-lg font-black text-blue-600 dark:text-blue-400 flex items-center gap-1 justify-end">
                    <Clock className="w-4 h-4" />
                    {activeAlarmItem.item.horario}
                  </span>
                </div>
              </div>

              {/* Preview de 1 ou 2 Imagens caso existam */}
              {(activeAlarmItem.item.imagem_url || activeAlarmItem.item.imagem_url_2) && (
                <div className={`grid gap-3 ${activeAlarmItem.item.imagem_url && activeAlarmItem.item.imagem_url_2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {activeAlarmItem.item.imagem_url && (
                    <div className="relative rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-900 max-h-44 flex items-center justify-center">
                      <img
                        src={activeAlarmItem.item.imagem_url}
                        alt="Preview 1ª Imagem"
                        className="max-h-44 w-full object-contain"
                      />
                      <div className="absolute top-2 left-2 bg-black/65 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                        <ImageIcon className="w-3 h-3" />
                        <span>{activeAlarmItem.item.imagem_url_2 ? '1ª Img (Com Texto)' : 'Imagem Anexada'}</span>
                      </div>
                    </div>
                  )}
                  {activeAlarmItem.item.imagem_url_2 && (
                    <div className="relative rounded-2xl border border-amber-300 dark:border-amber-500/40 overflow-hidden bg-slate-100 dark:bg-slate-900 max-h-44 flex items-center justify-center">
                      <img
                        src={activeAlarmItem.item.imagem_url_2}
                        alt="Preview 2ª Imagem"
                        className="max-h-44 w-full object-contain"
                      />
                      <div className="absolute top-2 left-2 bg-amber-600/90 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                        <ImageIcon className="w-3 h-3" />
                        <span>2ª Img (Vai Junto)</span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Preview do Texto caso exista */}
              {(activeAlarmItem.item.texto_completo || activeAlarmItem.item.mensagem) && (
                <div className="bg-slate-50 dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700 rounded-2xl p-3.5 max-h-32 overflow-y-auto">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Texto / Legenda para Envio:
                  </span>
                  <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed font-mono">
                    {activeAlarmItem.item.texto_completo || activeAlarmItem.item.mensagem}
                  </p>
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                {activeAlarmItem.item.imagem_url && activeAlarmItem.item.imagem_url_2 ? (
                  <>
                    Ao clicar em copiar, as <strong>2 imagens + o texto</strong> vão juntos para sua área de transferência para colar tudo de uma vez (<kbd className="bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-200 dark:border-slate-700">Ctrl+V</kbd>) no WhatsApp.
                  </>
                ) : (
                  <>
                    Ao clicar em copiar, a <strong>imagem e o texto</strong> vão para sua área de transferência para colar diretamente (<kbd className="bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-200 dark:border-slate-700">Ctrl+V</kbd>) no WhatsApp Web.
                  </>
                )}
              </p>
            </div>

            {/* Ações do Modal de Alarme */}
            <div className="bg-slate-50 dark:bg-[#0f172a] border-t border-slate-200 dark:border-slate-700 px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => snoozeAlarm(activeAlarmItem.alarmKey)}
                  className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  title="Lembrar novamente em 5 minutos"
                >
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  <span>Adiar 5 min</span>
                </button>
                <button
                  type="button"
                  onClick={() => dismissAlarm(activeAlarmItem.alarmKey, activeAlarmItem.item.id)}
                  className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 font-bold text-xs transition-colors cursor-pointer"
                  title="Dispensar alarme"
                >
                  Dispensar
                </button>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => handleCopyAlarmOnly(activeAlarmItem.item, activeAlarmItem.alarmKey)}
                  className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl border border-blue-200 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  title="Apenas copiar sem marcar check"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Apenas Copiar</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyAndMarkAlarm(activeAlarmItem.item, activeAlarmItem.alarmKey)}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-95 transition-all cursor-pointer"
                  title="Copiar tudo e marcar como enviado"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Copiar e Marcar Envio</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* =========================================================================
          MODAL DE INSTALAÇÃO DA EXTENSÃO WHATSAPP AUTO-LEGENDA
          ========================================================================= */}
      {isExtensionModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200">
            <div className="bg-[#0B2238] px-6 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center">
                  <Download className="w-5 h-5 text-indigo-300" />
                </div>
                <div>
                  <h3 className="text-sm font-black tracking-wide uppercase">
                    Extensão Auto-Legenda WhatsApp
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    Cole Imagem + Texto juntos com um único Ctrl+V
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsExtensionModalOpen(false)}
                className="text-slate-300 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-xl p-4 text-xs text-indigo-950 dark:text-indigo-200 leading-relaxed">
                Com esta extensão ativa no Chrome ou Edge, sempre que você clicar em <strong>Copiar</strong> no CR Task e apertar <kbd className="bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-700 font-mono font-bold">Ctrl+V</kbd> no WhatsApp Web, ela preenche a <strong>Imagem e o Texto da legenda juntos automaticamente</strong>.
              </div>

              <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200">
                <p className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                  Passo a passo para ativar (leva 30 segundos):
                </p>
                <div className="flex items-start gap-2.5 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">1</span>
                  <span>Clique no botão abaixo para baixar o arquivo <strong>extensao-crtask-whatsapp.zip</strong> e extraia ele em uma pasta no PC.</span>
                </div>
                <div className="flex items-start gap-2.5 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">2</span>
                  <span>No navegador Chrome, digite <strong>chrome://extensions</strong> na barra de endereço e ative a chave <strong>"Modo do desenvolvedor"</strong> no topo direito.</span>
                </div>
                <div className="flex items-start gap-2.5 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">3</span>
                  <span>Clique em <strong>"Carregar sem compactação"</strong>, selecione a pasta extraída e atualize a aba do WhatsApp Web (<kbd className="bg-white dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-300 dark:border-slate-600">F5</kbd>).</span>
                </div>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 px-6 py-4 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsExtensionModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 font-bold text-xs cursor-pointer"
              >
                Fechar
              </button>

              <a
                href="/extensao-crtask-whatsapp.zip"
                download="extensao-crtask-whatsapp.zip"
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-2 shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Baixar Extensão (.ZIP)</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL DE DOWNLOAD DO APLICATIVO DESKTOP WINDOWS (BANDEJA DO SISTEMA ^)
          ========================================================================= */}
      {isDesktopModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 dark:border-slate-700 animate-in zoom-in-95 duration-200">
            <div className="bg-[#0B2238] px-6 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center">
                  <Monitor className="w-5 h-5 text-emerald-300" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-black tracking-wide uppercase">
                      CR Task • Aplicativo Desktop (Windows)
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                      v{latestDesktopVersion}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Fica na bandeja do sistema (^) igual ao Slack e facilita envios no WhatsApp
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDesktopModalOpen(false)}
                className="text-slate-300 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 rounded-xl p-3.5 text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                <div className="font-black uppercase tracking-wider text-[11px] text-amber-800 dark:text-amber-300 mb-1">
                  Novidades da Versão v{latestDesktopVersion}
                </div>
                <p>{desktopReleaseSummary}</p>
              </div>

              <div className="bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 text-xs text-emerald-950 dark:text-emerald-200 leading-relaxed">
                O <strong>CR Task Desktop (.exe)</strong> transforma o sistema em um aplicativo dedicado para o PC. Ao minimizar (<kbd className="bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-700 font-mono font-bold">_</kbd>), ele vai direto para a <strong>setinha de ícones ocultos (<kbd className="bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-700 font-mono font-bold">^</kbd>) perto do relógio</strong> (igual ao Slack) e continua rodando em 2º plano sem ocupar a barra de tarefas!
              </div>

              <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200">
                <div className="flex items-start gap-2.5 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">✓</span>
                  <span><strong>Auto-Legenda Multi-Grupo no WhatsApp:</strong> Ao clicar em <strong>Copiar</strong> no CR Task e dar <kbd className="bg-white dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-300 dark:border-slate-600">Ctrl+V</kbd> no WhatsApp (Grupo 1, Grupo 2, etc.), o aplicativo cola <strong>Imagem + Legenda juntos automaticamente</strong> e impede mistura com cópias externas!</span>
                </div>
                <div className="flex items-start gap-2.5 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">✓</span>
                  <span><strong>Alarmes e Notificações Nativas:</strong> Mesmo oculto na bandeja (<kbd className="bg-white dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-300 dark:border-slate-600">^</kbd>), quando dá o horário de uma mensagem o aplicativo toca o alarme, exibe um card de notificação no canto da tela e abre a janela automaticamente.</span>
                </div>
                <div className="flex items-start gap-2.5 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">✓</span>
                  <span><strong>Aviso de Nova Versão:</strong> Sempre que sair uma atualização do App Desktop, um quadro de aviso aparece na barra lateral — basta baixar e executar por cima que ele atualiza sozinho.</span>
                </div>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 px-6 py-4 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsDesktopModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 font-bold text-xs cursor-pointer"
              >
                Fechar
              </button>

              <a
                href="/CR-Task-Desktop.exe"
                download="CR-Task-Desktop.exe"
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-2 shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{needsDesktopUpdate ? `Baixar Atualização v${latestDesktopVersion} (.EXE)` : `Baixar Aplicativo v${latestDesktopVersion} (.EXE)`}</span>
              </a>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
