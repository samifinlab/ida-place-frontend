'use client';

import { KeyboardEvent, useRef } from 'react';
import { RecoursState } from '@/lib/types';
import { StatePill } from '@/components/exchanges/exchanges-shared';

/** Un segment du sélecteur : une des deux demandes croisées (retour client 01/12, cas 50/50). */
export interface CrossedSegment {
  id: string;
  /** « Notre demande », « Demande adverse », ou le sens « Demande CAAT → CASH » (place, commission). */
  title: string;
  /** « CAAT → CASH · 142 000 DA ». */
  detail: string;
  state: RecoursState;
  stateLabel: string;
}

/**
 * Retour client 01/12, cas 50/50 — sélecteur à deux segments en tête du fil d'échanges : chaque segment est l'une
 * des deux demandes croisées du même accident ; le segment choisi est plein (couleur principale), l'autre clair.
 * Onglets accessibles (`tablist`/`tab`, `aria-selected`, focus itinérant) : flèches gauche/droite, Début/Fin
 * changent de demande (activation immédiate, comme un clic). `panelId` : panneau commandé (`tabpanel`).
 */
export function CrossedSwitch({
  segments,
  activeId,
  onSelect,
  label,
  panelId,
}: {
  segments: CrossedSegment[];
  activeId: string;
  onSelect: (id: string) => void;
  label: string;
  panelId: string;
}) {
  const refs = useRef(new Map<string, HTMLButtonElement>());

  const move = (to: number) => {
    const target = segments[(to + segments.length) % segments.length];
    if (!target) return;
    refs.current.get(target.id)?.focus();
    if (target.id !== activeId) onSelect(target.id);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    // Deux segments : gauche et droite passent à l'autre quel que soit le sens de lecture (RTL compris).
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') move(index + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') move(index - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(segments.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div className="ex-switch" role="tablist" aria-label={label}>
      {segments.map((s, i) => {
        const selected = s.id === activeId;
        return (
          <button
            key={s.id}
            ref={(el) => {
              if (el) refs.current.set(s.id, el);
              else refs.current.delete(s.id);
            }}
            type="button"
            role="tab"
            id={`ex-switch-tab-${s.id}`}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            className={`ex-switch-seg${selected ? ' is-active' : ''}`}
            onClick={() => {
              if (!selected) onSelect(s.id);
            }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            <span className="ex-switch-text">
              <span className="ex-switch-title">{s.title}</span>
              {/* Isolé : « CAAT → CASH · 142 000 DA » garde son ordre dans une page arabe (RTL). */}
              <bdi className="ex-switch-detail">{s.detail}</bdi>
            </span>
            <StatePill state={s.state} label={s.stateLabel} />
          </button>
        );
      })}
    </div>
  );
}
