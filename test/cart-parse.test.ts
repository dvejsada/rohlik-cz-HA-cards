import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHECKOUT_URL,
  groupByCategory,
  hasPictures,
  moveHighlight,
  parseQuickAdd,
  parseTodoItem,
  resolveCheckoutUrl,
  stillLost,
  withLost,
  type CartLine,
} from "../src/cards/cart-card/parse";

describe("parseTodoItem", () => {
  it("parses the ISO currency HA-RohlikCZ 1.1+ prints", () => {
    expect(parseTodoItem({ uid: "a", summary: "Mléko (2) - 39.8 CZK" })).toEqual({
      uid: "a",
      name: "Mléko",
      quantity: 2,
      price: 39.8,
      currency: "CZK",
    });
    expect(parseTodoItem({ uid: "b", summary: "Milch (1) - 1.29 EUR" })?.currency).toBe("EUR");
    expect(parseTodoItem({ uid: "c", summary: "Tej (3) - 899.0 HUF" })?.price).toBe(899);
  });

  it("parses a summary with no currency at all", () => {
    expect(parseTodoItem({ uid: "d", summary: "Chleba (1) - 45.0" })).toEqual({
      uid: "d",
      name: "Chleba",
      quantity: 1,
      price: 45,
    });
  });

  it("parses a normal summary + full description", () => {
    const line = parseTodoItem({
      uid: "item-1",
      summary: "Mléko polotučné 1l (2) - 39.8 Kč",
      description: "Category: Mléčné výrobky\nBrand: Rohlík\nProduct ID: 12345",
    });
    expect(line).toEqual({
      uid: "item-1",
      name: "Mléko polotučné 1l",
      quantity: 2,
      price: 39.8,
      category: "Mléčné výrobky",
      brand: "Rohlík",
      productId: 12345,
      currency: "CZK",
    });
  });

  it("uses the LAST (<int>) before ' - ' when the name itself has parentheses", () => {
    const line = parseTodoItem({
      uid: "item-2",
      summary: "Piškoty (BeBe Dobré Ráno) (3) - 89.7 Kč",
    });
    expect(line?.name).toBe("Piškoty (BeBe Dobré Ráno)");
    expect(line?.quantity).toBe(3);
    expect(line?.price).toBe(89.7);
  });

  it("parses a whole-number price like 349.0", () => {
    const line = parseTodoItem({ uid: "item-3", summary: "Víno (1) - 349.0 Kč" });
    expect(line?.price).toBe(349.0);
    expect(line?.quantity).toBe(1);
  });

  it("is lenient about description line order", () => {
    const line = parseTodoItem({
      uid: "item-4",
      summary: "Chleba (1) - 45.0 Kč",
      description: "Product ID: 999\nBrand: Penam\nCategory: Pečivo",
    });
    expect(line).toMatchObject({ category: "Pečivo", brand: "Penam", productId: 999 });
  });

  it("tolerates a missing description entirely", () => {
    const line = parseTodoItem({ uid: "item-5", summary: "Jogurt (4) - 15.6 Kč" });
    expect(line).toEqual({ uid: "item-5", name: "Jogurt", quantity: 4, price: 15.6, currency: "CZK" });
  });

  it("tolerates a description with only some lines present", () => {
    const line = parseTodoItem({
      uid: "item-6",
      summary: "Máslo (1) - 52.0 Kč",
      description: "Brand: Madeta",
    });
    expect(line?.brand).toBe("Madeta");
    expect(line?.category).toBeUndefined();
    expect(line?.productId).toBeUndefined();
  });

  it("returns null when the summary does not match the expected shape", () => {
    expect(parseTodoItem({ uid: "bad-1", summary: "not a cart line at all" })).toBeNull();
    expect(parseTodoItem({ uid: "bad-2", summary: "" })).toBeNull();
  });

  it("returns null for a malformed price or quantity", () => {
    expect(parseTodoItem({ uid: "bad-3", summary: "Rohlík (x) - 10 Kč" })).toBeNull();
  });

  it("ignores an unparsable Product ID line rather than throwing", () => {
    const line = parseTodoItem({
      uid: "item-7",
      summary: "Vejce (1) - 79.9 Kč",
      description: "Product ID: not-a-number",
    });
    expect(line?.productId).toBeUndefined();
  });

  it("reads the picture URL of the Image line, colons included (1.4+)", () => {
    const line = parseTodoItem({
      uid: "item-8",
      summary: "Máslo (1) - 52.0 CZK",
      description:
        "Category: Mléčné výrobky\nBrand: Madeta\nProduct ID: 102012\nImage: https://cdn.example.test:8443/a/1.jpg?v=1:2",
    });
    expect(line).toMatchObject({
      productId: 102012,
      image: "https://cdn.example.test:8443/a/1.jpg?v=1:2",
    });
  });

  it("ignores an Image line that is not an http(s) URL", () => {
    const line = parseTodoItem({
      uid: "item-9",
      summary: "Máslo (1) - 52.0 CZK",
      description: "Image: None",
    });
    expect(line?.image).toBeUndefined();
  });
});

describe("hasPictures", () => {
  it("is true as soon as one row has a picture", () => {
    expect(hasPictures([{ image: null }, { image: "https://cdn.example.test/1.jpg" }])).toBe(true);
  });

  it("is false when no row has a usable one", () => {
    expect(hasPictures([])).toBe(false);
    expect(hasPictures([{}, { image: null }, { image: "" }, { image: "images/1.jpg" }])).toBe(false);
  });
});

