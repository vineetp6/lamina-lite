import { History } from '../history/history';
import type { Command, Patch } from '../history/commands';

/** 'live' = a patch applied inside an open drag transaction; 'commit' = any recorded or reverted change. */
export type HistoryChange = 'live' | 'commit';

/** History that notifies listeners after every change, so the shell can redraw and refresh panels. */
export class ObservableHistory extends History {
  private readonly listeners = new Set<(kind: HistoryChange) => void>();

  subscribe(fn: (kind: HistoryChange) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(kind: HistoryChange): void {
    for (const fn of this.listeners) fn(kind);
  }

  override dispatch(command: Command): void { super.dispatch(command); this.emit('commit'); }
  override run(label: string, patches: Patch[]): Command { const c = super.run(label, patches); this.emit('commit'); return c; }
  override undo(): boolean { const ok = super.undo(); if (ok) this.emit('commit'); return ok; }
  override redo(): boolean { const ok = super.redo(); if (ok) this.emit('commit'); return ok; }
  override apply(patches: Patch[]): void { super.apply(patches); this.emit('live'); }
  override commit(): Command | null { const c = super.commit(); this.emit('commit'); return c; }
  override cancel(): void { super.cancel(); this.emit('commit'); }
}
