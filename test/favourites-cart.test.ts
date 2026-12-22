import { describe, expect, it } from "vitest";
import { standingLosses, type LostPieces } from "../src/cards/favourites-card/cart";
import type { CartLine } from "../src/cards/cart-card/parse";

// Taking pieces out and adding them back is tested in cart-change.test.ts.

function line(uid: string, productId: number | undefined, quantity: number): CartLine {
  return { uid, name: uid, quantity, price: 1, productId };
}

describe("standingLosses", () => {
  const loss: LostPieces = { id: 1, name: "A", quantity: 3, retried: false };
  const losses = new Map([[1, loss]]);

  it("keeps a loss while the product is not in the cart", () => {
    expect(standingLosses(losses, [line("b", undefined, 1), line("c", 2, 9)])).toBe(losses);
    expect(standingLosses(losses, [])).toBe(losses);
  });

  it("ends it once the cart holds the product again", () => {
    expect(standingLosses(losses, [line("a", 1, 1)]).size).toBe(0);
  });
});
