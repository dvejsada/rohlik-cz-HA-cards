/**
 * Standalone mock of the Home Assistant frontend for previewing/screenshotting
 * the Rohlík.cz cards outside a real HA instance.
 *
 * Exposes:
 *   - installShims()   — defines <ha-card>, <ha-icon>, <ha-circular-progress>
 *   - installFixedClock() — freezes `Date.now()` / `new Date()` (no args) so
 *     every screenshot is deterministic regardless of when this script runs.
 *   - buildHass(options) — returns a `hass` object matching src/core/types.ts,
 *     shaped after docs/DESIGN.md's entity contract, for one of four delivery
 *     states ("arriving" | "ordered" | "none" | "delivered").
 *   - DEVICE_ID, writeDeliveredMemory(lang) — localStorage helper for the
 *     "delivered" state (see src/cards/delivery-card/memory.ts).
 *
 * No network access anywhere in this file — every icon/spinner is inline
 * markup, every "CDN" url below is illustrative text only, never fetched.
 */

// ---------------------------------------------------------------------------
// Fixed clock — 2026-09-13T17:42:00+02:00. Matches the "arriving" scenario's
// ETA exactly (so its progress bar sits at a clean 50%) and is reused as the
// reference instant for every other state.
// ---------------------------------------------------------------------------
export const FIXED_NOW_ISO = "2026-09-13T17:42:00+02:00";
const FIXED_NOW_MS = new Date(FIXED_NOW_ISO).getTime();

export function installFixedClock() {
  const RealDate = Date;
  class MockDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(FIXED_NOW_MS);
      else super(...args);
    }
    static now() {
      return FIXED_NOW_MS;
    }
  }
  // eslint-disable-next-line no-global-assign
  window.Date = MockDate;
}

// ---------------------------------------------------------------------------
// Custom element shims. Each defines its own shadow root so its internal
// styles apply correctly even when placed inside another element's shadow
// DOM (exactly like the real ha-card/ha-icon/ha-circular-progress).
// ---------------------------------------------------------------------------

const GLYPHS = {
  "mdi:truck-delivery": "🚚",
  "mdi:truck-fast": "🚀",
  "mdi:cart": "🛒",
  "mdi:calendar-clock": "📅",
  "mdi:account-star": "★",
  "mdi:chart-timeline-variant": "📈",
  "mdi:refresh": "⟳",
  "mdi:magnify": "🔍",
  "mdi:heart": "♥",
  "mdi:heart-outline": "♡",
  "mdi:plus": "+",
  "mdi:minus": "−",
  "mdi:close": "×",
  "mdi:map-marker": "📍",
  "mdi:eye": "👁",
  "mdi:eye-outline": "👁",
  "mdi:lightning-bolt": "⚡",
  "mdi:leaf": "🍃",
  "mdi:cash-multiple": "💰",
  "mdi:shopping": "🛍",
  "mdi:cash-100": "💵",
  "mdi:human-male-female-child": "👪",
  "mdi:recycle": "♻",
  "mdi:check": "✓",
  "mdi:chevron-down": "▾",
  "mdi:chevron-up": "▴",
};

export function installShims() {
  if (!customElements.get("ha-card")) {
    customElements.define(
      "ha-card",
      class extends HTMLElement {
        constructor() {
          super();
          const root = this.attachShadow({ mode: "open" });
          root.innerHTML = `
            <style>
              /* Mirrors HA's ha-card (src/components/ha-card.ts): a bare
                 <slot>, so the card's own children are laid out by the
                 host (our cards make it a flex column), and a themeable
                 1px border. No padding or overflow of its own. */
              :host {
                display: block;
                position: relative;
                border-radius: var(--ha-card-border-radius, 12px);
                border-width: var(--ha-card-border-width, 1px);
                border-style: solid;
                border-color: var(--ha-card-border-color, var(--divider-color, #e0e0e0));
                background: var(--ha-card-background, var(--card-background-color, #fff));
                box-shadow: var(--ha-card-box-shadow, none);
                color: var(--primary-text-color, #212121);
                box-sizing: border-box;
              }
            </style>
            <slot></slot>
          `;
        }
      },
    );
  }

  if (!customElements.get("ha-icon")) {
    customElements.define(
      "ha-icon",
      class extends HTMLElement {
        static get observedAttributes() {
          return ["icon"];
        }
        constructor() {
          super();
          this._root = this.attachShadow({ mode: "open" });
        }
        connectedCallback() {
          this._render();
        }
        attributeChangedCallback() {
          this._render();
        }
        _render() {
          const icon = this.getAttribute("icon") || "";
          const glyph = GLYPHS[icon] || (icon.split(":")[1] || "?").slice(0, 1).toUpperCase();
          this._root.innerHTML = `
            <style>
              :host {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: var(--mdc-icon-size, 24px);
                height: var(--mdc-icon-size, 24px);
                color: var(--icon-primary-color, inherit);
                flex-shrink: 0;
              }
              svg { display: block; width: 100%; height: 100%; }
              text { font-family: -apple-system, "Segoe UI Emoji", sans-serif; }
            </style>
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="11" fill="currentColor" opacity="0.14"></circle>
              <text x="12" y="16.5" text-anchor="middle" font-size="12" fill="currentColor">${glyph}</text>
            </svg>
          `;
        }
      },
    );
  }

  if (!customElements.get("ha-circular-progress")) {
    customElements.define(
      "ha-circular-progress",
      class extends HTMLElement {
        constructor() {
          super();
          const size = this.getAttribute("size") === "small" ? 16 : 28;
          const root = this.attachShadow({ mode: "open" });
          root.innerHTML = `
            <style>
              :host { display: inline-block; width: ${size}px; height: ${size}px; }
              .ring {
                width: 100%; height: 100%; border-radius: 50%;
                border: 2px solid color-mix(in srgb, var(--primary-color, #03a9f4) 25%, transparent);
                border-top-color: var(--primary-color, #03a9f4);
                animation: spin 0.8s linear infinite;
                box-sizing: border-box;
              }
              @keyframes spin { to { transform: rotate(360deg); } }
            </style>
            <div class="ring"></div>
          `;
        }
      },
    );
  }
}

