import { css, html, type TemplateResult } from "lit";

/** An absolute http(s) picture URL as the integration sends it, or null. */
export function imageUrl(value: unknown): string | null {
  const url = typeof value === "string" ? value.trim() : "";
  return /^https?:\/\//i.test(url) ? url : null;
}

/** Product picture tile, or an empty one of the same size without a picture. */
export function renderThumb(image: string | null | undefined): TemplateResult {
  return image
    ? html`<img class="thumb" src=${image} alt="" loading="lazy" referrerpolicy="no-referrer" />`
    : html`<div class="thumb placeholder" aria-hidden="true"></div>`;
}

/** Styles for `renderThumb`; set `--rohlik-thumb-size` on the host to resize. */
export const thumbStyles = css`
  /* Product shots are cut out on white, so a white tile keeps them readable
     in the dark theme too. */
  .thumb {
    flex: none;
    width: var(--rohlik-thumb-size, 40px);
    height: var(--rohlik-thumb-size, 40px);
    border-radius: 6px;
    object-fit: contain;
    background: #fff;
  }

  .thumb.placeholder {
    background: var(--secondary-background-color, rgba(127, 127, 127, 0.12));
  }
`;
