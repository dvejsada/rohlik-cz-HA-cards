import { html, nothing, type TemplateResult, type CSSResultGroup, type PropertyValues } from "lit";
import { customElement, state as litState } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import { RohlikBaseCard } from "../../core/base-card";
import type { HomeAssistant, LovelaceGridOptions } from "../../core/types";
import { registerCard, suggestForKeys } from "../../core/register";
import { sharedStyles } from "../../core/styles";
import { renderThumb, thumbStyles } from "../../core/thumb";
import { getConfigEntryId, callRohlik } from "../../core/actions";
import {
  addPieces,
  lineOf,
  piecesOf,
  readCart,
  readLiveCart,
  setLineQuantity,
  withProduct,
  type CartAccess,
} from "../cart-card/change";
import type { CartLine } from "../cart-card/parse";
import { standingLosses, type LostPieces } from "./cart";
import { filterFavourites, readFavourites, type FavouriteProduct } from "./data";
import { favouritesCardStyles } from "./styles";
import { strings } from "./strings";
import type { FavouritesCardConfig } from "./editor";
import "./editor";

const TOAST_MS = 4000;
const DEFAULT_MAX_ITEMS = 12;

/**
 * "Favourites" card: the account's favourite products (HA-RohlikCZ
 * `favourites` sensor) as a touch-friendly list — picture, name, packaging,
 * price — with a large "+" that puts one piece in the cart. Products already
 * in the cart get a "− quantity +" stepper. A local search box filters the list.
 */
@customElement("rohlik-favourites-card")
export class RohlikFavouritesCard extends RohlikBaseCard<FavouritesCardConfig> {
  static styles: CSSResultGroup = [sharedStyles, thumbStyles, favouritesCardStyles];

  protected readonly strings = strings;

  @litState() private query = "";

  @litState() private expanded = false;

  /** Products with a cart change in flight: one at a time each, different ones in parallel. */
  @litState() private pending: Set<number> = new Set();

  /** Quantity the change in flight is expected to lead to, until the cart is re-read. */
  @litState() private optimistic: Map<number, number> = new Map();

  @litState() private cartLines: CartLine[] = [];

  /** Products deleted from the cart that could not be put back; shown until resolved. */
  @litState() private losses: Map<number, LostPieces> = new Map();

  /** Out-of-stock product whose whole cart line is about to go, awaiting a yes. */
  @litState() private confirming: number | null = null;

  @litState() private toast: string | null = null;

  @litState() private error: string | null = null;

  @litState() private refreshing = false;

  private cartKey = "";

  private loadSeq = 0;

  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  private configEntryId: string | undefined;

  public static getConfigElement(): HTMLElement {
    return document.createElement("rohlik-favourites-card-editor");
  }

  public static getStubConfig(hass: HomeAssistant): Partial<FavouritesCardConfig> {
    return { ...RohlikBaseCard.getStubConfig(hass), type: "custom:rohlik-favourites-card" };
  }

  public getGridOptions(): LovelaceGridOptions {
    return { columns: 12, rows: "auto", min_columns: 6 };
  }

  protected estimatedCardSize(): number {
    return 8;
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (!changed.has("hass") || !this.hass || !this.config) return;
    const cart = this.state("shopping_cart");
    if (!cart) return;
    // The to-do state is only the number of lines: a changed quantity shows
    // up in the cart total alone.
    const key = `${cart.state}|${cart.last_updated}|${this.state("cart_price")?.state ?? ""}`;
    if (key === this.cartKey) return;
    this.cartKey = key;
    void this.loadCart();
  }

  private async loadCart(): Promise<void> {
    const entityId = this.entityId("shopping_cart");
    if (!entityId) return;
    const seq = ++this.loadSeq;
    try {
      const lines = await readCart(this.hass, entityId);
      if (seq !== this.loadSeq) return; // a newer read is on its way
      this.applyLines(lines);
    } catch {
      /* The quantities are a hint only; the list works without them. */
    }
  }

  private applyLines(lines: CartLine[]): void {
    this.cartLines = lines;
    this.losses = standingLosses(this.losses, lines);
  }

  private async ensureConfigEntryId(): Promise<string | undefined> {
    if (this.configEntryId) return this.configEntryId;
    const entityId = this.entityId("favourites") ?? this.entityId("cart_price");
    if (!entityId) return undefined;
    this.configEntryId = await getConfigEntryId(this.hass, entityId);
    return this.configEntryId;
  }

  /** Throws when the account can't be found, before anything is changed. */
  private async cartAccess(): Promise<CartAccess> {
    const entityId = this.entityId("shopping_cart");
    const configEntryId = await this.ensureConfigEntryId();
    if (!entityId || !configEntryId) throw new Error("no config_entry_id");
    return { hass: this.hass, configEntryId, entityId };
  }