// ---------------------------------------------------------------------------
// Mock data
// ---------------------------------------------------------------------------

export const DEVICE_ID = "3fae1c2b7d8e4f5a9b0c1d2e3f4a5b6c";
export const DEVICE_NAME = "Dan Vejsada";
export const CONFIG_ENTRY_ID = "01HXAMPLECONFIGENTRYID0000000001";

function eid(domain, key) {
  return `${domain}.dan_vejsada_${key}`;
}
const CART_ENTITY_ID = "todo.dan_vejsada_rohlik_shopping_cart";

/** Builds one `hass.states[x]` entry. */
function st(state, attributes = {}) {
  return {
    state: String(state),
    attributes,
    last_changed: FIXED_NOW_ISO,
    last_updated: FIXED_NOW_ISO,
  };
}

// ---- Delivery-slot capacities: express 22 % (warn), standard 78 % (ok), eco 90 % (ok) ----
const SLOTS = {
  express_slot: {
    start: "2026-09-13T18:00:00+02:00",
    end: "2026-09-13T18:20:00+02:00",
    price: 49,
    capacityPercent: 22,
    capacityMessage: "Rychle mizí",
    title: "Expres",
    subtitle: "Doručení do 20 minut",
  },
  standard_slot: {
    start: "2026-09-14T10:00:00+02:00",
    end: "2026-09-14T12:00:00+02:00",
    price: 0,
    capacityPercent: 78,
    capacityMessage: "Dostatek kapacity",
    title: "Standard",
    subtitle: null,
  },
  eco_slot: {
    start: "2026-09-14T14:00:00+02:00",
    end: "2026-09-14T18:00:00+02:00",
    price: 29,
    capacityPercent: 90,
    capacityMessage: "Volno",
    title: "Eko",
    subtitle: "4hodinové okno",
  },
};

// ---- 11 realistic Czech grocery cart items (`image`: a file in ./thumbs; one has none) ----
const CART_ITEMS = [
  { name: "Mléko polotučné 1l", qty: 2, price: 43.8, category: "Mléčné výrobky", brand: "Rohlík", id: 100234, image: "milch" },
  { name: "Rohlíky tukové 4ks", qty: 3, price: 38.7, category: "Pečivo", brand: "Penam", id: 100456, image: "semmel" },
  { name: "Vejce M 10ks", qty: 1, price: 59.9, category: "Mléčné výrobky", brand: "Rohlík", id: 100789, image: "eier" },
  { name: "Banány 1kg", qty: 1, price: 34.9, category: "Ovoce a zelenina", brand: "Rohlík", id: 101011, image: "banane" },
  { name: "Kuřecí prsa 500g", qty: 2, price: 179.8, category: "Maso a ryby", brand: "Vodňanské kuře", id: 101234, image: "haehnchen" },
  { name: "Jogurt bílý 150g", qty: 4, price: 39.6, category: "Mléčné výrobky", brand: "Danone", id: 101456, image: "joghurt" },
  { name: "Toaletní papír 8ks", qty: 1, price: 149.0, category: "Drogerie", brand: "Zewa", id: 101678, image: "papier" },
  { name: "Minerální voda 1.5l", qty: 6, price: 101.4, category: "Nápoje", brand: "Mattoni", id: 101890, image: "wasser" },
  { name: "Máslo 250g", qty: 2, price: 109.8, category: "Mléčné výrobky", brand: "Madeta", id: 102012, image: "butter" },
  { name: "Mražená zelenina mix 450g", qty: 2, price: 79.8, category: "Mražené potraviny", brand: "Bonduelle", id: 102234 },
  { name: "Těstoviny špagety 500g", qty: 3, price: 98.7, category: "Trvanlivé potraviny", brand: "Barilla", id: 102456, image: "nudeln" },
];

/** Cart contents for `?cart=`: the 11 items above, none, or 40 (layout checks). */
function cartItemsFor(kind) {
  if (kind === "empty") return [];
  if (kind === "many") {
    return Array.from({ length: 40 }, (_, i) => {
      const base = CART_ITEMS[i % CART_ITEMS.length];
      return { ...base, name: `${base.name} #${i + 1}`, id: base.id + i * 1000 };
    });
  }
  return CART_ITEMS;
}

