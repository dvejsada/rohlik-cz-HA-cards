import { describe, expect, it } from "vitest";
import {
  addPieces,
  lineOf,
  piecesOf,
  readLiveCart,
  setLineQuantity,
  withProduct,
  type CartAccess,
} from "../src/cards/cart-card/change";
import type { HomeAssistant } from "../src/core/types";

const MILK = 1;

type Mode = "ok" | "rejected" | "applied-but-failed";

/**
 * A shop with its own cart plus Home Assistant's copy of it, like HA-RohlikCZ:
 * the copy is re-read after every change, successful or not.
 */
function shop(quantity: number, copyQuantity = quantity) {
  const sim = {
    cart: quantity > 0 ? { uid: "u1", quantity } : null,
    copy: copyQuantity > 0 ? { uid: "u1", quantity: copyQuantity } : null,
    remove: "ok" as Mode,
    add: "ok" as Mode,
    liveFails: false,
    refreshFails: false,
    calls: [] as string[],
  };
  let uid = 1;
  const refresh = (): void => {
    if (!sim.refreshFails) sim.copy = sim.cart && { ...sim.cart };
  };
  const step = (mode: Mode, apply: () => void): void => {
    if (mode !== "rejected") apply();
    refresh();
    if (mode !== "ok") throw new Error(mode);
  };
  const hass = {
    callWS: async () => ({
      items: sim.copy
        ? [
            {
              uid: sim.copy.uid,
              summary: `Milk (${sim.copy.quantity}) - ${sim.copy.quantity * 20}.0 CZK`,
              description: `Product ID: ${MILK}`,
            },
          ]
        : [],
    }),
    callService: async (_domain: string, service: string, data: Record<string, unknown>) => {
      sim.calls.push(service);
      if (service === "get_cart_content") {
        if (sim.liveFails) throw new Error("shop unreachable");
        const products = sim.cart
          ? [
              {
                id: String(MILK),
                cart_item_id: sim.cart.uid,
                name: "Milk",
                quantity: sim.cart.quantity,
                price: 20,
                currency: "CZK",
image: "https://cdn.example/milk.jpg",
              },
            ]
          : [];
        return { response: { products } };
      }
      if (service === "update_data") refresh();
      if (service === "remove_item") {
        // Home Assistant looks the item up in its copy first.
        if (sim.copy?.uid !== data["item"]) throw new Error("Unable to find to-do list item");
        step(sim.remove, () => {
          if (sim.cart?.uid === data["item"]) sim.cart = null;
        });
      }
      if (service === "add_to_cart") {
        step(sim.add, () => {
          uid += 1;
          sim.cart = {
            uid: `u${uid}`,
            quantity: (sim.cart?.quantity ?? 0) + Number(data["quantity"]),
          };
        });
      }
      return {};
    },
  };
  const access: CartAccess = {
    hass: hass as unknown as HomeAssistant,
    configEntryId: "entry",
    entityId: "todo.cart",
  };
  const change = async (delta: number) => {
    const line = lineOf(await readLiveCart(access), MILK)!;
    const result = await setLineQuantity(access, line, line.quantity + delta);
    return { outcome: result.outcome, shown: result.lines && piecesOf(result.lines, MILK) };
  };
  return { sim, access, change };
}

describe("readLiveCart", () => {
  it("reads the shop's products like the to-do list's lines", async () => {
    const { access } = shop(2);
    expect(await readLiveCart(access)).toEqual([
      { uid: "u1", name: "Milk", quantity: 2, price: 20, productId: MILK, currency: "CZK", image: "https://cdn.example/milk.jpg" },
    ]);
  });

  it("throws rather than report an empty cart when the answer has none", async () => {
    const hass = { callService: async () => ({ response: {} }) } as unknown as HomeAssistant;
    await expect(readLiveCart({ hass, configEntryId: "e", entityId: "t" })).rejects.toThrow();
  });
});

