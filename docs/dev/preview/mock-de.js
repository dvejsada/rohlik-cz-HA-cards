/**
 * German preview data (`?lang=de`): turns the Czech mock `hass` into a
 * Knuspr.de account — German product names and shop texts, euro prices.
 *
 * It rewrites what `buildHass()` returns instead of duplicating it, so new
 * mock data shows up here too; a text missing from `TEXTS` just stays Czech.
 */

/** Whole strings and, inside longer ones (cart lines, descriptions), parts of them. */
const TEXTS = {
  // Products
  "Mléko polotučné 1l Rohlík": "Fettarme Milch 1 l",
  "Mléko polotučné 1l": "Fettarme Milch 1,5 %, 1 l",
  "Mléko plnotučné 1l": "Vollmilch 3,8 %, 1 l",
  "Mléko bez laktózy 1l": "Laktosefreie Milch, 1 l",
  "Rohlíky tukové 4ks": "Weizenbrötchen, 4 Stück",
  "Rohlík tukový": "Weizenbrötchen",
  "Vejce M 10ks": "Eier aus Bodenhaltung M, 10 Stück",
  "Bio vejce M, 10 ks": "Bio-Eier aus Freilandhaltung M, 10 Stück",
  "Banány 1kg": "Bananen, 1 kg",
  "Kuřecí prsa 500g": "Hähnchenbrustfilet, 500 g",
  "Jogurt bílý 150g Danone": "Naturjoghurt 150 g",
  "Jogurt bílý 150g": "Naturjoghurt, 150 g",
  "Bio jogurt bílý 3,6 %": "Bio-Naturjoghurt 3,6 %",
  "Toaletní papír 8ks": "Toilettenpapier, 8 Rollen",
  "Minerální voda 1.5l Mattoni": "Mineralwasser 1,5 l",
  "Minerální voda 1.5l": "Mineralwasser, 1,5 l",
  "Minerální voda perlivá": "Mineralwasser mit Kohlensäure",
  "Máslo 250g Madeta": "Deutsche Markenbutter 250 g",
  "Máslo 250g": "Deutsche Markenbutter, 250 g",
  "Mražená zelenina mix 450g": "Tiefkühl-Gemüsemischung, 450 g",
  "Těstoviny špagety 500g": "Spaghetti, 500 g",
  "Špagety z tvrdé pšenice": "Spaghetti aus Hartweizengrieß",
  "Jablka Gala": "Äpfel Gala",
  "Ovesné vločky jemné": "Zarte Haferflocken",
  "Vodňanské kuře": "Landhof",
  // Categories
  "Mléčné výrobky": "Milchprodukte & Eier",
  "Ovoce a zelenina": "Obst & Gemüse",
  "Maso a ryby": "Fleisch & Fisch",
  "Mražené potraviny": "Tiefkühlkost",
  "Trvanlivé potraviny": "Vorratsschrank",
  "Trvanlivé mléko": "Haltbare Milch",
  "Čerstvé pečivo": "Frisches Brot & Gebäck",
  "Balené pečivo": "Abgepacktes Brot",
  "Kuřecí maso": "Hähnchenfleisch",
  "Hovězí maso": "Rindfleisch",
  "Mléko polotučné": "Fettarme Milch",
  "Mléko plnotučné": "Vollmilch",
  "Jogurt bílý": "Naturjoghurt",
  "Jogurt ochucený": "Fruchtjoghurt",
  "Kuřecí prsa": "Hähnchenbrust",
  "Kuřecí stehna": "Hähnchenschenkel",
  "Toustový chléb": "Toastbrot",
  "Potraviny": "Lebensmittel",
  "Drogerie": "Drogerie",
  "Domácnost": "Haushalt",
  "Zelenina": "Gemüse",
  "Minerálky": "Mineralwasser",
  "Pečivo": "Brot & Gebäck",
  "Nápoje": "Getränke",
  "Ostatní": "Sonstiges",
  "Jogurty": "Joghurt",
  "Rohlíky": "Brötchen",
  "Banány": "Bananen",
  "Máslo": "Deutsche Markenbutter",
  "Ovoce": "Obst",
  "Eidam": "Edamer",
  "Sýry": "Käse",
  // Shop texts
  "Rychle mizí": "Schnell vergriffen",
  "Dostatek kapacity": "Viele Termine frei",
  "Doručení do 20 minut": "Lieferung in 20 Minuten",
  "4hodinové okno": "4-Stunden-Fenster",
  "Volno": "Frei",
  "Expres": "Express",
  "Eko": "Eco",
  "Rozvoz": "Lieferung",
  "Praha 5 - Smíchov, Plzeňská 8": "München-Schwabing, Leopoldstraße 8",
  "Zítra 8:00": "Morgen 08:00",
  "Zítra": "Morgen",
  "Kurýr je 2 zastávky od vás": "Dein Kurier ist noch 2 Stopps entfernt",
  "Doručení": "Lieferung",
  "Řidič: Petr K. · SPZ 5A1 2345": "Fahrer: Peter K. · Kennzeichen M-AB 2345",
  "Objednávka byla přijata a připravuje se": "Deine Bestellung ist eingegangen und wird vorbereitet",
  "Stav objednávky": "Bestellstatus",
  "Rohlík.cz": "Knuspr.de",
  "Rohlík": "Knuspr",
  " ks": " Stück",
};