// ---- Favourites (invented products; 100234 and 100456 are also in CART_ITEMS, so they show the stepper) ----
const thumb = (name) => new URL(`./thumbs/${name}.svg`, import.meta.url).href;

const FAVOURITES = [
  { id: 100234, name: "Mléko polotučné 1l", amount: "1 l", price: 21.9, currency: "CZK", in_stock: true, on_sale: false, image: thumb("milch") },
  { id: 100456, name: "Rohlíky tukové 4ks", amount: "4 ks", price: 12.9, currency: "CZK", in_stock: true, on_sale: false, image: thumb("semmel") },
  { id: 300103, name: "Bio vejce M, 10 ks", amount: "10 ks", price: 124.8, currency: "CZK", in_stock: true, on_sale: false, image: thumb("eier") },
  { id: 300107, name: "Špagety z tvrdé pšenice", amount: "500 g", price: 42.2, currency: "CZK", in_stock: true, on_sale: true, image: thumb("nudeln") },
  { id: 300108, name: "Máslo", amount: "250 g", price: 87.2, currency: "CZK", in_stock: false, on_sale: false, image: thumb("butter") },
  { id: 300104, name: "Banány", amount: "ca. 1 kg", price: 49.8, currency: "CZK", in_stock: true, on_sale: false, image: thumb("banane") },
  { id: 300105, name: "Jablka Gala", amount: "1 kg", price: 69.8, currency: "CZK", in_stock: true, on_sale: false, image: thumb("apfel") },
  { id: 300106, name: "Minerální voda perlivá", amount: "1,5 l", price: 19.8, currency: "CZK", in_stock: true, on_sale: false, image: thumb("wasser") },
  { id: 300111, name: "Ovesné vločky jemné", amount: "500 g", price: 32.2, currency: "CZK", in_stock: true, on_sale: false, image: null },
  { id: 300112, name: "Bio jogurt bílý 3,6 %", amount: "500 g", price: 37.2, currency: "CZK", in_stock: true, on_sale: false, image: null },
];

// ---- Items of the upcoming order (invented; the first 11 are the "ordered" state's order) ----
const ORDER_ITEMS = [
  { id: 400101, name: "Mléko polotučné", quantity: 2, price: 43.8, textual_amount: "1 l", image: thumb("milch") },
  { id: 400102, name: "Rohlíky tukové", quantity: 3, price: 38.7, textual_amount: "4 ks", image: thumb("semmel") },
  { id: 400103, name: "Vejce M", quantity: 1, price: 59.9, textual_amount: "10 ks", image: thumb("eier") },
  { id: 400104, name: "Banány", quantity: 1, price: 34.9, textual_amount: "cca 1 kg", image: thumb("banane") },
  { id: 400105, name: "Kuřecí prsa bez kosti a kůže, chlazená", quantity: 2, price: 179.8, textual_amount: "500 g", image: null },
  { id: 400106, name: "Jogurt bílý", quantity: 4, price: 39.6, textual_amount: "150 g", image: null },
  { id: 400107, name: "Toaletní papír třívrstvý", quantity: 1, price: 149, textual_amount: "8 ks", image: null },
  { id: 400108, name: "Minerální voda perlivá", quantity: 6, price: 101.4, textual_amount: "1,5 l", image: thumb("wasser") },
  { id: 400109, name: "Máslo", quantity: 2, price: 109.8, textual_amount: "250 g", image: thumb("butter") },
  { id: 400110, name: "Mražená zelenina mix", quantity: 2, price: 79.8, textual_amount: "450 g", image: null },
  { id: 400111, name: "Špagety z tvrdé pšenice", quantity: 3, price: 98.7, textual_amount: "500 g", image: thumb("nudeln") },
  { id: 400112, name: "Jablka Gala", quantity: 1, price: 44.9, textual_amount: "1 kg", image: thumb("apfel") },
  { id: 400113, name: "Eidam 30 % plátky", quantity: 2, price: 69.8, textual_amount: "100 g", image: null },
  { id: 400114, name: "Šunka od kosti", quantity: 1, price: 49.9, textual_amount: "150 g", image: null },
  { id: 400115, name: "Chléb konzumní kmínový", quantity: 1, price: 42.9, textual_amount: "1 200 g", image: null },
  { id: 400116, name: "Brambory varné typ B", quantity: 1, price: 39.9, textual_amount: "2 kg", image: null },
  { id: 400117, name: "Rajčata cherry na větvičce", quantity: 1, price: 49.9, textual_amount: "250 g", image: null },
  { id: 400118, name: "Okurka salátová", quantity: 2, price: 33.8, textual_amount: "1 ks", image: null },
  { id: 400119, name: "Ovesné vločky jemné", quantity: 1, price: 32.2, textual_amount: "500 g", image: null },
  { id: 400120, name: "Hladká mouka", quantity: 2, price: 37.8, textual_amount: "1 kg", image: null },
  { id: 400121, name: "Kečup jemný", quantity: 1, price: 54.9, textual_amount: "500 g", image: null },
  { id: 400122, name: "Zrnková káva Espresso", quantity: 1, price: 94.6, textual_amount: "250 g", image: null },
  { id: 400123, name: "Dárek: vánoční sušenky", quantity: 1, price: 0, textual_amount: "1 ks", image: null },
];

