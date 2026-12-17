import { useCallback, useMemo, useState, type DragEvent } from 'react';
import type { History } from '../history/history';
import type { Patch } from '../history/commands';
import { canSelect } from '../scene/lock';
import type { SceneStore } from '../scene/store';
import type { Id } from '../scene/types';
import {
  buildRows,
  movePatches,
  resolveDrop,
  setOpacityPatches,
  toggleLockPatches,
  toggleVisibilityPatches,
  type DropPosition,
} from './layersModel';

export interface LayersPanelProps {
  store: SceneStore;
  history: History;
  selectedIds: readonly Id[];
  onSelect: (ids: Id[]) => void;
  /** Bump this when the scene changes elsewhere (undo, tools) to refresh the tree. */
  revision?: number;
  /** Called after any edit made by the panel, so the host can redraw. */
  onChange?: () => void;
}

function dropPosition(e: DragEvent<HTMLElement>, isContainer: boolean): DropPosition {
  const r = e.currentTarget.getBoundingClientRect();
  const y = (e.clientY - r.top) / Math.max(1, r.height);
  if (isContainer && y > 0.25 && y < 0.75) return 'inside';
  return y < 0.5 ? 'before' : 'after';
}

export function LayersPanel({ store, history, selectedIds, onSelect, revision = 0, onChange }: LayersPanelProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<Id>>(new Set());
  const [tick, setTick] = useState(0);
  const [dragId, setDragId] = useState<Id | null>(null);
  const [over, setOver] = useState<{ id: Id; pos: DropPosition } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // tick and revision are cache-busting inputs for the memo.
  const rows = useMemo(() => buildRows(store, collapsed), [store, collapsed, tick, revision]);

  const run = useCallback(
    (label: string, patches: Patch[]) => {
      if (patches.length === 0) return;
      try {
        history.run(label, patches);
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
      setTick((t) => t + 1);
      onChange?.();
    },
    [history, onChange],
  );

  const toggleCollapsed = (id: Id) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const select = (id: Id, additive: boolean) => {
    if (!canSelect(store, id)) return; // locked: selection rejected (Req 5.3)
    onSelect(additive ? (selectedIds.includes(id) ? selectedIds.filter((s) => s !== id) : [...selectedIds, id]) : [id]);
  };

  const onDrop = (e: DragEvent<HTMLElement>, id: Id, isContainer: boolean) => {
    e.preventDefault();
    const pos = dropPosition(e, isContainer);
    const dragged = dragId;
    setDragId(null);
    setOver(null);
    if (!dragged) return;
    const target = resolveDrop(store, dragged, id, pos);
    if (!target) return;
    try {
      run('Reorder layer', movePatches(store, dragged, target.parentId, target.index));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="layers-panel" role="tree" aria-label="Layers" style={{ fontSize: 12, userSelect: 'none' }}>
      {error && <div role="alert" style={{ color: '#b00' }}>{error}</div>}
      {rows.map((row) => {
        const selected = selectedIds.includes(row.id);
        const isLayer = row.kind === 'layer';
        const dim = row.effectivelyHidden || row.effectivelyLocked;
        const indicator = over?.id === row.id ? over.pos : null;
        return (
          <div
            key={row.id}
            role="treeitem"
            aria-selected={selected}
            aria-expanded={row.isContainer ? row.expanded : undefined}
            aria-disabled={row.effectivelyLocked}
            draggable={!row.effectivelyLocked}
            onDragStart={(e) => {
              setDragId(row.id);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', row.id);
            }}
            onDragEnd={() => { setDragId(null); setOver(null); }}
            onDragOver={(e) => {
              if (!dragId) return;
              const pos = dropPosition(e, row.isContainer);
              if (resolveDrop(store, dragId, row.id, pos)) {
                e.preventDefault();
                setOver({ id: row.id, pos });
              }
            }}
            onDrop={(e) => onDrop(e, row.id, row.isContainer)}
            onClick={(e) => select(row.id, e.shiftKey || e.ctrlKey || e.metaKey)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              paddingLeft: 4 + row.depth * 14,
              height: 24,
              background: selected ? '#cfe3ff' : undefined,
              opacity: dim ? 0.55 : 1,
              borderTop: indicator === 'before' ? '2px solid #36f' : '2px solid transparent',
              borderBottom: indicator === 'after' ? '2px solid #36f' : '2px solid transparent',
              outline: indicator === 'inside' ? '2px solid #36f' : undefined,
              cursor: row.effectivelyLocked ? 'not-allowed' : 'default',
            }}
          >
            <button
              type="button"
              aria-label={row.expanded ? 'Collapse' : 'Expand'}
              style={{ visibility: row.isContainer && row.hasChildren ? 'visible' : 'hidden', width: 16 }}
              onClick={(e) => { e.stopPropagation(); toggleCollapsed(row.id); }}
            >
              {row.expanded ? '▾' : '▸'}
            </button>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.name}</span>
            {isLayer && (
              <>
                <button
                  type="button"
                  aria-label={row.visible ? 'Hide layer' : 'Show layer'}
                  aria-pressed={row.visible}
                  onClick={(e) => { e.stopPropagation(); run('Toggle visibility', toggleVisibilityPatches(store, row.id)); }}
                >
                  {row.visible ? '👁' : '—'}
                </button>
                <button
                  type="button"
                  aria-label={row.locked ? 'Unlock layer' : 'Lock layer'}
                  aria-pressed={row.locked}
                  onClick={(e) => { e.stopPropagation(); run('Toggle lock', toggleLockPatches(store, row.id)); }}
                >
                  {row.locked ? '🔒' : '🔓'}
                </button>
                <input
                  type="range"
                  aria-label="Layer opacity"
                  min={0}
                  max={1}
                  step={0.01}
                  value={row.opacity}
                  disabled={row.effectivelyLocked}
                  style={{ width: 60 }}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={() => { if (!history.inTransaction) history.begin('Layer opacity'); }}
                  onChange={(e) => {
                    const patches = setOpacityPatches(store, row.id, Number(e.target.value));
                    if (history.inTransaction) {
                      history.apply(patches);
                      setTick((t) => t + 1);
                      onChange?.();
                    } else {
                      run('Layer opacity', patches);
                    }
                  }}
                  onPointerUp={() => { if (history.inTransaction) { history.commit(); setTick((t) => t + 1); } }}
                  onPointerCancel={() => { if (history.inTransaction) { history.commit(); setTick((t) => t + 1); } }}
                  onBlur={() => { if (history.inTransaction) { history.commit(); setTick((t) => t + 1); } }}
                />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
