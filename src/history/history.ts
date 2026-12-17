import type { SceneStore } from '../scene/store';
import { assertPatchesEditable } from '../scene/lock';
import { applyPatches, makeCommand, type Command, type Patch } from './commands';

export const HISTORY_CAP = 50;

interface Transaction {
  label: string;
  doPatches: Patch[];
  /** Inverse patches in application order of undo (most recent first). */
  undoPatches: Patch[];
}

/**
 * In-memory undo/redo over a SceneStore. Never writes to disk (Req 1.4).
 * Edits are rejected (store and stacks unchanged) if a patch references a missing node.
 */
export class History {
  readonly cap = HISTORY_CAP;
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private tx: Transaction | null = null;

  constructor(private readonly store: SceneStore) {}

  get undoCommands(): readonly Command[] { return this.undoStack; }
  get redoCommands(): readonly Command[] { return this.redoStack; }
  get canUndo(): boolean { return this.tx === null && this.undoStack.length > 0; }
  get canRedo(): boolean { return this.tx === null && this.redoStack.length > 0; }
  get inTransaction(): boolean { return this.tx !== null; }

  /** Applies a command's `do` patches and records it. Clears redo; drops the oldest past the cap. */
  dispatch(command: Command): void {
    this.assertNoTransaction();
    assertPatchesEditable(this.store, command.do);
    applyPatches(this.store, command.do);
    this.record(command);
  }

  /** Builds the undo patches by applying `patches`, and records the resulting Command. */
  run(label: string, patches: Patch[]): Command {
    this.assertNoTransaction();
    assertPatchesEditable(this.store, patches);
    const undo = applyPatches(this.store, patches);
    const command = makeCommand(label, patches, undo);
    this.record(command);
    return command;
  }

  /** Reverses the most recent Command. Returns false if there is nothing to undo. */
  undo(): boolean {
    if (!this.canUndo) return false;
    const command = this.undoStack.at(-1)!;
    applyPatches(this.store, command.undo);
    this.undoStack.pop();
    this.redoStack.push(command);
    return true;
  }

  /** Reapplies the most recently undone Command. Returns false if there is nothing to redo. */
  redo(): boolean {
    if (!this.canRedo) return false;
    const command = this.redoStack.at(-1)!;
    applyPatches(this.store, command.do);
    this.redoStack.pop();
    this.undoStack.push(command);
    this.trim();
    return true;
  }

  /** Starts coalescing edits (e.g. a drag) into a single Command. */
  begin(label: string): void {
    this.assertNoTransaction();
    this.tx = { label, doPatches: [], undoPatches: [] };
  }

  /** Applies patches immediately (for live feedback) and adds them to the open transaction. */
  apply(patches: Patch[]): void {
    const tx = this.requireTransaction();
    assertPatchesEditable(this.store, patches);
    const undo = applyPatches(this.store, patches);
    tx.doPatches.push(...patches);
    tx.undoPatches.unshift(...undo);
  }

  /** Records the transaction as one Command. Returns null (and records nothing) if it was empty. */
  commit(): Command | null {
    const tx = this.requireTransaction();
    this.tx = null;
    if (tx.doPatches.length === 0) return null;
    const command = makeCommand(tx.label, tx.doPatches, tx.undoPatches);
    this.record(command);
    return command;
  }

  /** Reverts everything applied in the open transaction and records nothing. */
  cancel(): void {
    const tx = this.requireTransaction();
    this.tx = null;
    applyPatches(this.store, tx.undoPatches);
  }

  private record(command: Command): void {
    this.undoStack.push(command);
    this.redoStack = [];
    this.trim();
  }

  private trim(): void {
    while (this.undoStack.length > this.cap) this.undoStack.shift();
  }

  private assertNoTransaction(): void {
    if (this.tx) throw new Error('A history transaction is open');
  }

  private requireTransaction(): Transaction {
    if (!this.tx) throw new Error('No history transaction is open');
    return this.tx;
  }
}