/** The `is_ordered` attributes for `?items=`: the order as above, 40 lines, or without items (before 1.4). */
function orderAttributes(orderData, kind) {
  if (kind === "none") return { order_data: orderData };
  if (kind !== "many") return { order_data: orderData, items: ORDER_ITEMS.slice(0, orderData.itemsCount) };
  const items = Array.from({ length: 40 }, (_, i) => {
    const base = ORDER_ITEMS[i % ORDER_ITEMS.length];
    return { ...base, id: base.id + i * 1000, name: `${base.name} #${i + 1}` };
  });
  return { order_data: { ...orderData, itemsCount: items.length }, items };
}

/** Delivery windows for three days after FIXED_NOW: hours 8-21, 15-min windows on top. */
function buildDeliverySlots() {
  const slots = [];
  const days = ["2026-09-14", "2026-09-15", "2026-09-16"];
  const labels = ["Zítra", "Út", "St"];
  let id = 1;
  days.forEach((date, d) => {
    for (let h = 8; h < 22; h++) {
      const hh = String(h).padStart(2, "0");
      const next = String(h + 1).padStart(2, "0");
      // Mornings fill up first; the first day is booked out until 11.
      const free = d === 0 && h < 11 ? 0 : Math.min(95, 20 + ((h * 7 + d * 13) % 70));
      slots.push({ id: id++, date, day: labels[d], since: `${date}T${hh}:00:00+02:00`, till: `${date}T${next}:00:00+02:00`, minutes: 60, free, price: 0, premium: false, eco: h >= 10 && h < 14 });
      for (let q = 0; q < 4; q++) {
        const m1 = String(q * 15).padStart(2, "0");
        const end = q === 3 ? `${next}:00` : `${hh}:${String((q + 1) * 15).padStart(2, "0")}`;
        const qfree = free === 0 ? 0 : Math.max(0, free - 10 * ((q + h) % 3));
        slots.push({ id: id++, date, day: labels[d], since: `${date}T${hh}:${m1}:01+02:00`, till: `${date}T${end}:00+02:00`, minutes: 15, free: qfree, price: 0, premium: true, eco: false });
      }
    }
  });
  return slots;
}

// ---- Spending analytics ----
const BY_YEAR = {
  2023: { total: 18320.5, order_count: 40 },
  2024: { total: 24870.15, order_count: 55 },
  2025: { total: 24659.0, order_count: 53 },
  2026: { total: 28450.75, order_count: 62 },
};
const ALLTIME_TOTAL = Object.values(BY_YEAR).reduce((s, y) => s + y.total, 0);
const ALLTIME_ORDERS = Object.values(BY_YEAR).reduce((s, y) => s + y.order_count, 0);

const CATEGORIES_L0_YEAR = [
  { name: "Potraviny", spent: 19870.4, units: 612, avg_unit_price: 32.5 },
  { name: "Drogerie", spent: 4120.3, units: 58, avg_unit_price: 71.05 },
  { name: "Nápoje", spent: 2860.05, units: 140, avg_unit_price: 20.43 },
  { name: "Ostatní", spent: 1600.0, units: 34, avg_unit_price: 47.06 },
];
const CATEGORIES_L0_ALL = [
  { name: "Potraviny", spent: 68210.9, units: 2340, avg_unit_price: 29.15 },
  { name: "Drogerie", spent: 14320.5, units: 210, avg_unit_price: 68.19 },
  { name: "Nápoje", spent: 9840.0, units: 505, avg_unit_price: 19.49 },
  { name: "Ostatní", spent: 3929.0, units: 88, avg_unit_price: 44.65 },
];

const CATEGORIES_L1_YEAR = [
  { name: "Mléčné výrobky", spent: 6820.4, units: 410, avg_unit_price: 16.6 },
  { name: "Pečivo", spent: 3120.9, units: 380, avg_unit_price: 8.2 },
  { name: "Ovoce a zelenina", spent: 4980.2, units: 290, avg_unit_price: 17.17 },
  { name: "Maso a ryby", spent: 6210.75, units: 130, avg_unit_price: 47.77 },
  { name: "Nápoje", spent: 2860.05, units: 140, avg_unit_price: 20.43 },
  { name: "Drogerie", spent: 2340.3, units: 45, avg_unit_price: 52.01 },
  { name: "Mražené potraviny", spent: 1380.4, units: 62, avg_unit_price: 22.26 },
  { name: "Trvanlivé potraviny", spent: 737.75, units: 55, avg_unit_price: 13.41 },
];
const CATEGORIES_L1_ALL = [
  { name: "Mléčné výrobky", spent: 23100.6, units: 1520, avg_unit_price: 15.2 },
  { name: "Ovoce a zelenina", spent: 17840.1, units: 1080, avg_unit_price: 16.52 },
  { name: "Maso a ryby", spent: 15920.4, units: 340, avg_unit_price: 46.82 },
  { name: "Pečivo", spent: 10870.3, units: 1290, avg_unit_price: 8.43 },
  { name: "Nápoje", spent: 9840.0, units: 505, avg_unit_price: 19.49 },
  { name: "Drogerie", spent: 8420.6, units: 165, avg_unit_price: 51.03 },
  { name: "Mražené potraviny", spent: 5900.2, units: 240, avg_unit_price: 24.58 },
  { name: "Trvanlivé potraviny", spent: 4340.4, units: 310, avg_unit_price: 14.0 },
  { name: "Domácnost", spent: 3568.4, units: 70, avg_unit_price: 50.98 },
];

