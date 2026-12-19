import React, { useEffect, useRef } from 'react';
import {
  Box,
  Camera,
  History,
  Layers,
  Move,
  Redo2,
  Sliders,
  Undo2,
  X,
} from 'lucide-react';
import { HistoryCategory, HistoryEntry } from '../types/svg';

interface HistoryPopoverProps {
  entries: HistoryEntry[];
  currentIndex: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onJumpTo: (index: number) => void;
  onClose: () => void;
}

const CATEGORY_ICON: Record<HistoryCategory, React.FC<{ size?: number }>> = {
  model: Box,
  style: Sliders,
  transform: Move,
  camera: Camera,
  canvas: Layers,
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const HistoryPopover: React.FC<HistoryPopoverProps> = ({
  entries,
  currentIndex,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onJumpTo,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [currentIndex]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleOutside = (e: MouseEvent) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target as Node) &&
        !(e.target as HTMLElement | null)?.closest('.history-trigger-btn')
      ) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handleOutside);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handleOutside);
    };
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      className="history-popover"
      role="dialog"
      aria-label="Change History"
    >
      <div className="history-header">
        <div className="history-title">
          <History size={14} />
          <h3>Change History</h3>
          <span className="history-count-pill">
            {currentIndex + 1} / {entries.length}
          </span>
        </div>

        <div className="history-header-actions">
          <button
            type="button"
            className="history-mini-btn"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
          >
            <Undo2 size={13} />
          </button>
          <button
            type="button"
            className="history-mini-btn"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
          >
            <Redo2 size={13} />
          </button>
          <button
            type="button"
            className="history-mini-btn"
            onClick={onClose}
            aria-label="Close history"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="history-list">
        {[...entries].reverse().map((entry, revIdx) => {
          const origIdx = entries.length - 1 - revIdx;
          const isCurrent = origIdx === currentIndex;
          const isFuture = origIdx > currentIndex;
          const Icon = CATEGORY_ICON[entry.category];

          return (
            <button
              key={entry.id}
              ref={isCurrent ? activeItemRef : undefined}
              type="button"
              className={`history-row ${isCurrent ? 'current' : ''} ${
                isFuture ? 'future' : ''
              }`}
              onClick={() => onJumpTo(origIdx)}
            >
              <span className={`history-cat-icon cat-${entry.category}`}>
                <Icon size={12} />
              </span>
              <span className="history-row-label">{entry.label}</span>
              <span className="history-row-meta">
                {isCurrent ? (
                  <span className="current-dot">Current</span>
                ) : (
                  formatTime(entry.timestamp)
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className="history-footer">
        <span>Click any step to jump</span>
        <span className="shortcut-hint">Ctrl+Z · Ctrl+Y</span>
      </div>
    </div>
  );
};
