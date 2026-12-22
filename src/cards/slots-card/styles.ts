import { css } from "lit";

/**
 * `rohlik-slots-card`-specific styles, layered on top of
 * `core/styles.ts#sharedStyles` (`.chip`, `.header`, `.footer`, `.error`, …).
 */
export const slotsCardStyles = css`
  :host {
    container-type: inline-size;
    container-name: rohlik-slots;
  }

  .header {
    flex-wrap: wrap;
    row-gap: 6px;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 0 1 auto;
    min-width: 0;
    flex-wrap: wrap;
    margin-inline-start: auto;
  }

  /* Below ~420px the actions drop under the title instead of squeezing it. */
  @container rohlik-slots (max-width: 420px) {
    .header-actions {
      flex-basis: 100%;
      justify-content: flex-end;
      margin-inline-start: 0;
    }
  }

  .icon-toggle {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--secondary-text-color);
    cursor: pointer;
  }

  .icon-toggle ha-icon {
    --mdc-icon-size: 20px;
  }

  .icon-toggle.on {
    color: var(--rohlik-accent);
    background: color-mix(in srgb, var(--rohlik-accent) 15%, transparent);
  }

  .pulse-dot {
    position: absolute;
    top: 4px;
    inset-inline-end: 4px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    animation: rohlik-pulse 1.4s ease-in-out infinite;
  }

  @keyframes rohlik-pulse {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.35;
      transform: scale(1.4);
    }
  }

  .location {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--secondary-text-color);
    font-size: 0.8rem;
    margin-bottom: 8px;
  }

  .location ha-icon {
    --mdc-icon-size: 14px;
  }

  .slots-grid {
    display: grid;
    grid-template-columns: repeat(var(--rohlik-slot-count, 3), 1fr);
    gap: 12px;
  }

  .slots-grid.column,
  .slots-grid.auto {
    grid-template-columns: 1fr;
  }

  /* "auto": side by side once the card has room, one per row below that. */
  @container rohlik-slots (min-width: 480px) {
    .slots-grid.auto {
      grid-template-columns: repeat(var(--rohlik-slot-count, 3), 1fr);
    }
  }

  @media (min-width: 480px) {
    .slots-grid.auto {
      grid-template-columns: repeat(var(--rohlik-slot-count, 3), 1fr);
    }
  }

  /* Explicit "row" still collapses to one column at very narrow widths. */
  @container rohlik-slots (max-width: 359px) {
    .slots-grid:not(.column):not(.auto) {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 359px) {
    .slots-grid:not(.column):not(.auto) {
      grid-template-columns: 1fr;
    }
  }

  /*
   * Identical anatomy for every tile, available or not, top-aligned so an
   * "Unavailable" tile never grows taller than its neighbours: icon+label,
   * big time, exact-window meta line, capacity bar, capacity message.
   */
  .tile {
    display: grid;
    grid-template-columns: 1fr;
    grid-template-rows: auto auto auto auto auto;
    grid-template-areas: "head" "time" "meta" "bar" "msg";
    align-content: start;
    gap: 4px;
    padding: 10px 12px;
    border-radius: var(--ha-card-border-radius, 12px);
    background: color-mix(in srgb, var(--primary-text-color) 4%, transparent);
    min-width: 0;
    min-height: 96px;
  }

  .tile-head {
    grid-area: head;
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--secondary-text-color);
    font-size: 0.8rem;
    font-weight: 500;
  }

  .tile-head ha-icon {
    --mdc-icon-size: 16px;
    color: var(--rohlik-accent);
  }

  .tile-time {
    grid-area: time;
    font-size: 1.15rem;
    font-weight: 700;
    line-height: 1.25;
    color: var(--primary-text-color);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tile-time.muted {
    font-size: 0.9rem;
    font-weight: 500;
    color: var(--secondary-text-color);
  }

  .tile-meta {
    grid-area: meta;
    min-height: 1em;
    color: var(--secondary-text-color);
    font-size: 0.78rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .capacity-bar {
    grid-area: bar;
    height: 4px;
    border-radius: 2px;
    background: var(--divider-color);
    overflow: hidden;
  }

  .capacity-fill {
    height: 100%;
    border-radius: 2px;
    background: var(--rohlik-accent);
  }

  .capacity-fill.warn {
    background: var(--warning-color, #ff9800);
  }

  .capacity-fill.err {
    background: var(--error-color, #db4437);
  }

  .capacity-fill.muted {
    width: 100%;
    background: var(--divider-color);
  }

  .capacity-bar.empty {
    opacity: 0.6;
  }

  /* Three tiles in a ~500 px section: a smaller time keeps "Morgen 10:00" and
     "Tomorrow 10:00" whole. */
  @container rohlik-slots (min-width: 480px) and (max-width: 575px) {
    .tile-time {
      font-size: 0.95rem;
    }

    .tile-meta {
      font-size: 0.72rem;
    }
  }

  .tile-msg {
    grid-area: msg;
    min-height: 1em;
    color: var(--secondary-text-color);
    font-size: 0.7rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /*
   * "auto" layout once it drops to one tile per row: a compact list row
   * instead of a tall tile — icon+label on the left, time+meta in the
   * middle, the capacity bar spanning the full width underneath.
   */
  @container rohlik-slots (max-width: 479px) {
    .slots-grid.auto .tile {
      grid-template-columns: auto 1fr;
      grid-template-rows: auto auto auto auto;
      grid-template-areas: "head time" "head meta" "bar bar" "msg msg";
      align-items: center;
      min-height: 0;
    }

    .slots-grid.auto .tile-head {
      align-self: center;
    }
  }

  @media (max-width: 479px) {
    .slots-grid.auto .tile {
      grid-template-columns: auto 1fr;
      grid-template-rows: auto auto auto auto;
      grid-template-areas: "head time" "head meta" "bar bar" "msg msg";
      align-items: center;
      min-height: 0;
    }

    .slots-grid.auto .tile-head {
      align-self: center;
    }
  }

  /* ---- All delivery windows (show_windows) ---- */
  .windows {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-top: 12px;
  }

  .day-chips {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .day-chip,
  .seg {
    flex: none;
    min-height: 56px;
    padding: 6px 16px;
    border: 2px solid var(--ha-card-border-color, var(--divider-color));
    border-radius: 8px;
    background: var(--card-background-color);
    color: var(--primary-text-color);
    font: inherit;
    cursor: pointer;
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 2px;
  }

  .day-chip.on,
  .seg.on {
    border-color: var(--accent-color, var(--rohlik-accent));
    background: color-mix(in srgb, var(--accent-color, var(--rohlik-accent)) 12%, transparent);
  }

  .day-chip:focus-visible,
  .seg:focus-visible {
    outline: 2px solid var(--accent-color, var(--rohlik-accent));
    outline-offset: 2px;
  }

  .day-name {
    font-size: 1rem;
    font-weight: 500;
  }

  .day-free {
    color: var(--secondary-text-color);
    font-size: 0.8rem;
  }

  .day-chip.none .day-name {
    color: var(--secondary-text-color);
  }

  .segmented {
    display: flex;
    gap: 8px;
  }

  .seg {
    flex: 1 1 0;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    min-height: 48px;
    font-size: 0.95rem;
  }

  .seg-count {
    margin-left: 6px;
    padding: 0 8px;
    border-radius: 12px;
    color: var(--secondary-text-color);
    background: color-mix(in srgb, var(--secondary-text-color) 15%, transparent);
    font-size: 0.8rem;
  }

  .window-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 8px;
  }

  .window-grid.quarter {
    grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  }

  .window {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 56px;
    padding: 8px 12px;
    border: 2px solid var(--ha-card-border-color, var(--divider-color));
    border-radius: 8px;
    background: var(--card-background-color);
    box-sizing: border-box;
  }

  .window.booked {
    border-style: dashed;
    color: var(--state-inactive-color, var(--secondary-text-color));
  }

  .window-time {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--primary-text-color);
    font-size: 1rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .window.booked .window-time {
    color: var(--state-inactive-color, var(--secondary-text-color));
    font-weight: 400;
  }

  .window-time .eco {
    --mdc-icon-size: 16px;
    color: var(--success-color, #4caf50);
  }

  .window-meta {
    color: var(--secondary-text-color);
    font-size: 0.8rem;
  }

  .window .capacity-bar {
    margin-top: auto;
  }

  .windows-hint {
    padding: 8px 4px;
    color: var(--secondary-text-color);
    font-size: 0.9rem;
  }

  .windows-more {
    padding: 0 4px;
    color: var(--secondary-text-color);
    font-size: 0.85rem;
  }
`;