const CATEGORIES_L2_YEAR = [
  { name: "Trvanlivé mléko", spent: 2410.3, units: 180, avg_unit_price: 13.39 },
  { name: "Jogurty", spent: 1980.4, units: 210, avg_unit_price: 9.43 },
  { name: "Sýry", spent: 2429.7, units: 90, avg_unit_price: 27.0 },
  { name: "Kuřecí maso", spent: 3120.6, units: 68, avg_unit_price: 45.89 },
  { name: "Hovězí maso", spent: 1890.15, units: 22, avg_unit_price: 85.92 },
  { name: "Čerstvé pečivo", spent: 2210.5, units: 260, avg_unit_price: 8.5 },
  { name: "Balené pečivo", spent: 910.4, units: 120, avg_unit_price: 7.59 },
  { name: "Zelenina", spent: 3120.2, units: 190, avg_unit_price: 16.42 },
  { name: "Ovoce", spent: 1860.0, units: 100, avg_unit_price: 18.6 },
  { name: "Minerálky", spent: 1640.4, units: 88, avg_unit_price: 18.64 },
];
const CATEGORIES_L2_ALL = CATEGORIES_L2_YEAR.map((c) => ({
  ...c,
  spent: Math.round(c.spent * 3.6 * 100) / 100,
  units: Math.round(c.units * 3.6),
}));

const CATEGORIES_L3_YEAR = [
  { name: "Mléko polotučné", spent: 1210.4, units: 90, avg_unit_price: 13.45 },
  { name: "Mléko plnotučné", spent: 890.3, units: 62, avg_unit_price: 14.36 },
  { name: "Jogurt bílý", spent: 980.2, units: 110, avg_unit_price: 8.91 },
  { name: "Jogurt ochucený", spent: 1000.2, units: 100, avg_unit_price: 10.0 },
  { name: "Eidam", spent: 1420.1, units: 55, avg_unit_price: 25.82 },
  { name: "Kuřecí prsa", spent: 1980.4, units: 40, avg_unit_price: 49.51 },
  { name: "Kuřecí stehna", spent: 1140.2, units: 28, avg_unit_price: 40.72 },
  { name: "Rohlíky", spent: 1310.5, units: 180, avg_unit_price: 7.28 },
  { name: "Toustový chléb", spent: 900.0, units: 80, avg_unit_price: 11.25 },
  { name: "Banány", spent: 980.3, units: 60, avg_unit_price: 16.34 },
];
const CATEGORIES_L3_ALL = CATEGORIES_L3_YEAR.map((c) => ({
  ...c,
  spent: Math.round(c.spent * 3.6 * 100) / 100,
  units: Math.round(c.units * 3.6),
}));

const ITEMS_YEAR = [
  { name: "Mléko polotučné 1l Rohlík", id: 100234, spent: 610.2, units: 42, avg_unit_price: 14.53 },
  { name: "Rohlík tukový", id: 100456, spent: 480.9, units: 220, avg_unit_price: 2.19 },
  { name: "Vejce M 10ks", id: 100789, spent: 899.9, units: 15, avg_unit_price: 59.99 },
  { name: "Banány 1kg", id: 101011, spent: 780.4, units: 42, avg_unit_price: 18.58 },
  { name: "Kuřecí prsa 500g", id: 101234, spent: 1350.6, units: 15, avg_unit_price: 90.04 },
  { name: "Jogurt bílý 150g Danone", id: 101456, spent: 594.0, units: 60, avg_unit_price: 9.9 },
  { name: "Minerální voda 1.5l Mattoni", id: 101890, spent: 811.2, units: 48, avg_unit_price: 16.9 },
  { name: "Máslo 250g Madeta", id: 102012, spent: 933.3, units: 17, avg_unit_price: 54.9 },
];
const ITEMS_ALL = ITEMS_YEAR.map((c) => ({
  ...c,
  spent: Math.round(c.spent * 3.6 * 100) / 100,
  units: Math.round(c.units * 3.6),
}));

// ---- Monthly history for the spending card's "Month" period chart ----
// 12 months ending on the current (fixed-clock) month; the last entry's
// `max` matches `monthly_spent`'s live state below, since the real sensor
// keeps climbing through the month and the card overrides the current
// month with the live state anyway.
const MONTHLY_SPENT_ENTITY_ID = eid("sensor", "monthly_spent");
const MONTHLY_HISTORY = [
  { monthsAgo: 11, max: 1980.4 },
  { monthsAgo: 10, max: 2410.9 },
  { monthsAgo: 9, max: 1875.2 },
  { monthsAgo: 8, max: 2660.75 },
  { monthsAgo: 7, max: 2110.3 },
  { monthsAgo: 6, max: 1790.6 },
  { monthsAgo: 5, max: 2950.15 },
  { monthsAgo: 4, max: 2205.4 },
  { monthsAgo: 3, max: 2480.9 },
  { monthsAgo: 2, max: 1690.25 },
  { monthsAgo: 1, max: 2870.6 },
  { monthsAgo: 0, max: 2340.5 },
];