  /**
   * Pieces in the cart. While a change is in flight its expected result holds,
   * whatever the cart says in between (a reduced line is deleted first).
   */
  private quantityOf(productId: number): number {
    return this.optimistic.get(productId) ?? piecesOf(this.cartLines, productId);
  }

  private showToast(message: string): void {
    this.toast = message;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toast = null), TOAST_MS);
  }

  /** Claims the product for one cart change and shows its expected quantity. */
  private begin(productId: number, expected: number): void {
    this.pending = new Set(this.pending).add(productId);
    this.optimistic = new Map(this.optimistic).set(productId, expected);
    this.confirming = null;
    this.error = null;
  }

  /** Ends the change: from here on the cart as read after it speaks. */
  private finish(productId: number, lines: CartLine[] | null): void {
    if (lines) this.applyLines(withProduct(this.cartLines, lines, productId));
    else void this.loadCart();
    const expected = new Map(this.optimistic);
    expected.delete(productId);
    this.optimistic = expected;
    const next = new Set(this.pending);
    next.delete(productId);
    this.pending = next;
  }

  private setLoss(productId: number, loss: LostPieces | null): void {
    const next = new Map(this.losses);
    if (loss) next.set(productId, loss);
    else next.delete(productId);
    this.losses = next;
  }

  private async add(product: FavouriteProduct): Promise<void> {
    if (this.pending.has(product.id)) return;
    const before = this.quantityOf(product.id);
    this.begin(product.id, before + 1);
    let lines: CartLine[] | null = null;
    let added = false;
    try {
      // A timed-out add may have gone through: `added` says what the shop has.
      ({ added, lines } = await addPieces(await this.cartAccess(), product.id, 1, before));
    } catch {
      /* no account: nothing was added */
    }
    if (added) {
      this.setLoss(product.id, null);
      this.showToast(this.t("added", { name: product.name }));
    } else {
      this.error = this.t("add_error");
    }
    this.finish(product.id, lines);
  }

  /** Adds lost pieces again; the note stays until the cart really has the product. */
  private async putBack(loss: LostPieces): Promise<void> {
    if (this.pending.has(loss.id)) return;
    this.begin(loss.id, loss.quantity);
    let lines: CartLine[] | null = null;
    let back = false;
    try {
      const access = await this.cartAccess();
      // It may be back already: added in the shop's app, or by a request that
      // only seemed to fail. Adding it again would order too many.
      lines = await readLiveCart(access);
      back = piecesOf(lines, loss.id) > 0;
      if (!back) ({ added: back, lines } = await addPieces(access, loss.id, loss.quantity, 0));
    } catch {
      /* not back: said below */
    }
    if (back) {
      this.setLoss(loss.id, null);
      this.showToast(this.t("added", { name: loss.name }));
    } else {
      this.setLoss(loss.id, { ...loss, retried: true });
    }
    this.finish(loss.id, lines);
  }

  /** "−": one piece less, or a question first when that can't be done safely. */
  private decrease(product: FavouriteProduct): void {
    if (this.pending.has(product.id)) return;
    if (piecesOf(this.cartLines, product.id) > 1 && !product.inStock) {
      // Nothing could be added back, so the whole line would go: ask.
      this.confirming = this.confirming === product.id ? null : product.id;
      return;
    }
    void this.takeOut(product, 1);
  }

  /**
   * Takes `count` pieces out of what the shop has in the cart right now. The
   * card's own number may be ten minutes old, and changing a line means
   * deleting all of it and adding the rest back.
   */
  private async takeOut(product: FavouriteProduct, count: number): Promise<void> {
    if (this.pending.has(product.id)) return;
    const expected = Math.max(0, this.quantityOf(product.id) - count);
    this.begin(product.id, expected);
    if (expected === 0) this.moveFocus(product.id, ".minus", ".plus");

    let lines: CartLine[] | null = null;
    try {
      const access = await this.cartAccess();
      lines = await readLiveCart(access);
      const line = lineOf(lines, product.id);
      const rest = line ? Math.max(0, line.quantity - count) : 0;
      if (line && rest > 0 && !product.inStock) {
        // More in the cart than the card showed, and they could not be added
        // back: show the real number and ask (again).
        this.confirming = product.id;
      } else if (line) {
        this.optimistic = new Map(this.optimistic).set(product.id, rest);
        const result = await setLineQuantity(access, line, rest);
        lines = result.lines;
        if (result.outcome === "lost") {
          this.setLoss(product.id, {
            id: product.id,
            name: product.name,
            quantity: line.quantity,
            retried: false,
          });
        } else if (result.outcome === "failed") {
          this.error = this.t("change_error");
        } else if (rest === 0) {
          this.showToast(this.t("removed", { name: product.name }));
        }
      } else {
        // Somebody else took it out already.
        this.showToast(this.t("removed", { name: product.name }));
      }
    } catch {
      this.error = this.t("change_error");
    }
    this.finish(product.id, lines);
  }

  /** Keeps keyboard focus in the row when the focused button is about to disappear. */
  private moveFocus(productId: number, from: string, to: string): void {
    const row = this.renderRoot.querySelector(`.fav[data-id="${productId}"]`);
    if (!row?.querySelector(from)?.matches(":focus")) return;
    void this.updateComplete.then(() => row.querySelector<HTMLElement>(to)?.focus());
  }

  private async refresh(): Promise<void> {
    const configEntryId = await this.ensureConfigEntryId();
    if (!configEntryId || this.refreshing) return;
    this.refreshing = true;
    this.error = null;
    try {
      await callRohlik(this.hass, configEntryId, "get_favourites", {}, true);
    } catch {
      this.error = this.t("unavailable");
    } finally {
      this.refreshing = false;
    }
  }

  private onInput = (event: Event): void => {
    this.query = (event.target as HTMLInputElement).value;
  };

  private clearQuery = (): void => {
    this.query = "";
  };

  protected render(): TemplateResult | typeof nothing {
    if (!this.config) return nothing;
    const entity = this.state("favourites");
    const style = styleMap(this.accentStyle);

    if (!this.entityId("favourites")) {
      return html`<ha-card style=${style}>${this.renderHeader(null)}
        <div class="hint">${this.t("needs_update")}</div></ha-card>`;
    }

    const all = readFavourites(entity).filter(
      (item) => !(this.config.hide_out_of_stock && !item.inStock),
    );
    const unavailable = !entity || entity.state === "unavailable" || entity.state === "unknown";

    return html`
      <ha-card style=${style}>
        ${this.renderHeader(unavailable ? null : all.length)}
        ${this.config.show_search !== false && all.length > 0 ? this.renderSearch() : nothing}
        ${this.error ? this.renderError(this.error) : nothing}
        ${unavailable
          ? html`${this.renderLosses()}${this.renderError(this.t("unavailable"))}`
          : this.renderBody(all)}
        ${this.toast ? html`<div class="toast" role="status">${this.toast}</div>` : nothing}
      </ha-card>
    `;
  }

  private renderHeader(count: number | null): TemplateResult {
    return html`
      <div class="header">
        <ha-icon icon="mdi:heart-outline"></ha-icon>
        <span class="title">${this.config.name || this.t("title")}</span>
        ${count !== null ? html`<span class="count">${count}</span>` : nothing}
        <button
          class="icon-btn"
          title=${this.t("refresh")}
          aria-label=${this.t("refresh")}
          ?disabled=${this.refreshing}
          @click=${() => void this.refresh()}
        >
          <ha-icon icon="mdi:refresh"></ha-icon>
        </button>
      </div>
    `;
  }

  private renderSearch(): TemplateResult {
    return html`
      <label class="search">
        <ha-icon icon="mdi:magnify"></ha-icon>
        <input
          type="search"
          .value=${this.query}
          placeholder=${this.t("search_placeholder")}
          aria-label=${this.t("search_placeholder")}
          @input=${this.onInput}
        />
        ${this.query
          ? html`<button class="icon-btn" title=${this.t("clear")} aria-label=${this.t("clear")}
              @click=${this.clearQuery}><ha-icon icon="mdi:close"></ha-icon></button>`
          : nothing}
      </label>
    `;
  }

  private renderBody(all: FavouriteProduct[]): TemplateResult {
    if (all.length === 0) {
      return html`${this.renderLosses()}<div class="hint">${this.t("empty")}</div>`;
    }
    const matches = filterFavourites(all, this.query);
    if (matches.length === 0) {
      return html`${this.renderLosses()}
        <div class="hint">${this.t("no_match", { query: this.query.trim() })}</div>`;
    }
    const limit = this.config.max_items ?? DEFAULT_MAX_ITEMS;
    // A search always shows every hit; the limit only shortens the full list.
    const capped = !this.query.trim() && limit > 0 && !this.expanded;
    const visible = capped ? matches.slice(0, limit) : matches;

    return html`
      ${this.renderLosses(visible)}
      <div class="list">
        ${repeat(visible, (item) => item.id, (item) => this.renderRow(item))}
      </div>
      ${!this.query.trim() && limit > 0 && matches.length > limit
        ? html`<button class="btn ghost show-toggle" @click=${() => (this.expanded = !this.expanded)}>
            ${this.expanded ? this.t("show_less") : this.t("show_all", { count: matches.length })}
          </button>`
        : nothing}
    `;
  }

  private renderRow(item: FavouriteProduct): TemplateResult {
    const inCart = this.quantityOf(item.id);
    const pending = this.pending.has(item.id);
    const loss = this.losses.get(item.id);
    const confirming = this.confirming === item.id && !item.inStock && inCart > 1;
    const meta: TemplateResult[] = [];
    if (item.amount) meta.push(html`<span>${item.amount}</span>`);
    if (this.config.show_price !== false && item.price !== null) {
      meta.push(html`<span class=${item.onSale ? "sale" : ""}>${this.money(item.price)}</span>`);
    }
    if (!item.inStock) meta.push(html`<span>${this.t("out_of_stock")}</span>`);

    // While a change is in flight the buttons are aria-disabled only: a really
    // disabled button would lose the keyboard focus on every step.
    return html`
      <div class=${classMap({ row: true, fav: true, out: !item.inStock })} data-id=${item.id}>
        ${renderThumb(item.image)}
        <div class="cell">
          <div class="name">${item.name}</div>
          <div class="meta">${meta.map((part, i) => html`${i ? " · " : ""}${part}`)}</div>
        </div>
        <div class=${classMap({ stepper: true, has: inCart > 0 })} role="group"
          aria-label=${inCart > 0 ? `${item.name}, ${this.t("in_cart", { count: inCart })}` : item.name}>
          ${inCart > 0
            ? html`<button
                  class="step minus"
                  title=${this.t("take_out")}
                  aria-label=${`${this.t("take_out")}: ${item.name}`}
                  aria-disabled=${pending ? "true" : "false"}
                  @click=${() => this.decrease(item)}
                >
                  <ha-icon icon="mdi:minus"></ha-icon>
                </button>
                <span class="qty in-cart" aria-live="polite" title=${this.t("in_cart", { count: inCart })}>${inCart}</span>`
            : nothing}
          <button
            class="step plus"
            title=${this.t("add")}
            aria-label=${`${this.t("add")}: ${item.name}`}
            aria-disabled=${pending ? "true" : "false"}
            ?disabled=${!item.inStock}
            @click=${() => void this.add(item)}
          >
            <ha-icon icon="mdi:plus"></ha-icon>
          </button>
        </div>
        ${loss ? this.renderLoss(loss) : nothing}
        ${confirming ? this.renderConfirm(item, inCart) : nothing}
      </div>
    `;
  }

  /** Losses without a visible row (filtered, collapsed, no longer a favourite). */
  private renderLosses(visible: FavouriteProduct[] = []): TemplateResult[] {
    return [...this.losses.values()]
      .filter((loss) => !visible.some((item) => item.id === loss.id))
      .map((loss) => this.renderLoss(loss));
  }

  private renderLoss(loss: LostPieces): TemplateResult {
    const pending = this.pending.has(loss.id);
    return html`
      <div class="note lost" role="alert">
        <div>${this.t(loss.retried ? "lost_again" : "lost", { name: loss.name })}</div>
        <div class="note-actions">
          <button class="btn" ?disabled=${pending} @click=${() => void this.putBack(loss)}>
            ${this.t("put_back", { count: loss.quantity })}
          </button>
          <button class="btn ghost" ?disabled=${pending} @click=${() => this.setLoss(loss.id, null)}>
            ${this.t("dismiss")}
          </button>
        </div>
      </div>
    `;
  }

  private renderConfirm(item: FavouriteProduct, count: number): TemplateResult {
    return html`
      <div class="note" role="alert">
        <div>${this.t("confirm_all", { count })}</div>
        <div class="note-actions">
          <button class="btn" @click=${() => void this.takeOut(item, count)}>
            ${this.t("remove_all", { count })}
          </button>
          <button
            class="btn ghost"
            @click=${() => {
              this.moveFocus(item.id, ".note .ghost", ".minus");
              this.confirming = null;
            }}
          >
            ${this.t("keep")}
          </button>
        </div>
      </div>
    `;
  }
}

registerCard({
  type: "rohlik-favourites-card",
  documentationURL: "https://github.com/dvejsada/rohlik-cz-HA-cards/blob/main/docs/cards/favourites-card.md",
  getEntitySuggestion: suggestForKeys("rohlik-favourites-card", ["favourites"]),
  name: "Rohlík.cz Favourites",
  description: "Your favourite products with pictures and large buttons to add and remove pieces.",
  preview: true,
});
