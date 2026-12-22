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
import { parseTodoItem, type CartLine, type TodoItemInput } from "../cart-card/parse";
import {
  piecesOf,
  planTakeOut,
  standingLosses,
  withoutDeleted,
  type LostPieces,
  type TakeOutPlan,
} from "./cart";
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

  private appliedSeq = 0;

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
      const result = await this.hass.callWS<{ items: TodoItemInput[] }>({
        type: "todo/item/list",
        entity_id: entityId,
      });
      // Only skip a read older than what is shown. One overtaken by a newer
      // request still counts: whoever awaits it needs its own change in it.
      if (seq < this.appliedSeq) return;
      this.appliedSeq = seq;
      this.cartLines = (result.items ?? [])
        .map((item) => parseTodoItem(item))
        .filter((line): line is CartLine => line !== null);
      this.losses = standingLosses(this.losses, this.cartLines);
    } catch {
      /* The quantities are a hint only; the list works without them. */
    }
  }

  private async ensureConfigEntryId(): Promise<string | undefined> {
    if (this.configEntryId) return this.configEntryId;
    const entityId = this.entityId("favourites") ?? this.entityId("cart_price");
    if (!entityId) return undefined;
    this.configEntryId = await getConfigEntryId(this.hass, entityId);
    return this.configEntryId;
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

  /** Ends the change: from here on the (re-read) cart lines speak. */
  private finish(productId: number): void {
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

  private async add(product: Pick<FavouriteProduct, "id" | "name">, quantity = 1): Promise<void> {
    if (this.pending.has(product.id)) return;
    this.begin(product.id, this.quantityOf(product.id) + quantity);
    try {
      const configEntryId = await this.ensureConfigEntryId();
      if (!configEntryId) throw new Error("no config_entry_id");
      await callRohlik(this.hass, configEntryId, "add_to_cart", {
        product_id: product.id,
        quantity,
      });
      this.setLoss(product.id, null);
      this.showToast(this.t("added", { name: product.name }));
    } catch {
      const loss = this.losses.get(product.id);
      if (loss) this.setLoss(product.id, { ...loss, retried: true });
      else this.error = this.t("add_error");
    }
    // The integration has re-read the cart by now, also after a failure (a
    // timed-out add may have gone through): show what is really in it.
    await this.loadCart();
    this.finish(product.id);
  }

  /** "−": one piece less, or a question first when that can't be done safely. */
  private decrease(product: FavouriteProduct): void {
    if (this.pending.has(product.id)) return;
    const plan = planTakeOut(this.cartLines, product.id);
    if (!plan) return;
    if (plan.readd > 0 && !product.inStock) {
      // Nothing could be added back, so the whole line would go: ask.
      this.confirming = this.confirming === product.id ? null : product.id;
      return;
    }
    void this.takeOut(product, plan);
  }

  /**
   * Deletes a cart line and adds `plan.readd` pieces back. When the second
   * step fails the product is gone from the cart; that is said, not hidden.
   */
  private async takeOut(product: FavouriteProduct, { line, readd }: TakeOutPlan): Promise<void> {
    const cartEntity = this.entityId("shopping_cart");
    if (!cartEntity || this.pending.has(product.id)) return;
    const others = this.quantityOf(product.id) - line.quantity;
    this.begin(product.id, others + readd);
    if (others + readd === 0) this.moveFocus(product.id, ".minus", ".plus");

    let deleted = false;
    try {
      // Needed for the second step only, but find out before deleting anything.
      const configEntryId = readd > 0 ? await this.ensureConfigEntryId() : "";
      if (configEntryId === undefined) throw new Error("no config_entry_id");
      await this.hass.callService("todo", "remove_item", { item: line.uid }, { entity_id: cartEntity });
      deleted = true;
      if (readd > 0) {
        await callRohlik(this.hass, configEntryId, "add_to_cart", {
          product_id: product.id,
          quantity: readd,
        });
      } else {
        this.showToast(this.t("removed", { name: product.name }));
      }
      await this.loadCart();
    } catch {
      await this.loadCart();
      if (deleted) this.cartLines = withoutDeleted(this.cartLines, line);
      const now = piecesOf(this.cartLines, product.id);
      if (deleted && now <= others) {
        this.setLoss(product.id, {
          id: product.id,
          name: product.name,
          quantity: line.quantity,
          remaining: now,
          retried: false,
        });
      } else if (now !== others + readd) {
        // Equal: the change went through although it was reported as failed.
        this.error = this.t("change_error");
      }
    }
    this.finish(product.id);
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
    const plan =
      this.confirming === item.id && !item.inStock ? planTakeOut(this.cartLines, item.id) : null;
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
        ${plan && plan.readd > 0 ? this.renderConfirm(item, plan) : nothing}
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
          <button class="btn" ?disabled=${pending} @click=${() => void this.add(loss, loss.quantity)}>
            ${this.t("put_back", { count: loss.quantity })}
          </button>
          <button class="btn ghost" ?disabled=${pending} @click=${() => this.setLoss(loss.id, null)}>
            ${this.t("dismiss")}
          </button>
        </div>
      </div>
    `;
  }

  private renderConfirm(item: FavouriteProduct, plan: TakeOutPlan): TemplateResult {
    const count = plan.line.quantity;
    return html`
      <div class="note" role="alert">
        <div>${this.t("confirm_all", { count })}</div>
        <div class="note-actions">
          <button class="btn" @click=${() => void this.takeOut(item, { line: plan.line, readd: 0 })}>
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