// ---------------------------------------------------------------------------

/**
 * Builds a full mock `hass` object for `state` ("arriving" | "ordered" |
 * "none" | "delivered") in `lang` ("cs" | "en" | "de"; see mock-de.js for the German data).
 */
export function buildHass({ lang = "cs", state = "arriving", cart = "default", items = "default" } = {}) {
  // A copy with stable uids: the mock's cart actions below change it.
  const cartItems = cartItemsFor(cart).map((item, i) => ({ ...item, uid: `cart-item-${i + 1}` }));
  const cartTotal = cartItems.reduce((sum, i) => sum + i.price, 0);
  const states = {};
  const entities = {};

  function add(domain, key, entityState, attributes) {
    const entityId = key === "shopping_cart" ? CART_ENTITY_ID : eid(domain, key);
    states[entityId] = st(entityState, attributes);
    entities[entityId] = {
      entity_id: entityId,
      device_id: DEVICE_ID,
      platform: "rohlikcz",
      translation_key: key,
      name: null,
    };
  }

  // ---- binary_sensor ----
  const isOrdered = state === "arriving" || state === "ordered";
  let orderData = null;
  if (state === "arriving") {
    orderData = {
      id: "24681012",
      orderTime: "2026-09-13T09:05:00+02:00",
      itemsCount: 23,
      priceComposition: { total: { amount: 1486 } },
      deliverySlot: { since: "2026-09-13T17:00:00+02:00", till: "2026-09-13T19:00:00+02:00" },
      status: "on_the_way",
    };
  } else if (state === "ordered") {
    orderData = {
      id: "24681099",
      orderTime: "2026-09-13T17:10:00+02:00",
      itemsCount: 11,
      priceComposition: { total: { amount: 935.4 } },
      deliverySlot: { since: "2026-09-14T08:00:00+02:00", till: "2026-09-14T10:00:00+02:00" },
      status: "confirmed",
    };
  }
  add("binary_sensor", "is_ordered", isOrdered ? "on" : "off", orderData ? orderAttributes(orderData, items) : {});

  add(
    "binary_sensor",
    "is_reserved",
    state === "none" ? "on" : "off",
    state === "none"
      ? {
          since: "2026-09-14T08:00:00+02:00",
          till: "2026-09-14T10:00:00+02:00",
          expiresAt: "2026-09-13T20:00:00+02:00",
        }
      : {},
  );
  add("binary_sensor", "is_express_available", "on", {});
  add("binary_sensor", "is_premium", "on", {
    type: "Xtra",
    payment_type: "yearly",
    expiration_date: "2027-04-12T00:00:00+02:00",
    remaining_days: 214,
    start_date: "2025-04-12T00:00:00+02:00",
    end_date: "2027-04-12T00:00:00+02:00",
    remaining_orders_without_limit: 3,
    remaining_free_express: 2,
  });
  add("binary_sensor", "is_reusable", "on", {});
  add("binary_sensor", "is_parent", "on", {});

  // ---- sensor: delivery timing ----
  add("sensor", "first_delivery", "Zítra 8:00", {
    delivery_location: "Praha 5 - Smíchov, Plzeňská 8",
    delivery_type: "Rozvoz",
  });

  const since = state === "arriving" ? "2026-09-13T17:00:00+02:00" : state === "ordered" ? "2026-09-14T08:00:00+02:00" : "unknown";
  const till = state === "arriving" ? "2026-09-13T19:00:00+02:00" : state === "ordered" ? "2026-09-14T10:00:00+02:00" : "unknown";
  const eta = state === "arriving" ? "2026-09-13T17:58:00+02:00" : "unknown";
  add("sensor", "next_order_since", since, {});
  add("sensor", "next_order_till", till, {});
  add("sensor", "delivery_time", eta, {});

  // ---- sensor/binary_sensor: live tracking (HA-RohlikCZ 1.3+) ----
  const trackedOrder = state === "arriving" ? "24681012" : state === "ordered" ? "24681099" : null;
  add(
    "sensor",
    "delivery_status",
    state === "arriving" ? "on_the_way" : state === "ordered" ? "in_queue" : "unknown",
    { order_id: trackedOrder, updated: "2026-09-13T17:41:00+02:00" },
  );
  add("sensor", "stops_before", state === "arriving" ? 2 : "unknown", {});
  add("sensor", "courier_distance", state === "arriving" ? 1.42 : "unknown", { unit_of_measurement: "km" });
  add("sensor", "delivery_time_remaining", state === "arriving" ? 16 : "unknown", {
    unit_of_measurement: "min",
    source: state === "arriving" ? "tracking" : "slot",
  });
  add("binary_sensor", "last_mile", "off", { lead_minutes: 5, order_id: trackedOrder });
  add("binary_sensor", "courier_at_door", "off", { order_id: trackedOrder, latched: false });

  if (state === "arriving") {
    add("sensor", "delivery_info", "Kurýr je 2 zastávky od vás", {
      "Order Id": "24681012",
      "Updated At": "2026-09-13T17:39:00+02:00",
      Title: "Doručení",
      "Additional Content": "Řidič: Petr K. · SPZ 5A1 2345",
    });
  } else if (state === "ordered") {
    add("sensor", "delivery_info", "Objednávka byla přijata a připravuje se", {
      "Order Id": "24681099",
      "Updated At": "2026-09-13T17:32:00+02:00",
      Title: "Stav objednávky",
      "Additional Content": "",
    });
  } else {
    add("sensor", "delivery_info", "unknown", {});
  }

  // "last_order" baseline vs. the "delivered" scenario's own order.
  if (state === "delivered") {
    add("sensor", "last_order", "2026-09-13T12:15:00+02:00", { Items: 9, Price: 612.5 });
  } else {
    add("sensor", "last_order", "2026-09-11T19:20:00+02:00", { Items: 18, Price: 845.5 });
  }

  // ---- sensor: delivery slots ----
  for (const [key, slot] of Object.entries(SLOTS)) {
    add("sensor", key, slot.start, {
      "Delivery Slot End": slot.end,
      "Remaining Capacity Percent": slot.capacityPercent,
      "Remaining Capacity Message": slot.capacityMessage,
      Price: slot.price,
      Title: slot.title,
      Subtitle: slot.subtitle,
      entity_picture: `https://cdn.example-rohlik-assets.test/icons/${key}.png`,
    });
  }

  // ---- sensor: cart ----
  add("sensor", "cart_price", cartTotal, {
    "Total items": cartItems.length,
    "Can Order": false,
    "Minimum Order Price": 500,
    unit_of_measurement: lang === "cs" ? "Kč" : "CZK",
  });

  // ---- sensor: account ----
  add("sensor", "credit_amount", 312, {});
  add("sensor", "bags_amount", 6, { "Max Bags": 10, "Deposit Amount": 300, "Deposit Currency": "CZK" });
  add("sensor", "premium_days", 214, {
    "Premium Type": "Xtra Yearly",
    "Payment Date": "2025-04-12T00:00:00+02:00",
    "Start Date": "2025-04-12T00:00:00+02:00",
    "End Date": "2027-04-12T00:00:00+02:00",
  });
  add("sensor", "no_limit", 3, {});
  add("sensor", "free_express", 2, {});
  add("sensor", "updated", "2026-09-13T17:38:00+02:00", {});

  // ---- sensor: spending ----
  add("sensor", "monthly_spent", 2340.5, {
    monthly_total: 2340.5,
    processed_count: 7,
    average_order_value: 334.35,
    current_month: "2026-09",
  });
  add("sensor", "yearly_spent", BY_YEAR[2026].total, {
    year: 2026,
    order_count: BY_YEAR[2026].order_count,
    average_order_value: Math.round((BY_YEAR[2026].total / BY_YEAR[2026].order_count) * 100) / 100,
  });
  add("sensor", "alltime_spent", Math.round(ALLTIME_TOTAL * 100) / 100, {
    order_count: ALLTIME_ORDERS,
    average_order_value: Math.round((ALLTIME_TOTAL / ALLTIME_ORDERS) * 100) / 100,
    first_order_date: "2023-01-15T10:00:00+01:00",
    tracking_since: "2023-01-15T10:00:00+01:00",
    by_year: BY_YEAR,
  });

  function addBreakdown(key, categories, { year } = {}) {
    const total = Math.round(categories.reduce((s, c) => s + c.spent, 0) * 100) / 100;
    add("sensor", key, total, {
      total_count: categories.length,
      categories,
      ...(year !== undefined ? { year } : {}),
      enriched_orders: Math.round((year ? BY_YEAR[2026].order_count : ALLTIME_ORDERS) * 0.92),
      total_orders: year ? BY_YEAR[2026].order_count : ALLTIME_ORDERS,
    });
  }
  addBreakdown("categories_l0_this_year", CATEGORIES_L0_YEAR, { year: 2026 });
  addBreakdown("categories_l0_all_time", CATEGORIES_L0_ALL);
  addBreakdown("categories_this_year", CATEGORIES_L1_YEAR, { year: 2026 });
  addBreakdown("categories_all_time", CATEGORIES_L1_ALL);
  addBreakdown("categories_l2_this_year", CATEGORIES_L2_YEAR, { year: 2026 });
  addBreakdown("categories_l2_all_time", CATEGORIES_L2_ALL);
  addBreakdown("categories_l3_this_year", CATEGORIES_L3_YEAR, { year: 2026 });
  addBreakdown("categories_l3_all_time", CATEGORIES_L3_ALL);

  function addItems(key, items, { year } = {}) {
    const total = Math.round(items.reduce((s, c) => s + c.spent, 0) * 100) / 100;
    add("sensor", key, total, {
      total_count: items.length,
      items,
      ...(year !== undefined ? { year } : {}),
    });
  }
  addItems("items_this_year", ITEMS_YEAR, { year: 2026 });
  addItems("items_all_time", ITEMS_ALL);

  // ---- favourites + all delivery windows ----
  {
    add("sensor", "favourites", FAVOURITES.length, {
      products: FAVOURITES,
      updated: FIXED_NOW_ISO,
    });
    const windows = buildDeliverySlots();
    const free = windows.filter((w) => w.free > 0);
    add("sensor", "delivery_slots", free.length, { next_slots: free.slice(0, 5), revision: "preview" });
  }

  // ---- todo ----
  states[CART_ENTITY_ID] = st(cartItems.length, {});
  entities[CART_ENTITY_ID] = {
    entity_id: CART_ENTITY_ID,
    device_id: DEVICE_ID,
    platform: "rohlikcz",
    translation_key: "shopping_cart",
    name: null,
  };

  const callLog = [];

  const hass = {
    states,
    entities,
    devices: {
      [DEVICE_ID]: { id: DEVICE_ID, name: DEVICE_NAME, name_by_user: null, manufacturer: "Rohlík.cz" },
    },
    language: lang,
    locale: { language: lang },
    themes: {},
    connection: {},
    __calls: callLog,

    async callWS(msg) {
      callLog.push({ type: "callWS", msg });
      if (msg.type === "config/entity_registry/get") {
        return { config_entry_id: CONFIG_ENTRY_ID };
      }
      if (msg.type === "todo/item/list") {
        return {
          items: cartItems.map((item) => ({
            uid: item.uid,
            summary: `${item.name} (${item.qty}) - ${item.price} CZK`,
            status: "needs_action",
            description:
              `Category: ${item.category}\nBrand: ${item.brand}\nProduct ID: ${item.id}` +
              (item.image ? `\nImage: ${thumb(item.image)}` : ""),
          })),
        };
      }
      if (msg.type === "recorder/statistics_during_period") {
        const entityId = (msg.statistic_ids || [])[0];
        if (entityId !== MONTHLY_SPENT_ENTITY_ID) return {};
        const now = new Date();
        const rows = MONTHLY_HISTORY.map(({ monthsAgo, max }) => {
          const start = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
          const end = new Date(now.getFullYear(), now.getMonth() - monthsAgo + 1, 1);
          return { start: start.getTime(), end: end.getTime(), state: max, sum: max };
        });
        return { [entityId]: rows };
      }
      return {};
    },

    async callService(domain, service, data, target, notifyOnError, returnResponse) {
      callLog.push({ type: "callService", domain, service, data, target, returnResponse });
      if (domain === "rohlikcz" && service === "search_product") {
        return {
          context: {},
          response: {
            search_results: [
              { id: 200001, name: "Mléko polotučné 1l", price: "21.90 Kč", brand: "Rohlík", amount: "1 l", image: thumb("milch") },
              { id: 200002, name: "Mléko plnotučné 1l", price: "22.90 Kč", brand: "Rohlík", amount: "1 l", image: thumb("milch") },
              { id: 200003, name: "Mléko bez laktózy 1l", price: "34.90 Kč", brand: "Zott", amount: "1 l", image: null },
            ],
          },
        };
      }
      // Cart changes, so the steppers can be tried out. Only the to-do list
      // follows (cards re-read it themselves); the cart sensors stay as they are.
      if (domain === "todo" && service === "remove_item") {
        const index = cartItems.findIndex((item) => item.uid === data.item);
        if (index >= 0) cartItems.splice(index, 1);
      }
      if (domain === "rohlikcz" && service === "add_to_cart") {
        const line = cartItems.find((item) => item.id === data.product_id);
        const product = FAVOURITES.find((item) => item.id === data.product_id);
        if (line) {
          line.price = Math.round((line.price / line.qty) * (line.qty + data.quantity) * 10) / 10;
          line.qty += data.quantity;
        } else if (product) {
          cartItems.push({
            uid: `cart-item-new-${callLog.length}`,
            name: product.name,
            qty: data.quantity,
            price: Math.round(product.price * data.quantity * 10) / 10,
            category: "Oblíbené",
            brand: "Rohlík",
            id: product.id,
          });
        }
      }
      if (domain === "rohlikcz" && service === "get_cart_content") {
        const products = cartItems.map((item) => ({
          id: String(item.id), cart_item_id: item.uid, name: item.name, quantity: item.qty,
          price: item.price, category_name: item.category, brand: item.brand, currency: "CZK",
          image: item.image ? thumb(item.image) : null,
        }));
        return { context: {}, response: { total_items: products.length, products } };
      }
      if (domain === "rohlikcz" && service === "get_delivery_slots") {
        return { context: {}, response: { slots: buildDeliverySlots() } };
      }
      if (returnResponse) {
        return { context: {}, response: {} };
      }
      return { context: {} };
    },
  };

  return hass;
}

/** Writes the "an order finished ~1h ago" memory the delivery card/badge read for the "delivered" state. */
export function writeDeliveredMemory() {
  try {
    window.localStorage.setItem(
      `rohlik-delivery-last:${DEVICE_ID}`,
      JSON.stringify({
        orderId: "24681000",
        till: "2026-09-13T13:00:00+02:00",
        endedAt: "2026-09-13T16:50:00+02:00",
      }),
    );
  } catch {
    // ignore — private browsing / disabled storage
  }
}

export function clearDeliveryMemory() {
  try {
    window.localStorage.removeItem(`rohlik-delivery-last:${DEVICE_ID}`);
  } catch {
    // ignore
  }
}
