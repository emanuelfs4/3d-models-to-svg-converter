import { describe, expect, it } from 'vitest';
import {
  cloneSnapshot,
  HistoryState,
  pushHistoryEntry,
} from '../useHistory';
import {
  DEFAULT_EXPORT_OPTIONS,
  DEFAULT_MODEL_TRANSFORM,
  EditorSnapshot,
} from '../../types/svg';

function makeSnap(creaseAngle = 22, scaleX = 1): EditorSnapshot {
  return {
    exportOptions: { ...DEFAULT_EXPORT_OPTIONS, creaseAngle },
    modelTransform: {
      ...DEFAULT_MODEL_TRANSFORM,
      scale: { x: scaleX, y: 1, z: 1 },
    },
    proportionalScale: true,
    projection: 'perspective',
    displayStyle: 'shaded',
    cameraState: { position: [4, 3, 4], target: [0, 1, 0], zoom: 1 },
  };
}

describe('History Manager (Undo/Redo & Coalescing)', () => {
  it('pushes distinct changes and branches cleanly after undo', () => {
    let state: HistoryState = {
      entries: [
        {
          id: 1,
          label: 'Loaded Bracket',
          category: 'model',
          timestamp: 1000,
          snapshot: makeSnap(22, 1),
        },
      ],
      index: 0,
    };

    state = pushHistoryEntry(state, 2, 'Crease 30°', 'style', makeSnap(30, 1), 2000, 'crease');
    state = pushHistoryEntry(state, 3, 'Scale 150%', 'transform', makeSnap(30, 1.5), 3500, 'scale');

    expect(state.entries.length).toBe(3);
    expect(state.index).toBe(2);

    // Simulate Undo to index 1, then push a new edit (should drop index 2)
    state = { ...state, index: 1 };
    state = pushHistoryEntry(state, 4, 'Crease 45°', 'style', makeSnap(45, 1), 5000, 'crease');

    expect(state.entries.length).toBe(3);
    expect(state.index).toBe(2);
    expect(state.entries[2].label).toBe('Crease 45°');
    expect(state.entries[2].snapshot.exportOptions.creaseAngle).toBe(45);
  });

  it('coalesces rapid slider drags with matching coalesceKey within window', () => {
    let state: HistoryState = {
      entries: [
        {
          id: 1,
          label: 'Loaded Bracket',
          category: 'model',
          timestamp: 1000,
          snapshot: makeSnap(22),
        },
      ],
      index: 0,
    };

    state = pushHistoryEntry(state, 2, 'Crease 25°', 'style', makeSnap(25), 2000, 'opt:creaseAngle');
    state = pushHistoryEntry(state, 3, 'Crease 32°', 'style', makeSnap(32), 2150, 'opt:creaseAngle');
    state = pushHistoryEntry(state, 4, 'Crease 40°', 'style', makeSnap(40), 2350, 'opt:creaseAngle');

    // All 3 rapid drags coalesce into a single history step
    expect(state.entries.length).toBe(2);
    expect(state.entries[1].label).toBe('Crease 40°');
    expect(state.entries[1].snapshot.exportOptions.creaseAngle).toBe(40);

    // After >850ms pause, a new drag creates a new history entry
    state = pushHistoryEntry(state, 5, 'Crease 55°', 'style', makeSnap(55), 3500, 'opt:creaseAngle');
    expect(state.entries.length).toBe(3);
  });

  it('deep-clones snapshots so mutations do not corrupt past states', () => {
    const orig = makeSnap(22, 1);
    const copy = cloneSnapshot(orig);
    copy.exportOptions.creaseAngle = 70;
    copy.modelTransform.scale.x = 2.5;
    copy.cameraState!.position[0] = 99;

    expect(orig.exportOptions.creaseAngle).toBe(22);
    expect(orig.modelTransform.scale.x).toBe(1);
    expect(orig.cameraState!.position[0]).toBe(4);
  });
});