const LETTER = "[\\p{L}\\p{N}]";
// Longest first, so "Máslo 250g" wins over "Máslo"; never inside a longer word.
const TEXT_RE = new RegExp(
  `(?<!${LETTER})(?:${Object.keys(TEXTS)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")})(?!${LETTER})| ks(?!${LETTER})`,
  "gu",
);

/** Roughly the exchange rate; keeps two decimals. */
const euros = (czk) => Math.round((czk / 25) * 100) / 100;

function text(value) {
  return value
    .replace(/(\d+(?:\.\d+)?) (?:CZK|Kč)/g, (_, n) => `${euros(Number(n)).toFixed(2)} EUR`)
    .replace(TEXT_RE, (match) => TEXTS[match])
    .replace(/^(?:CZK|Kč)$/, "EUR");
}

/** Keys that hold money when their value is a number. */
const MONEY_KEYS = new Set([
  "amount",
  "average_order_value",
  "avg_unit_price",
  "monthly_total",
  "price",
  "spent",
  "total",
  "Deposit Amount",
  "Minimum Order Price",
  "Price",
]);

/** `translation_key`s whose state is money. */
const MONEY_STATE = /^(?:cart_price|credit_amount|.*_spent|(?:categories|items)_.*)$/;

function convert(value, key) {
  if (typeof value === "string") return text(value);
  if (typeof value === "number") return MONEY_KEYS.has(key) ? euros(value) : value;
  if (Array.isArray(value)) return value.map((v) => convert(v, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, convert(v, k)]));
  }
  return value;
}

/** The German twin of a mock `hass` built by `buildHass({ lang: "de" })`. */
export function toKnuspr(hass) {
  const states = {};
  for (const [id, entity] of Object.entries(hass.states)) {
    const money = MONEY_STATE.test(hass.entities[id]?.translation_key ?? "");
    states[id] = convert(entity);
    if (money && Number.isFinite(Number(entity.state))) states[id].state = String(euros(Number(entity.state)));
  }
  return {
    ...hass,
    states,
    devices: convert(hass.devices),
    async callWS(msg) {
      const result = await hass.callWS(msg);
      if (msg.type !== "recorder/statistics_during_period") return convert(result);
      return Object.fromEntries(
        Object.entries(result).map(([id, rows]) => [
          id,
          rows.map((r) => ({ ...r, state: euros(r.state), sum: euros(r.sum) })),
        ]),
      );
    },
    async callService(...args) {
      return convert(await hass.callService(...args));
    },
  };
}
