import { ui, $$, closeSheet } from './shell.js';
import { itemById } from '../practice.js';
import type { Id } from '../types.js';
import type { ExerciseSheet } from './exercise.js';
import type { TuneSheet } from './item.js';
import type { WrapUp } from './wrapup.js';

// What the user has on screen when they open the assistant, in words (so “this one” means
// something); and, if that's a tune's or an exercise's details, a way out of them and back.

const SCREENS: Record<string, string> = { today: 'Today', tunes: 'Library', diary: 'Diary', progress: 'Progress', settings: 'Settings' };

export interface Looking { text: string; leave: () => void; back: () => void }

export function looking(): Looking {
  const name = (id: Id | undefined) => { const t = id && itemById(id); return t ? `${t.name} (id ${t.id})` : ''; };
  const query = ui.query.trim();
  const screen = `On the ${SCREENS[ui.tab] || 'Today'} screen${ui.tab === 'tunes' ? ` (${ui.library === 'exercises' ? 'exercises' : 'tunes'}${query ? `, searching for “${query}”` : ''})` : ''}`;
  const tune = document.querySelector<TuneSheet>('#sheet-root.open ws-tune-sheet');
  const exercise = document.querySelector<ExerciseSheet>('#sheet-root.open ws-exercise-sheet');
  if (tune || exercise) {
    const id = tune ? tune.tune.id : exercise!.t.id;
    return {
      text: `${screen}${name(id) ? `, with the details of ${name(id)} open` : ''}.`,
      // (Closing one that's being made adds it, if it has a name.)
      leave: () => (exercise && !exercise.isNew ? exercise.goTo(() => {}) : closeSheet()),
      back: () => { if (itemById(id)) (tune ?? exercise!).back(); }, // (not if it's been deleted)
    };
  }
  const wrap = document.querySelector<WrapUp>('#sheet-root.open ws-wrap-up');
  if (wrap) return { text: `${screen}, with the wrap-up of today's session open.`, leave: closeSheet, back: wrap.back };
  const cards = ui.tab === 'today' ? $$('.card[aria-expanded="true"]').map((c) => name(c.dataset.itemId)).filter(Boolean) : [];
  return { text: `${screen}${cards.length ? `, with the card of ${cards.join(' and ')} open` : ''}.`, leave: () => {}, back: () => {} };
}
