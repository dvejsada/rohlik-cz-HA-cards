import { describe, expect, it } from "vitest";
import { firstItems, itemsOfShownOrder, listedOrderId, readOrderItems } from "../src/cards/delivery-card/items";
import type { HassEntity } from "../src/core/types";

function isOrdered(attributes: Record<string, unknown>, state = "on"): HassEntity {
  return { entity_id: "binary_sensor.x", state, attributes, last_changed: "", last_updated: "" };
}

const MILK = {
  id: 1,
  name: "Mléko polotučné",
  quantity: 2,
  price: 43.8,
  textual_amount: "1 l",
  image: "https://cdn.example/milk.jpg",
};

describe("readOrderItems", () => {
  it("reads a line as the integration sends it", () => {
    expect(readOrderItems(isOrdered({ items: [MILK] }))).toEqual([
      { name: "Mléko polotučné", amount: "1 l", quantity: 2, price: 43.8, image: "https://cdn.example/milk.jpg" },
    ]);
  });

  it("is empty without the attribute (older integration) or with an unusable one", () => {
    expect(readOrderItems(undefined)).toEqual([]);
    expect(readOrderItems(isOrdered({}))).toEqual([]);
    expect(readOrderItems(isOrdered({ items: [] }))).toEqual([]);
    expect(readOrderItems(isOrdered({ items: null }))).toEqual([]);
    expect(readOrderItems(isOrdered({ items: "2" }))).toEqual([]);
  });

  it("keeps lines with gaps, drops nameless and malformed ones", () => {
    const items = [
      null,
      "x",
      { id: 2, name: " " },
      { id: null, name: "Sleva", quantity: "2", price: null, textual_amount: "", image: "/local.jpg" },
      { id: 3, name: "Dárek", quantity: 1, price: 0 },
    ];
    expect(readOrderItems(isOrdered({ items }))).toEqual([
      { name: "Sleva", amount: "", quantity: null, price: null, image: null },
      { name: "Dárek", amount: "", quantity: 1, price: 0, image: null },
    ]);
  });
});

describe("listedOrderId", () => {
  it("normalises the id to a string", () => {
    expect(listedOrderId(isOrdered({ order_data: { id: 7 } }))).toBe("7");
    expect(listedOrderId(isOrdered({ order_data: { id: "7" } }))).toBe("7");
    expect(listedOrderId(isOrdered({ order_data: null }))).toBeNull();
    expect(listedOrderId(isOrdered({}))).toBeNull();
    expect(listedOrderId(undefined)).toBeNull();
  });
});

describe("itemsOfShownOrder", () => {
  const entity = isOrdered({ order_data: { id: 7 }, items: [MILK] });

  it("shows the listed order's items while ordered or arriving", () => {
    expect(itemsOfShownOrder(entity, "ordered", null)).toHaveLength(1);
    expect(itemsOfShownOrder(entity, "arriving", "7")).toHaveLength(1);
    // The previous order is still tracked, but the card shows the listed one.
    expect(itemsOfShownOrder(entity, "ordered", 6)).toHaveLength(1);
  });

  it("shows them when delivered only if that very order is still listed", () => {
    expect(itemsOfShownOrder(entity, "delivered", "7")).toHaveLength(1);
    expect(itemsOfShownOrder(entity, "delivered", 6)).toEqual([]);
    expect(itemsOfShownOrder(entity, "delivered", null)).toEqual([]);
    expect(itemsOfShownOrder(isOrdered({ items: [MILK] }), "delivered", 7)).toEqual([]);
  });

  it("never reads the attribute once the order is off the list", () => {
    const off = isOrdered({ order_data: { id: 7 }, items: [MILK] }, "off");
    expect(itemsOfShownOrder(off, "delivered", 7)).toEqual([]);
    expect(itemsOfShownOrder(off, "arriving", 7)).toEqual([]);
    expect(itemsOfShownOrder(entity, "none", 7)).toEqual([]);
    expect(itemsOfShownOrder(undefined, "ordered", null)).toEqual([]);
  });
});

describe("firstItems", () => {
  const lines = (n: number) => readOrderItems(isOrdered({ items: Array.from({ length: n }, () => MILK) }));

  it("shortens long orders only, never to hide just a line or two", () => {
    expect(firstItems(lines(3))).toHaveLength(3);
    expect(firstItems(lines(12))).toHaveLength(12);
    expect(firstItems(lines(13))).toHaveLength(10);
    expect(firstItems(lines(40))).toHaveLength(10);
  });
});
