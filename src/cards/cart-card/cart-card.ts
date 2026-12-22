import { html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { customElement, state, query } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { classMap } from "lit/directives/class-map.js";
import { styleMap } from "lit/directives/style-map.js";
import { RohlikBaseCard, type RohlikCardConfig } from "../../core/base-card";
import type { HomeAssistant, LovelaceGridOptions } from "../../core/types";
import { registerCard, suggestForKeys } from "../../core/register";
import { getConfigEntryId, callRohlik } from "../../core/actions";
import { sharedStyles } from "../../core/styles";
import { imageUrl, renderThumb, thumbStyles } from "../../core/thumb";
import { cartStyles } from "./styles";
import { strings } from "./strings";
import {
  addPieces,
  lineOf,
  piecesOf,
  readCart,
  readLiveCart,
  setLineQuantity,
  type CartAccess,
} from "./change";
import {
  parseQuickAdd,
  groupByCategory,
  hasPictures,
  resolveCheckoutUrl,
  moveHighlight,
  stillLost,
  withLost,
  type CartLine,
  type LostLine,
} from "./parse";
import "./editor";

export interface CartCardConfig extends RohlikCardConfig {
  type: "custom:rohlik-cart-card";
  show_search?: boolean;
  group_by_category?: boolean;
  show_brand?: boolean;
  /** Product pictures in the cart and the search results; default true. */
  show_images?: boolean;
  max_items?: number;
  /** Max height of the item list in px before it scrolls; 0 = unlimited. */
  list_max_height?: number;
  /** Minimum order value (account currency) for the "below minimum" hint; 0 = do not judge, unset = the shop's minimum. */
  min_order?: number;
  show_order_button?: boolean;
  checkout_url?: string;
}

interface SearchResult {
  id: number;
  name: string;
  price: string;
  brand?: string;
  amount?: string;
  /** Picture URL or null (HA-RohlikCZ 1.4+). */
  image?: string | null;
}

interface SearchProductResponse {
  search_results?: SearchResult[];
}

interface SearchAndAddResponse {
  success?: boolean;
  message?: string;
  added_to_cart?: unknown;
}

const DEFAULT_MAX_ITEMS = 0; // 0 = show every line; the list scrolls instead
/** Default line limit on touch devices, where the list doesn't scroll inside. */
const TOUCH_MAX_ITEMS = 8;
const DEFAULT_LIST_MAX_HEIGHT = 360;
const SEARCH_DEBOUNCE_MS = 400;
const SEARCH_MIN_CHARS = 2;

/**
 * Shopping cart card: reads live cart contents off the `shopping_cart` todo
 * entity, lets the user tweak quantities (delete + re-add — the integration
 * has no update-item action), remove lines, and search + add products.
 */
@customElement("rohlik-cart-card")
export class RohlikCartCard extends RohlikBaseCard<CartCardConfig> {
  static styles = [sharedStyles, thumbStyles, cartStyles];

  protected readonly strings = strings;

  @state() private lines: CartLine[] = [];
  @state() private loading = false;
  /** Why the last action failed; stays until dismissed or the next action. */
  @state() private error: string | null = null;
  /** Set while the cart contents can't be read; owned by `loadItems`. */
  @state() private loadError: string | null = null;
  /** Products a failed quantity change left out of the cart. */
  @state() private lostLines: LostLine[] = [];
  @state() private expanded = false;

  @state() private searchQuery = "";
  @state() private searchResults: SearchResult[] = [];
  @state() private searching = false;
  @state() private searchError: string | null = null;
  @state() private searchAttempted = false;
  @state() private favouriteOnly = false;

  /** Name of the product currently being added from search, shown as a status line. */
  @state() private addingName: string | null = null;

  @state() private popoverOpen = false;
  /** The search box scrolled out of a fixed-height card: results hidden, not closed. */
  @state() private popoverOutOfView = false;
  @state() private popoverRect: { left: number; top: number; width: number } | null = null;
  @state() private highlightedIndex = -1;

  @state() private pendingUids: Set<string> = new Set();

  @query(".search-box") private searchBoxEl?: HTMLElement;

  private configEntryId?: string;
  private loadedKey?: string;

  /** True when a hass update asked for a reload while an edit was in flight; served once the edit ends. */
  private reloadDeferred = false;

  /** True when edits overlapped: what the last one read may predate another one's change. */
  private editsOverlapped = false;

  /** Optimistic cart total / distinct-item count shown while an edit is in flight. */
  @state() private totalOverride: number | null = null;

  @state() private itemsOverride: number | null = null;
  private searchDebounce?: ReturnType<typeof setTimeout>;
  private searchSeq = 0;
  private loadSeq = 0;
  private popoverListenersAttached = false;
  /** Where the pointer last was over the results, to tell moving from scrolling. */
  private lastPointer?: { x: number; y: number };
  /** The ha-card whose own scrolling repositions the popover (fixed card height). */
  private scrollingCard?: HTMLElement;
  private repositionRaf?: number;

  public static getConfigElement(): HTMLElement {
    return document.createElement("rohlik-cart-card-editor");
  }

  public static getStubConfig(hass: HomeAssistant): Partial<CartCardConfig> {
    return { ...RohlikBaseCard.getStubConfig(hass), type: "custom:rohlik-cart-card" };
  }

  protected estimatedCardSize(): number {
    // Constant on purpose: the item list loads asynchronously, and a size
    // that changes after load can move the card between masonry columns.
    // ~10 units sits between an empty cart (~5) and a capped list (~12).
    return 10;
  }

  getGridOptions(): LovelaceGridOptions {
    // Content-sized: the list is capped by height (mouse) or item count
    // (touch) instead. A user-chosen fixed height scrolls the whole card.
    return { columns: 12, rows: "auto", min_columns: 6, min_rows: 4 };
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
    // Close, not just detach: re-attached with popoverOpen still true the
    // results would stick without their listeners.
    this.closePopover();
    this.detachPopoverListeners();
    this.searchSeq++; // drop any in-flight search result...
    this.searching = false; // ...and its spinner (its finally won't run for it)
  }

  // --- Search popover: position, open/close, keyboard navigation ---------

  private readonly onWindowReposition = (): void => {
    if (this.repositionRaf !== undefined) return;
    this.repositionRaf = requestAnimationFrame(() => {
      this.repositionRaf = undefined;
      this.positionPopover();
    });
  };

  private readonly onDocumentPointerDown = (ev: PointerEvent): void => {
    if (ev.composedPath().includes(this)) return;
    this.closePopover();
  };

  private attachPopoverListeners(): void {
    if (this.popoverListenersAttached) return;
    this.popoverListenersAttached = true;
    window.addEventListener("scroll", this.onWindowReposition, true);
    window.addEventListener("resize", this.onWindowReposition);
    document.addEventListener("pointerdown", this.onDocumentPointerDown);
    // With a fixed card height the card itself scrolls. Scroll events don't
    // leave the shadow root, so the window listener above never sees them.
    this.scrollingCard = this.renderRoot.querySelector("ha-card") ?? undefined;
    this.scrollingCard?.addEventListener("scroll", this.onWindowReposition, { passive: true });
  }

  private detachPopoverListeners(): void {
    if (!this.popoverListenersAttached) return;
    this.popoverListenersAttached = false;
    window.removeEventListener("scroll", this.onWindowReposition, true);
    window.removeEventListener("resize", this.onWindowReposition);
    document.removeEventListener("pointerdown", this.onDocumentPointerDown);
    this.scrollingCard?.removeEventListener("scroll", this.onWindowReposition);
    this.scrollingCard = undefined;
    if (this.repositionRaf !== undefined) {
      cancelAnimationFrame(this.repositionRaf);
      this.repositionRaf = undefined;
    }
  }

  private positionPopover(): void {
    const box = this.searchBoxEl;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    // A fixed-height card scrolls itself: while the search box is outside
    // the card's visible area, hide the results instead of drawing them over
    // the neighbouring cards; they come back when it scrolls back into view.
    // The results hang from the box's bottom edge, so that edge decides.
    // Only a fixed-height card scrolls itself; query it fresh (a re-render
    // can replace the ha-card element).
    const current = this.syncScrollingCard();
    const haCard = this.fixedHeight ? current : null;
    const card = haCard?.getBoundingClientRect();
    this.popoverOutOfView = !!card && (rect.bottom < card.top || rect.bottom > card.bottom);
    // Hidden results must not stay keyboard-active (Enter would add an
    // item the user can't see).
    if (this.popoverOutOfView) this.highlightedIndex = -1;
    this.popoverRect = { left: rect.left, top: rect.bottom + 4, width: rect.width };
  }

  /**
   * Keeps the card-scroll listener on the current ha-card: a re-render (e.g.
   * entities missing and back) can replace the element while results are open.
   */
  private syncScrollingCard(): HTMLElement | undefined {
    const current = this.renderRoot.querySelector<HTMLElement>("ha-card") ?? undefined;
    if (this.popoverListenersAttached && current !== this.scrollingCard) {
      this.scrollingCard?.removeEventListener("scroll", this.onWindowReposition);
      this.scrollingCard = current;
      this.scrollingCard?.addEventListener("scroll", this.onWindowReposition, { passive: true });
    }
    return current;
  }

  protected updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (this.popoverOpen) this.syncScrollingCard();
  }

  /** Results are open and on screen (not hidden by a scrolled-away search box). */
  private get resultsVisible(): boolean {
    return this.popoverOpen && !this.popoverOutOfView;
  }

  /** Opens the popover and (re)computes its position — safe to call repeatedly. */
  private openPopover({ reveal = true }: { reveal?: boolean } = {}): void {
    // A search finishing after the card was detached must not reopen it.
    if (!this.isConnected) return;
    this.attachPopoverListeners();
    this.popoverOpen = true;
    if (reveal) this.revealSearchBox();
    this.positionPopover();
  }

  /**
   * In a short fixed-height card the search box can sit partly below the
   * card's visible area; scroll the card (not the page) so the box and the
   * results hanging from it are in view.
   */
  private revealSearchBox(): void {
    if (!this.fixedHeight) return;
    const box = this.searchBoxEl;
    const card = this.renderRoot.querySelector<HTMLElement>("ha-card");
    if (!box || !card) return;
    const b = box.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    if (b.bottom > c.bottom) card.scrollTop += b.bottom - c.bottom + 4;
    else if (b.top < c.top) card.scrollTop -= c.top - b.top + 4;
  }

  private closePopover(): void {
    this.detachPopoverListeners();
    if (!this.popoverOpen && this.highlightedIndex === -1) return;
    this.popoverOpen = false;
    this.highlightedIndex = -1;
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (!changed.has("hass") || !this.hass || !this.config) return;

    const todoState = this.state("shopping_cart");
    const cartPriceState = this.state("cart_price");
    if (!todoState || !cartPriceState) return;

    const key = `${todoState.state}|${todoState.last_updated}|${cartPriceState.state}`;
    if (key === this.loadedKey) return;
    this.loadedKey = key;
    // A quantity change is remove + add, and the integration refreshes after
    // each step; reloading in between would flash the line (and the total)
    // as gone. Hold the optimistic state and reload once the edit is done.
    if (this.pendingUids.size > 0) {
      this.reloadDeferred = true;
      return;
    }
    void this.loadItems();
  }

  /** Current cart total from the sensor (0 when unknown). */
  private sensorTotal(): number {
    const value = parseFloat(this.state("cart_price")?.state ?? "");
    return Number.isFinite(value) ? value : 0;
  }

  /** Current distinct-item count from the sensor, falling back to the loaded lines. */
  private sensorItems(): number {
    const attr = this.attr("cart_price", "Total items");
    return typeof attr === "number" ? attr : this.lines.length;
  }

  /**
   * Ends an in-flight edit: clears the optimistic overrides and shows `lines`,
   * the cart as read after the edit, or serves a deferred reload.
   */
  private finishEdit(uid: string, lines: CartLine[] | null = null): void {
    const next = new Set(this.pendingUids);
    next.delete(uid);
    this.pendingUids = next;
    if (next.size === 0) {
      this.totalOverride = null;
      this.itemsOverride = null;
    }
    this.showCart(lines);
  }

  /** Shows a cart read after a change, unless other edits still hold their optimistic state. */
  private showCart(lines: CartLine[] | null): void {
    if (this.pendingUids.size > 0) {
      this.editsOverlapped = true;
      if (lines) this.reloadDeferred = true;
      return;
    }
    if (lines && !this.editsOverlapped) {
      this.loadSeq++; // an older read must not replace these
      this.loading = false;
      this.applyLines(lines);
    } else if (lines || this.reloadDeferred) {
      void this.loadItems();
    }
    this.reloadDeferred = false;
    this.editsOverlapped = false;
  }

  private applyLines(lines: CartLine[]): void {
    this.lines = lines;
    this.loadError = null;
    this.lostLines = stillLost(this.lostLines, lines);
  }

  /**
   * Height cap for the item list, in px (0 = uncapped).
   *
   * Always 0 on touch devices: an inner scroll region there swallows the
   * swipe meant for the dashboard view, so the list is capped by item count
   * instead (see `effectiveMaxItems`). Also 0 when the user picked a fixed
   * card height: the card itself then scrolls, so the list needs no cap of
   * its own (one scroller, not two).
   */
  private listMaxHeight(): number {
    if (this.fixedHeight) return 0;
    const configured = this.config.list_max_height ?? DEFAULT_LIST_MAX_HEIGHT;
    if (configured <= 0) return 0;
    if (this.isTouch()) return 0;
    return configured;
  }

  private isTouch(): boolean {
    try {
      return Boolean(window.matchMedia?.("(pointer: coarse)").matches);
    } catch {
      return false; // matchMedia unavailable (non-browser env)
    }
  }

  /**
   * Lines shown before "Show all (N)". An explicit `max_items` wins (0 =
   * all). Unset: all on mouse (the list scrolls within `list_max_height`),
   * `TOUCH_MAX_ITEMS` on touch — also with a fixed card height — where the
   * list never scrolls on its own and a long cart would otherwise make a very
   * tall card; `list_max_height: 0` asks for the whole list.
   */
  private effectiveMaxItems(): number {
    if (this.config.max_items != null) return this.config.max_items;
    // `list_max_height: 0` has always meant "show the whole list"; keep that.
    const unlimited = this.config.list_max_height != null && this.config.list_max_height <= 0;
    return this.isTouch() && !unlimited ? TOUCH_MAX_ITEMS : DEFAULT_MAX_ITEMS;
  }

  private async ensureConfigEntryId(): Promise<string | undefined> {
    if (this.configEntryId) return this.configEntryId;
    const entityId = this.entityId("cart_price");
    if (!entityId) return undefined;
    this.configEntryId = await getConfigEntryId(this.hass, entityId);
    return this.configEntryId;
  }

  /** Throws when the account can't be found, before anything is changed. */
  private async cartAccess(): Promise<CartAccess> {
    const entityId = this.entityId("shopping_cart");
    const configEntryId = await this.ensureConfigEntryId();
    if (!entityId || !configEntryId) throw new Error("no config_entry_id for shopping_cart device");
    return { hass: this.hass, configEntryId, entityId };
  }

  private async loadItems(): Promise<void> {
    const entityId = this.entityId("shopping_cart");
    if (!entityId) return;
    const seq = ++this.loadSeq;
    this.loading = true;
    try {
      const lines = await readCart(this.hass, entityId);
      if (seq !== this.loadSeq) return;
      this.applyLines(lines);
    } catch {
      if (seq !== this.loadSeq) return;
      this.loadError = this.t("load_error");
    } finally {
      if (seq === this.loadSeq) this.loading = false;
    }
  }

  private async removeItem(uid: string): Promise<void> {
    const entityId = this.entityId("shopping_cart");
    if (!entityId || this.pendingUids.has(uid)) return;

    const previousLines = this.lines;
    const removed = this.lines.find((line) => line.uid === uid);
    this.pendingUids = new Set(this.pendingUids).add(uid);
    this.lines = this.lines.filter((line) => line.uid !== uid);
    this.totalOverride = Math.max(0, (this.totalOverride ?? this.sensorTotal()) - (removed?.price ?? 0));
    this.itemsOverride = Math.max(0, (this.itemsOverride ?? this.sensorItems()) - 1);
    this.error = null;
    try {
      await this.hass.callService("todo", "remove_item", { item: uid }, { entity_id: entityId });
    } catch {
      this.lines = previousLines;
      this.error = this.t("action_error");
    } finally {
      this.finishEdit(uid);
    }
  }

  /** Shows a line's expected quantity, price and the cart total while its edit is in flight. */
  private previewLine(line: CartLine, quantity: number): void {
    const shown = this.lines.find((l) => l.uid === line.uid);
    if (!shown) return;
    const unitPrice = line.quantity > 0 ? line.price / line.quantity : 0;
    const price = Math.round(unitPrice * quantity * 100) / 100;
    this.totalOverride = Math.max(0, (this.totalOverride ?? this.sensorTotal()) + (price - shown.price));
    if (quantity <= 0) this.itemsOverride = Math.max(0, (this.itemsOverride ?? this.sensorItems()) - 1);
    this.lines =
      quantity > 0
        ? this.lines.map((l) => (l === shown ? { ...l, quantity, price } : l))
        : this.lines.filter((l) => l !== shown);
  }

  /** The stepper: `delta` pieces more or less than the shop has in the cart right now. */
  private async changeQuantity(line: CartLine, delta: number): Promise<void> {
    const { productId } = line;
    if (this.pendingUids.has(line.uid)) return;
    if (productId === undefined) {
      if (line.quantity + delta <= 0) await this.removeItem(line.uid);
      return;
    }

    this.pendingUids = new Set(this.pendingUids).add(line.uid);
    this.error = null;
    // The last piece stays visible until the shop confirms that it is the last.
    if (line.quantity + delta > 0) this.previewLine(line, line.quantity + delta);

    let lines: CartLine[] | null = null;
    try {
      const access = await this.cartAccess();
      // The line may hold more than the card shows (changed in the shop's app
      // since the last refresh), and deleting it deletes all of that.
      lines = await readLiveCart(access);
      const current = lineOf(lines, productId);
      if (current) {
        const quantity = Math.max(0, current.quantity + delta);
        this.previewLine(line, quantity);
        const result = await setLineQuantity(access, current, quantity);
        lines = result.lines;
        if (result.outcome === "lost") {
          this.lines = this.lines.filter((l) => l.uid !== line.uid);
          this.lostLines = withLost(this.lostLines, {
            productId,
            name: line.name,
            quantity: current.quantity,
          });
        } else if (result.outcome === "failed") {
          this.error = this.t("action_error");
        }
      } else if (line.quantity + delta > 0) {
        // Taken out of the cart elsewhere: show that rather than guess.
        this.error = this.t("changed_elsewhere", { name: line.name });
      }
    } catch {
      this.error = this.t("action_error");
    }
    // Without a fresh read, undo the preview and take what the entity has.
    if (!lines) {
      if (this.error) {
        this.lines = this.lines.some((l) => l.uid === line.uid)
          ? this.lines.map((l) => (l.uid === line.uid ? line : l))
          : [...this.lines, line];
      }
      this.reloadDeferred = true;
    }
    this.finishEdit(line.uid, lines);
  }

  /** Adds a lost product again; it stays listed until the cart really has it. */
  private async putBack(line: LostLine): Promise<void> {
    if (this.addingName !== null) return;
    this.addingName = line.name;
    this.error = null;
    try {
      const access = await this.cartAccess();
      // It may be back already: added in the shop's app, or by a request that
      // only seemed to fail. Adding it again would order too many.
      let lines: CartLine[] | null = await readLiveCart(access);
      let back = piecesOf(lines, line.productId) > 0;
      if (!back) ({ added: back, lines } = await addPieces(access, line.productId, line.quantity, 0));
      if (back) this.dismissLost(line);
      else this.error = this.t("search_add_error");
      this.showCart(lines);
    } catch {
      this.error = this.t("search_add_error");
    } finally {
      this.addingName = null;
    }
  }

  private dismissLost(line: LostLine): void {
    this.lostLines = this.lostLines.filter((l) => l.productId !== line.productId);
  }

  private onSearchInput = (ev: InputEvent): void => {
    const value = (ev.target as HTMLInputElement).value;
    this.searchQuery = value;
    this.searchError = null;
    this.highlightedIndex = -1;
    if (this.searchDebounce) clearTimeout(this.searchDebounce);

    const trimmed = value.trim();
    if (trimmed.length < SEARCH_MIN_CHARS) {
      this.searchSeq++; // a late response must not bring results back
      this.searchResults = [];
      this.searching = false;
      this.searchAttempted = false;
      this.closePopover();
      return;
    }
    this.openPopover();
    this.searchDebounce = setTimeout(() => void this.runSearch(trimmed), SEARCH_DEBOUNCE_MS);
  };

  private onSearchFocus = (): void => {
    if (this.searchQuery.trim().length >= SEARCH_MIN_CHARS) this.openPopover();
  };

  /** Arrow keys: highlights the next or previous result and keeps it in view. */
  private moveHighlightBy(delta: number): void {
    this.highlightedIndex = moveHighlight(this.highlightedIndex, delta, this.searchResults.length);
    void this.updateComplete.then(() => {
      const list = this.renderRoot.querySelector<HTMLElement>(".search-popover");
      const row = list?.querySelector<HTMLElement>(".search-result.highlighted");
      if (!list || !row) return;
      // Only the list scrolls: scrollIntoView could move the page as well.
      const l = list.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const top = l.top + list.clientTop;
      const bottom = top + list.clientHeight;
      if (r.top < top) list.scrollTop -= top - r.top;
      else if (r.bottom > bottom) list.scrollTop += r.bottom - bottom;
    });
  }

  /**
   * The mouse highlights a result only by really moving: rows that scroll
   * under a resting pointer fire events too and would undo the arrow keys.
   */
  private onResultPointer(ev: PointerEvent, index: number): void {
    const last = this.lastPointer;
    this.lastPointer = { x: ev.screenX, y: ev.screenY };
    if (last && (last.x !== ev.screenX || last.y !== ev.screenY)) this.highlightedIndex = index;
  }

  private onSearchKeydown = (ev: KeyboardEvent): void => {
    if (ev.key === "Escape") {
      if (this.popoverOpen) ev.preventDefault();
      this.clearSearch();
      return;
    }
    if (ev.key === "ArrowDown") {
      if (!this.resultsVisible || !this.searchResults.length) return;
      ev.preventDefault();
      this.moveHighlightBy(1);
      return;
    }
    if (ev.key === "ArrowUp") {
      if (!this.resultsVisible || !this.searchResults.length) return;
      ev.preventDefault();
      this.moveHighlightBy(-1);
      return;
    }
    if (ev.key === "Enter") {
      ev.preventDefault();
      // Results hidden by a scrolled-away search box: bring the box back into
      // view and show them, rather than add an item the user can't see.
      if (this.popoverOpen && this.popoverOutOfView) {
        this.revealSearchBox();
        this.positionPopover();
        return;
      }
      const highlighted =
        this.highlightedIndex >= 0 ? this.searchResults[this.highlightedIndex] : undefined;
      if (highlighted) {
        void this.addSearchResult(highlighted);
        return;
      }
      void this.searchAndAdd();
    }
  };

  private async runSearch(query: string): Promise<void> {
    const configEntryId = await this.ensureConfigEntryId();
    if (!configEntryId) return;

    const seq = ++this.searchSeq;
    this.searching = true;
    try {
      const response = await callRohlik<SearchProductResponse>(
        this.hass,
        configEntryId,
        "search_product",
        { product_name: query, limit: 8, favourite: this.favouriteOnly },
        true,
      );
      if (seq !== this.searchSeq) return;
      this.searchResults = response?.search_results ?? [];
      this.highlightedIndex = -1;
      this.searchAttempted = true;
      // Async completion: don't scroll the card under the user (no reveal).
      if (this.searchQuery.trim().length >= SEARCH_MIN_CHARS) this.openPopover({ reveal: false });
    } catch {
      if (seq !== this.searchSeq) return;
      this.searchResults = [];
      this.searchError = this.t("search_error");
      this.searchAttempted = true;
      if (this.searchQuery.trim().length >= SEARCH_MIN_CHARS) this.openPopover({ reveal: false });
    } finally {
      if (seq === this.searchSeq) this.searching = false;
    }
  }

  private async searchAndAdd(): Promise<void> {
    const text = this.searchQuery.trim();
    if (!text) return;

    const configEntryId = await this.ensureConfigEntryId();
    if (!configEntryId) return;

    const { quantity, name } = parseQuickAdd(text);
    // Same immediate feedback as the "+" button: close the popover, clear
    // the box and show an "Adding…" line while the integration refreshes.
    this.clearSearch();
    this.addingName = name;
    this.error = null;
    try {
      const response = await callRohlik<SearchAndAddResponse>(
        this.hass,
        configEntryId,
        "search_and_add_to_cart",
        { product_name: name, quantity, favourite: this.favouriteOnly },
        true,
      );
      if (response && response.success === false) {
        this.error = response.message || this.t("search_add_error");
        return;
      }
      await this.loadItems();
    } catch {
      this.error = this.t("search_add_error");
    } finally {
      this.addingName = null;
    }
  }

  private async addSearchResult(result: SearchResult): Promise<void> {
    const entityId = this.entityId("shopping_cart");
    const configEntryId = await this.ensureConfigEntryId();
    if (!entityId || !configEntryId) return;
    const { quantity } = parseQuickAdd(this.searchQuery.trim());
    // add_to_cart re-reads the cart before it returns, so
    // give feedback right away: close the popover, clear the box and show an
    // "Adding…" status line until the cart reloads.
    this.clearSearch();
    this.addingName = result.name ?? "";
    this.error = null;
    const { added, lines } = await addPieces(
      { hass: this.hass, configEntryId, entityId },
      result.id,
      quantity,
      piecesOf(this.lines, result.id),
    );
    if (!added) this.error = this.t("search_add_error");
    this.showCart(lines);
    this.addingName = null;
  }

  private toggleFavouriteOnly = (): void => {
    this.favouriteOnly = !this.favouriteOnly;
    const trimmed = this.searchQuery.trim();
    if (trimmed.length >= SEARCH_MIN_CHARS) void this.runSearch(trimmed);
  };

  private clearSearch(): void {
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
    this.searchSeq++; // a late response must not bring results back
    this.searchQuery = "";
    this.searchResults = [];
    this.searchError = null;
    this.searching = false;
    this.searchAttempted = false;
    this.closePopover();
  }

  protected render(): TemplateResult | typeof nothing {
    if (!this.config) return nothing;

    const cartEntityId = this.entityId("shopping_cart");
    const priceEntityId = this.entityId("cart_price");
    if (!cartEntityId || !priceEntityId) {
      return html`<ha-card>${this.renderError(this.t("missing_entities"))}</ha-card>`;
    }

    const priceState = this.state("cart_price");
    const total = this.totalOverride ?? (priceState ? parseFloat(priceState.state) : 0);
    // `Can Order` mirrors Rohlík's submitConditionPassed, which is only true
    // once slot, address and payment are all set at checkout — it says
    // nothing about the minimum order value. Judge the minimum ourselves.
    const readyToSubmit = Boolean(this.attr("cart_price", "Can Order"));
    // An explicit `min_order` wins (0 = do not judge); otherwise use the
    // shop's own minimum, which HA-RohlikCZ 1.3+ reports on `cart_price`.
    const shopMinimum = Number(this.attr("cart_price", "Minimum Order Price"));
    const minOrder = this.config.min_order ?? (Number.isFinite(shopMinimum) ? shopMinimum : 0);
    const noLimitLeft = Number(this.state("no_limit")?.state) > 0;
    const belowMinimum = minOrder > 0 && !noLimitLeft && total < minOrder;
    const totalItemsAttr = this.attr("cart_price", "Total items");
    const totalItems =
      this.itemsOverride ?? (typeof totalItemsAttr === "number" ? totalItemsAttr : this.lines.length);
    const isEmpty = this.lines.length === 0;

    const showSearch = this.config.show_search !== false;
    const showBrand = this.config.show_brand !== false;
    const grouped = this.config.group_by_category === true;
    const maxItems = this.effectiveMaxItems();
    const showOrderButton = this.config.show_order_button !== false;
    const canOrderNow = !isEmpty;

    return html`
      <ha-card style=${styleMap(this.accentStyle)}>
        <div class="header">
          <ha-icon icon="mdi:cart"></ha-icon>
          <span class="title">${this.config.name || this.t("title")}</span>
          ${isEmpty
            ? nothing
            : readyToSubmit
              ? html`<span class="chip ok">${this.t("ready_to_order")}</span>`
              : belowMinimum
                ? html`<span class="chip warn">${this.t("below_minimum")}</span>`
                : minOrder > 0
                  ? html`<span class="chip ok">${this.t("can_order")}</span>`
                  : nothing}
        </div>

        <div class="big">${this.money(Number.isFinite(total) ? total : 0)}</div>
        <div class="caption">
          ${isEmpty ? this.t("empty_cart") : this.t("items_count", { count: totalItems })}
        </div>
        ${isEmpty ? this.renderEmptyHint() : nothing}
        ${belowMinimum && !isEmpty
          ? html`<div class="hint minimum-hint">
              ${this.t("below_minimum_by", { amount: this.money(minOrder - total) })}
            </div>`
          : nothing}
        ${this.loadError ? this.renderError(this.loadError) : nothing}
        ${this.error
          ? html`<div class="error" role="alert">
              <span class="error-text">${this.error}</span>
              ${this.renderDismiss(() => (this.error = null))}
            </div>`
          : nothing}
        ${this.lostLines.map((line) => this.renderLost(line))}
        ${showSearch ? this.renderSearch() : nothing}
        ${this.addingName !== null
          ? html`<div class="adding">${this.renderSpinner()} ${this.t("adding", { name: this.addingName })}</div>`
          : nothing}
        ${!isEmpty ? this.renderLines(grouped, showBrand, maxItems) : nothing}

        <div class="footer-row">
          ${this.renderFreshness()}
          <div class="footer-actions">
            <button
              class="btn ghost"
              ?disabled=${this.loading}
              @click=${() => void this.loadItems()}
            >
              ${this.t("refresh")}
            </button>
            ${showOrderButton ? this.renderOrderButton(canOrderNow) : nothing}
          </div>
        </div>
      </ha-card>
    `;
  }

  private renderDismiss(onClick: () => void): TemplateResult {
    return html`
      <button class="icon-btn" title=${this.t("dismiss")} aria-label=${this.t("dismiss")} @click=${onClick}>
        <ha-icon icon="mdi:close"></ha-icon>
      </button>
    `;
  }

  private renderLost(line: LostLine): TemplateResult {
    return html`
      <div class="error lost" role="alert">
        <span class="error-text">${this.t("lost_line", { name: line.name })}</span>
        <button class="btn ghost" ?disabled=${this.addingName !== null} @click=${() => void this.putBack(line)}>
          ${this.t("put_back", { count: line.quantity })}
        </button>
        ${this.renderDismiss(() => this.dismissLost(line))}
      </div>
    `;
  }

  private renderOrderButton(enabled: boolean): TemplateResult {
    const url = resolveCheckoutUrl(this.config.checkout_url, this.shop.cartUrl);
    return html`
      <a
        class=${classMap({ btn: true, order: true, disabled: !enabled })}
        href=${enabled ? url : nothing}
        target="_blank"
        rel="noopener noreferrer"
        aria-disabled=${enabled ? nothing : "true"}
        title=${enabled ? this.t(url === this.shop.url ? "order_hint_shop" : "order_hint", { shop: this.shop.name }) : this.t("empty_cart")}
      >
        <ha-icon icon="mdi:cart-arrow-right"></ha-icon>
        ${this.t("order")}
      </a>
    `;
  }

  private renderEmptyHint(): TemplateResult | typeof nothing {
    const items = this.attr("last_order", "Items");
    if (typeof items !== "number") return nothing;
    return html`<div class="hint">${this.t("last_order_hint", { count: items })}</div>`;
  }

  private renderSearch(): TemplateResult {
    return html`
      <div class="search">
        <div class="search-box">
          <ha-icon icon="mdi:magnify"></ha-icon>
          <input
            type="text"
            role="combobox"
            aria-expanded=${this.resultsVisible ? "true" : "false"}
            aria-controls="cart-search-listbox"
            aria-autocomplete="list"
            aria-activedescendant=${this.resultsVisible && this.highlightedIndex >= 0
              ? `cart-search-option-${this.highlightedIndex}`
              : nothing}
            .value=${this.searchQuery}
            placeholder=${this.t("search_placeholder")}
            @input=${this.onSearchInput}
            @keydown=${this.onSearchKeydown}
            @focus=${this.onSearchFocus}
          />
          ${this.searching ? this.renderSpinner() : nothing}
          <button
            class=${classMap({ "icon-btn": true, active: this.favouriteOnly })}
            title=${this.t("favourite_only")}
            @click=${this.toggleFavouriteOnly}
          >
            <ha-icon icon=${this.favouriteOnly ? "mdi:heart" : "mdi:heart-outline"}></ha-icon>
          </button>
        </div>
        ${this.resultsVisible ? this.renderSearchPopover() : nothing}
      </div>
    `;
  }

  /**
   * Floats over the page instead of pushing card content — `position: fixed`,
   * positioned from the search box's own `getBoundingClientRect()` and kept
   * in sync on scroll/resize while open (see `positionPopover`).
   */
  private renderSearchPopover(): TemplateResult {
    const style = this.popoverRect
      ? {
          left: `${this.popoverRect.left}px`,
          top: `${this.popoverRect.top}px`,
          width: `${this.popoverRect.width}px`,
        }
      : { display: "none" };
    const pictures = this.showPictures(this.searchResults);

    return html`
      <div
        id="cart-search-listbox"
        class=${classMap({ "search-popover": true, pictures })}
        role="listbox"
        style=${styleMap(style)}
      >
        ${this.searchError
          ? html`<div class="popover-error">${this.searchError}</div>`
          : this.searchResults.length
            ? repeat(
                this.searchResults,
                (result) => result.id,
                (result, index) => this.renderSearchResult(result, index, pictures),
              )
            : this.searchAttempted && !this.searching
              ? html`<div class="popover-empty">${this.t("no_results")}</div>`
              : nothing}
      </div>
    `;
  }

  private renderSpinner(): TemplateResult {
    // `ha-circular-progress` was removed in HA 2025.4; `ha-spinner` replaced it.
    if (customElements.get("ha-spinner")) {
      return html`<ha-spinner size="tiny" aria-hidden="true"></ha-spinner>`;
    }
    return html`<div class="spinner"></div>`;
  }

  /** Picture column wanted, and at least one of the rows has a picture to put in it. */
  private showPictures(rows: readonly { image?: unknown }[]): boolean {
    return this.config.show_images !== false && hasPictures(rows);
  }

  private renderSearchResult(result: SearchResult, index: number, pictures: boolean): TemplateResult {
    const secondary = [result.brand, result.amount].filter(Boolean).join(" · ");
    const highlighted = index === this.highlightedIndex;
    return html`
      <div
        id="cart-search-option-${index}"
        class=${classMap({ row: true, "search-result": true, highlighted })}
        role="option"
        aria-selected=${highlighted ? "true" : "false"}
        @pointermove=${(ev: PointerEvent) => this.onResultPointer(ev, index)}
      >
        ${pictures ? renderThumb(imageUrl(result.image)) : nothing}
        <div class="cell">
          <div class="name">${result.name}</div>
          ${secondary ? html`<div class="secondary">${secondary}</div>` : nothing}
        </div>
        <div class="price">${result.price}</div>
        <button
          class="icon-btn"
          title=${this.t("add")}
          @click=${() => void this.addSearchResult(result)}
        >
          <ha-icon icon="mdi:plus"></ha-icon>
        </button>
      </div>
    `;
  }

  private renderLines(grouped: boolean, showBrand: boolean, maxItems: number): TemplateResult {
    const limit = maxItems > 0 ? maxItems : this.lines.length;
    const visibleLines = this.expanded ? this.lines : this.lines.slice(0, limit);
    const showToggle = this.lines.length > limit;
    const maxHeight = this.listMaxHeight();
    const listStyle = maxHeight > 0 ? { maxHeight: `${maxHeight}px` } : {};
    // Judged over the whole cart, so "Show all" doesn't shift the visible rows.
    const pictures = this.showPictures(this.lines);

    return html`
      <div class=${classMap({ lines: true, pictures })} style=${styleMap(listStyle)}>
        ${grouped
          ? repeat(
              groupByCategory(visibleLines),
              (group) => group.category ?? "__uncategorised__",
              (group) => html`
                <div class="category-header">${group.category ?? this.t("uncategorised")}</div>
                ${repeat(
                  group.lines,
                  (line) => line.uid,
                  (line) => this.renderLine(line, showBrand, pictures),
                )}
              `,
            )
          : repeat(
              visibleLines,
              (line) => line.uid,
              (line) => this.renderLine(line, showBrand, pictures),
            )}
      </div>
      ${showToggle
        ? html`
            <button class="btn ghost show-toggle" @click=${() => (this.expanded = !this.expanded)}>
              ${this.expanded
                ? this.t("show_less")
                : this.t("show_all", { count: this.lines.length })}
            </button>
          `
        : nothing}
    `;
  }

  private renderLine(line: CartLine, showBrand: boolean, pictures: boolean): TemplateResult {
    const pending = this.pendingUids.has(line.uid);
    const secondary = [line.category, showBrand ? line.brand : undefined]
      .filter((value): value is string => Boolean(value))
      .join(" · ");

    return html`
      <div class=${classMap({ row: true, "cart-line": true, pending })}>
        ${pictures ? renderThumb(line.image) : nothing}
        <div class="cell">
          <div class="name">${line.name}</div>
          ${secondary ? html`<div class="secondary">${secondary}</div>` : nothing}
        </div>
        <div class="line-end">
          <div class="stepper">
            <button
              class="step-btn"
              ?disabled=${pending}
              title=${this.t("remove")}
              @click=${() => void this.changeQuantity(line, -1)}
            >
              −
            </button>
            <span class="qty">${line.quantity}</span>
            <button
              class="step-btn"
              ?disabled=${pending}
              @click=${() => void this.changeQuantity(line, 1)}
            >
              +
            </button>
          </div>
          <div class="line-price">${this.money(line.price, line.currency)}</div>
          <button
            class="icon-btn remove"
            ?disabled=${pending}
            title=${this.t("remove")}
            @click=${() => void this.removeItem(line.uid)}
          >
            <ha-icon icon="mdi:close"></ha-icon>
          </button>
        </div>
      </div>
    `;
  }
}

registerCard({
  type: "rohlik-cart-card",
  documentationURL: "https://github.com/dvejsada/rohlik-cz-HA-cards/blob/main/docs/cards/cart-card.md",
  getEntitySuggestion: suggestForKeys("rohlik-cart-card", [
    "shopping_cart", "cart_price",
  ]),
  name: "Rohlík.cz Shopping Cart",
  description: "Live cart contents, quantity steppers and product search for Rohlík.cz.",
});
