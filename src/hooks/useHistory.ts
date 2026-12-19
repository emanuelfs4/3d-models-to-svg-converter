import { useCallback, useRef, useState } from 'react';
import {
  EditorSnapshot,
  HistoryCategory,
  HistoryEntry,
} from '../types/svg';

export interface HistoryState {
  entries: HistoryEntry[];
  index: number;
}

const MAX_HISTORY_ENTRIES = 60;
const COALESCE_WINDOW_MS = 850;

export function cloneSnapshot(snap: EditorSnapshot): EditorSnapshot {
  return {
    exportOptions: { ...snap.exportOptions },
    modelTransform: {
      position: { ...snap.modelTransform.position },
      rotation: { ...snap.modelTransform.rotation },
      scale: { ...snap.modelTransform.scale },
    },
    proportionalScale: snap.proportionalScale,
    projection: snap.projection,
    displayStyle: snap.displayStyle,
    cameraState: snap.cameraState
      ? {
          position: [...snap.cameraState.position] as [number, number, number],
          target: [...snap.cameraState.target] as [number, number, number],
          zoom: snap.cameraState.zoom,
        }
      : null,
  };
}

/**
 * Pure reducer helper for pushing a snapshot with smart coalescing so rapid
 * slider drags update a single entry instead of flooding the history stack.
 */
export function pushHistoryEntry(
  prev: HistoryState,
  nextId: number,
  label: string,
  category: HistoryCategory,
  snapshot: EditorSnapshot,
  nowMs: number,
  coalesceKey?: string
): HistoryState {
  const cloned = cloneSnapshot(snapshot);
  const atTip = prev.index === prev.entries.length - 1;
  const current = prev.entries[prev.index];

  if (
    atTip &&
    current &&
    coalesceKey &&
    current.coalesceKey === coalesceKey &&
    nowMs - current.timestamp <= COALESCE_WINDOW_MS
  ) {
    const updated = prev.entries.slice();
    updated[prev.index] = {
      ...current,
      label,
      timestamp: nowMs,
      snapshot: cloned,
    };
    return { entries: updated, index: prev.index };
  }

  // Discard forward redo branch when branching from a past state
  const base = prev.entries.slice(0, prev.index + 1);
  base.push({
    id: nextId,
    label,
    category,
    timestamp: nowMs,
    snapshot: cloned,
    coalesceKey,
  });

  if (base.length > MAX_HISTORY_ENTRIES) {
    const overflow = base.length - MAX_HISTORY_ENTRIES;
    const trimmed = base.slice(overflow);
    return {
      entries: trimmed,
      index: trimmed.length - 1,
    };
  }

  return {
    entries: base,
    index: base.length - 1,
  };
}

export function useHistory(initialLabel: string, initialSnapshot: EditorSnapshot) {
  const nextIdRef = useRef(2);
  const [state, setState] = useState<HistoryState>(() => ({
    entries: [
      {
        id: 1,
        label: initialLabel,
        category: 'model',
        timestamp: Date.now(),
        snapshot: cloneSnapshot(initialSnapshot),
      },
    ],
    index: 0,
  }));

  const stateRef = useRef(state);
  stateRef.current = state;

  const record = useCallback(
    (
      label: string,
      category: HistoryCategory,
      snapshot: EditorSnapshot,
      coalesceKey?: string
    ) => {
      const id = nextIdRef.current++;
      const now = Date.now();
      setState((prev) => {
        const next = pushHistoryEntry(
          prev,
          id,
          label,
          category,
          snapshot,
          now,
          coalesceKey
        );
        stateRef.current = next;
        return next;
      });
    },
    []
  );

  const reset = useCallback((label: string, snapshot: EditorSnapshot) => {
    const id = nextIdRef.current++;
    const next: HistoryState = {
      entries: [
        {
          id,
          label,
          category: 'model',
          timestamp: Date.now(),
          snapshot: cloneSnapshot(snapshot),
        },
      ],
      index: 0,
    };
    stateRef.current = next;
    setState(next);
  }, []);

  /**
   * Patches the current entry's cameraState silently (e.g. right after initial model fit)
   * without adding an extra history row.
   */
  const patchCurrentCamera = useCallback(
    (cameraState: EditorSnapshot['cameraState']) => {
      setState((prev) => {
        const curr = prev.entries[prev.index];
        if (!curr) return prev;
        const entries = prev.entries.slice();
        entries[prev.index] = {
          ...curr,
          snapshot: {
            ...curr.snapshot,
            cameraState: cameraState
              ? {
                  position: [...cameraState.position] as [number, number, number],
                  target: [...cameraState.target] as [number, number, number],
                  zoom: cameraState.zoom,
                }
              : null,
          },
        };
        const next = { entries, index: prev.index };
        stateRef.current = next;
        return next;
      });
    },
    []
  );

  const jumpTo = useCallback((targetIndex: number): EditorSnapshot | null => {
    const prev = stateRef.current;
    if (
      targetIndex < 0 ||
      targetIndex >= prev.entries.length ||
      targetIndex === prev.index
    ) {
      return null;
    }
    const next = { ...prev, index: targetIndex };
    stateRef.current = next;
    setState(next);
    return cloneSnapshot(next.entries[targetIndex].snapshot);
  }, []);

  const undo = useCallback((): EditorSnapshot | null => {
    return jumpTo(stateRef.current.index - 1);
  }, [jumpTo]);

  const redo = useCallback((): EditorSnapshot | null => {
    return jumpTo(stateRef.current.index + 1);
  }, [jumpTo]);

  const canUndo = state.index > 0;
  const canRedo = state.index < state.entries.length - 1;
  const undoLabel = canUndo ? state.entries[state.index]?.label : null;
  const redoLabel = canRedo ? state.entries[state.index + 1]?.label : null;

  return {
    entries: state.entries,
    index: state.index,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    record,
    reset,
    patchCurrentCamera,
    undo,
    redo,
    jumpTo,
  };
}