describe("setLineQuantity", () => {
  it("counts from the shop's quantity, not from an old copy", async () => {
    const { sim, change } = shop(5, 2);
    expect(await change(-1)).toEqual({ outcome: "done", shown: 4 });
    expect(sim.cart?.quantity).toBe(4);
  });

  it("refreshes Home Assistant first when the line has another id by now", async () => {
    const { sim, change } = shop(3);
    sim.cart = { uid: "other", quantity: 3 };
    expect(await change(-1)).toEqual({ outcome: "done", shown: 2 });
    expect(sim.calls).toEqual(["get_cart_content", "update_data", "remove_item", "add_to_cart"]);
  });

  it("only deletes when nothing is left", async () => {
    const { sim, change } = shop(1);
    expect(await change(-1)).toEqual({ outcome: "done", shown: 0 });
    expect(sim.calls).toEqual(["get_cart_content", "remove_item"]);
  });

  it("reports the product as lost when the delete timed out but was applied", async () => {
    const { sim, change } = shop(4);
    sim.remove = "applied-but-failed";
    expect(await change(1)).toEqual({ outcome: "lost", shown: 0 });
  });

  it("reports a failure and the real quantity when nothing was deleted", async () => {
    const { sim, change } = shop(4);
    sim.remove = "rejected";
    expect(await change(1)).toEqual({ outcome: "failed", shown: 4 });
  });

  it("is done when deleting the last piece only seemed to fail", async () => {
    const { sim, change } = shop(1);
    sim.remove = "applied-but-failed";
    expect(await change(-1)).toEqual({ outcome: "done", shown: 0 });
  });

  it("reports the product as lost when it can't be added again", async () => {
    const { sim, change } = shop(3);
    sim.add = "rejected";
    expect(await change(-1)).toEqual({ outcome: "lost", shown: 0 });
  });

  it("does not call it lost when the add timed out but was applied", async () => {
    const { sim, change } = shop(3);
    sim.add = "applied-but-failed";
    expect(await change(-1)).toEqual({ outcome: "done", shown: 2 });
    // Also when the integration could not re-read the cart in between.
    sim.refreshFails = true;
    expect(await change(-1)).toEqual({ outcome: "done", shown: 1 });
  });

  it("shows the shop's quantity when the integration's re-read failed", async () => {
    const { sim, change } = shop(3);
    sim.refreshFails = true;
    expect(await change(-1)).toEqual({ outcome: "done", shown: 2 });
  });

  it("falls back to the copy when the shop can't be asked, without the deleted line", async () => {
    const { sim, access } = shop(3);
    const line = lineOf(await readLiveCart(access), MILK)!;
    sim.liveFails = true;
    sim.refreshFails = true;
    sim.add = "rejected";
    const result = await setLineQuantity(access, line, 2);
    expect(result).toEqual({ outcome: "lost", lines: [] });
  });
});

describe("addPieces", () => {
  it("adds without asking the shop again when all is well", async () => {
    const { sim, access } = shop(0);
    const { added, lines } = await addPieces(access, MILK, 1, 0);
    expect([added, piecesOf(lines!, MILK)]).toEqual([true, 1]);
    expect(sim.calls).toEqual(["add_to_cart"]);
  });

  it("counts an add that timed out but went through", async () => {
    const { sim, access } = shop(1);
    sim.add = "applied-but-failed";
    sim.refreshFails = true;
    const { added, lines } = await addPieces(access, MILK, 1, 1);
    expect([added, piecesOf(lines!, MILK)]).toEqual([true, 2]);
  });

  it("reports a failed add, with the shop's quantity", async () => {
    const { sim, access } = shop(5, 2);
    sim.add = "rejected";
    const { added, lines } = await addPieces(access, MILK, 1, 2);
    expect([added, piecesOf(lines!, MILK)]).toEqual([false, 5]);
  });
});

describe("withProduct", () => {
  it("takes only the one product from the newer read", () => {
    const line = (productId: number, quantity: number) => ({
      uid: `${productId}`,
      name: "",
      quantity,
      price: 1,
      productId,
    });
    const merged = withProduct([line(1, 1), line(2, 5)], [line(1, 2), line(2, 4)], 1);
    expect([piecesOf(merged, 1), piecesOf(merged, 2)]).toEqual([2, 5]);
    expect(withProduct([line(1, 1)], [], 1)).toEqual([]);
  });
});
