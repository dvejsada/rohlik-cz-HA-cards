import { css } from "lit";

/** Favourites card. Touch-first: 56 px "+" for wall tablets, 48 px "−" next to it. */
export const favouritesCardStyles = css`
  :host {
    --rohlik-thumb-size: 56px;
  }

  .header .count {
    color: var(--secondary-text-color);
    font-size: 0.9rem;
    font-weight: 400;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--secondary-text-color);
    cursor: pointer;
  }

  .icon-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 48px;
    padding: 0 8px 0 12px;
    margin-bottom: 8px;
    border: 2px solid var(--ha-card-border-color, var(--divider-color));
    border-radius: 8px;
    background: var(--card-background-color);
    color: var(--secondary-text-color);
  }

  .search:focus-within {
    border-color: var(--accent-color, var(--rohlik-accent));
  }

  .search input {
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
    border: none;
    outline: none;
    background: transparent;
    color: var(--primary-text-color);
    font: inherit;
    font-size: 1rem;
  }

  /* The card draws its own clear button; hide Chromium's built-in one. */
  .search input::-webkit-search-cancel-button {
    -webkit-appearance: none;
    appearance: none;
  }

  .list {
    display: grid;
    grid-template-columns: 1fr;
    column-gap: 16px;
  }

  @container (min-width: 640px) {
    .list {
      grid-template-columns: 1fr 1fr;
    }
  }

  .fav {
    min-height: 72px;
    gap: 12px;
    /* Only the notes wrap, onto a line of their own. */
    flex-wrap: wrap;
    /* The stepper adapts to the row, not the card: two columns on a 640 px
       card are as narrow as a phone. */
    container-type: inline-size;
  }

  /* In two columns every row keeps its bottom line; the last two may both end. */
  .list .fav:last-child {
    border-bottom: 1px solid var(--divider-color);
  }

  .fav.out {
    color: var(--secondary-text-color);
  }

  .fav.out .thumb {
    opacity: 0.5;
  }

  /* Aligned to the top, not the middle: when a row (or its neighbour in the
     other column) grows, nothing in it moves. The margin centres a plain row. */
  .fav > .thumb,
  .cell,
  .stepper {
    align-self: flex-start;
    margin-block: 8px;
  }

  .cell {
    flex: 1 1 0;
    min-width: 0;
    min-height: 56px;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  .name {
    color: var(--primary-text-color);
    font-size: 1rem;
    line-height: 1.3;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .fav.out .name {
    color: var(--secondary-text-color);
  }

  .meta {
    margin-top: 2px;
    color: var(--secondary-text-color);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }

  .meta .sale {
    color: var(--warning-color, #ff9800);
    font-weight: 500;
  }

  .stepper {
    flex: none;
    display: flex;
    align-items: center;
  }

  .qty {
    min-width: 32px;
    text-align: center;
    color: var(--success-color, #4caf50);
    font-size: 1.1rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  .step {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 56px;
    height: 56px;
    border: 2px solid var(--ha-card-border-color, var(--divider-color));
    border-radius: 8px;
    background: var(--card-background-color);
    color: var(--rohlik-accent);
    cursor: pointer;
    --mdc-icon-size: 28px;
    transition: opacity 120ms;
    /* Quick repeated taps must not zoom the page. */
    touch-action: manipulation;
  }

  .minus {
    width: 48px;
    height: 48px;
    color: var(--secondary-text-color);
    --mdc-icon-size: 24px;
  }

  .stepper.has .plus:not(:disabled) {
    border-color: var(--success-color, #4caf50);
    color: var(--success-color, #4caf50);
  }

  /* Too narrow for three controls in a line: stack them, "+" on top, so the
     name keeps its width and "+" stays under the finger that just tapped it. */
  @container (max-width: 335px) {
    .stepper {
      flex-direction: column-reverse;
    }

    .qty {
      padding: 2px 0;
    }
  }

  .step:disabled,
  .step[aria-disabled="true"] {
    opacity: 0.4;
    cursor: default;
  }

  .step:focus-visible {
    outline: 2px solid var(--accent-color, var(--rohlik-accent));
    outline-offset: 2px;
  }

  .hint {
    padding: 16px 4px;
    color: var(--secondary-text-color);
    font-size: 0.95rem;
  }

  .show-toggle {
    align-self: center;
    margin-top: 8px;
    min-height: 44px;
  }

  .toast {
    margin-top: 8px;
    padding: 8px 12px;
    border-radius: 8px;
    color: var(--primary-text-color);
    background: color-mix(in srgb, var(--success-color, #4caf50) 15%, transparent);
    font-size: 0.9rem;
  }

  .note {
    flex: 0 0 100%;
    box-sizing: border-box;
    padding: 12px;
    border-radius: 8px;
    color: var(--primary-text-color);
    background: color-mix(in srgb, var(--warning-color, #ff9800) 15%, transparent);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }

  .note.lost {
    background: color-mix(in srgb, var(--error-color, #db4437) 12%, transparent);
  }

  /* Above the list: a column, where the 100% would be a height. */
  ha-card > .note {
    flex: none;
    margin-bottom: 8px;
  }

  .note-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
  }

  .note-actions .btn {
    min-height: 44px;
  }

  @media (prefers-reduced-motion: reduce) {
    .step {
      transition: none;
    }
  }
`;
