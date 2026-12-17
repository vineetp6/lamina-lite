import type { Id } from './types';

let counter = 0;

/** Generates an id unique within this session (and, via the random part, across sessions). */
export function newId(prefix = 'n'): Id {
  counter += 1;
  const rand = Math.floor(Math.random() * 0xffffffff).toString(36);
  return `${prefix}_${counter.toString(36)}${rand}`;
}