describe("parseQuickAdd", () => {
  it("parses a leading integer as the quantity", () => {
    expect(parseQuickAdd("3 Mléko")).toEqual({ quantity: 3, name: "Mléko" });
  });

  it("parses a trailing (<int>) as the quantity", () => {
    expect(parseQuickAdd("Mléko (3)")).toEqual({ quantity: 3, name: "Mléko" });
  });

  it("defaults to quantity 1 for plain text", () => {
    expect(parseQuickAdd("Mléko")).toEqual({ quantity: 1, name: "Mléko" });
  });

  it("defaults to quantity 1 for a multi-word name with no marker", () => {
    expect(parseQuickAdd("Mléko polotučné 1l")).toEqual({
      quantity: 1,
      name: "Mléko polotučné 1l",
    });
  });

  it("trims surrounding whitespace", () => {
    expect(parseQuickAdd("  2   Rohlík  ")).toEqual({ quantity: 2, name: "Rohlík" });
  });

  it("handles an empty string", () => {
    expect(parseQuickAdd("")).toEqual({ quantity: 1, name: "" });
  });
});

describe("groupByCategory", () => {
  const line = (overrides: Partial<CartLine>): CartLine => ({
    uid: overrides.uid ?? "u",
    name: overrides.name ?? "n",
    quantity: overrides.quantity ?? 1,
    price: overrides.price ?? 1,
    ...overrides,
  });

  it("sorts groups alphabetically by category name", () => {
    const lines = [
      line({ uid: "1", category: "Zelenina" }),
      line({ uid: "2", category: "Mléčné výrobky" }),
      line({ uid: "3", category: "Pečivo" }),
    ];
    expect(groupByCategory(lines).map((g) => g.category)).toEqual([
      "Mléčné výrobky",
      "Pečivo",
      "Zelenina",
    ]);
  });

  it("puts the uncategorised bucket last", () => {
    const lines = [
      line({ uid: "1", category: undefined }),
      line({ uid: "2", category: "Nápoje" }),
    ];
    const groups = groupByCategory(lines);
    expect(groups.map((g) => g.category)).toEqual(["Nápoje", undefined]);
    expect(groups[1].lines.map((l) => l.uid)).toEqual(["1"]);
  });

  it("keeps lines of the same category together and preserves their order", () => {
    const lines = [
      line({ uid: "1", category: "Pečivo" }),
      line({ uid: "2", category: "Nápoje" }),
      line({ uid: "3", category: "Pečivo" }),
    ];
    const groups = groupByCategory(lines);
    const pecivo = groups.find((g) => g.category === "Pečivo");
    expect(pecivo?.lines.map((l) => l.uid)).toEqual(["1", "3"]);
  });

  it("omits the uncategorised bucket entirely when every line has a category", () => {
    const lines = [line({ uid: "1", category: "Ovoce" })];
    expect(groupByCategory(lines).some((g) => g.category === undefined)).toBe(false);
  });

  it("returns an empty array for no lines", () => {
    expect(groupByCategory([])).toEqual([]);
  });
});

describe("resolveCheckoutUrl", () => {
  it("falls back to the default Rohlík cart URL when unset", () => {
    expect(resolveCheckoutUrl(undefined)).toBe(DEFAULT_CHECKOUT_URL);
  });

  it("falls back when the configured URL is blank", () => {
    expect(resolveCheckoutUrl("   ")).toBe(DEFAULT_CHECKOUT_URL);
  });

  it("trims and returns a configured URL", () => {
    expect(resolveCheckoutUrl("  https://example.com/cart  ")).toBe("https://example.com/cart");
  });
});

describe("moveHighlight", () => {
  it("moves down from nothing highlighted to the first row", () => {
    expect(moveHighlight(-1, 1, 3)).toBe(0);
  });

  it("moves down through the list and clamps at the last row", () => {
    expect(moveHighlight(0, 1, 3)).toBe(1);
    expect(moveHighlight(2, 1, 3)).toBe(2);
  });

  it("moves up and deselects instead of wrapping past the first row", () => {
    expect(moveHighlight(1, -1, 3)).toBe(0);
    expect(moveHighlight(0, -1, 3)).toBe(-1);
    expect(moveHighlight(-1, -1, 3)).toBe(-1);
  });

  it("returns -1 for an empty list regardless of direction", () => {
    expect(moveHighlight(-1, 1, 0)).toBe(-1);
    expect(moveHighlight(0, -1, 0)).toBe(-1);
  });
});

describe("resolveCheckoutUrl with a shop", () => {
  it("falls back to the shop's cart page", () => {
    expect(resolveCheckoutUrl(undefined, "https://www.knuspr.de")).toBe("https://www.knuspr.de");
    expect(resolveCheckoutUrl(" https://x.test/cart ", "https://www.knuspr.de")).toBe("https://x.test/cart");
  });
});

describe("lost lines", () => {
  const milk = { productId: 1, name: "Milk", quantity: 2 };
  const eggs = { productId: 2, name: "Eggs", quantity: 1 };

  it("keeps one entry per product", () => {
    expect(withLost([milk, eggs], { ...milk, quantity: 3 })).toEqual([eggs, { ...milk, quantity: 3 }]);
  });

  it("drops products that are in the cart after all", () => {
    const cart: CartLine[] = [
      { uid: "a", name: "Milk", quantity: 3, price: 60, productId: 1 },
      { uid: "b", name: "Unknown", quantity: 1, price: 1 },
    ];
    expect(stillLost([milk, eggs], cart)).toEqual([eggs]);
    expect(stillLost([milk], [])).toEqual([milk]);
  });
});
