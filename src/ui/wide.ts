import { $, $$, isWide } from './shell.js';
import { looking } from './looking.js';
import { itemById } from '../practice.js';
import type { View } from './lit.js';
import type { AssistantSheet } from './assistant.js';
import type { ExerciseSheet } from './exercise.js';
import type { TuneSheet } from './item.js';

// On a wide screen the details, the screen and the chat are all there at once, so a change made in
// one has to show in the others.

const details = () => {
  const tune = document.querySelector<TuneSheet>('#sheet-root.open ws-tune-sheet');
  const exercise = document.querySelector<ExerciseSheet>('#sheet-root.open ws-exercise-sheet');
  const el = tune ?? exercise;
  return el && !el.isNew ? { el, exercise, item: tune ? tune.tune : exercise!.t } : null;
};

/** The screen was redrawn: so are the details beside it, and the chat (what can still be undone). */
export function rendered(): void {
  document.querySelector<AssistantSheet>('#chat-dock ws-assistant')?.requestUpdate();
  if (!isWide()) return;
  document.querySelector<View>('#sheet-root.open ws-wrap-up')?.requestUpdate(); // (what's ticked on Today is in it)
  const open = details();
  if (open) {
    const now = itemById(open.item.id);
    if (now !== open.item) { // deleted, or put back as it was by an undo
      const { leave, back } = looking();
      leave();
      back();
    } else if (!open.el.contains(document.activeElement)) { // (not under someone typing in it)
      open.exercise?.replan();
      open.el.refresh();
    }
  }
  changed();
}

/** Marks the card or row whose details are open. */
export function changed(): void {
  requestAnimationFrame(() => {
    const id = isWide() ? details()?.item.id : undefined;
    $$('.card, .row', $('#view')).forEach((el) => el.toggleAttribute('data-shown', !!id && (el.dataset.itemId ?? el.dataset.id) === id));
  });
}
