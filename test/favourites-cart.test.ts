import { describe, expect, it } from "vitest";
import {
  piecesOf,
  planTakeOut,
  standingLosses,
  withoutDeleted,
  type LostPieces,
} from "../src/cards/favourites-card/cart";
import type { CartLine } from "../src/cards/cart-card/parse";

function line(uid: string, productId: number | undefined, quantity: number): CartLine {
  return { uid, name: uid, quantity, price: 1, productId };
}

describe("planTakeOut", () => {
  it("only deletes a line of one", () => {
    const a = line("a", 1, 1);
    expect(planTakeOut([a, line("b", 2, 5)], 1)).toEqual({ line: a, readd: 0 });
  });

  it("adds the rest of a larger line back", () => {
    const a = line("a", 1, 3);
    expect(planTakeOut([a], 1)).toEqual({ line: a, readd: 2 });
  });

  it("touches only the smallest of several lines", () => {
    const lines = [line("a", 1, 3), line("b", 1, 1), line("c", 1, 2)];
    expect(planTakeOut(lines, 1)).toEqual({ line: lines[1], readd: 0 });
    expect(planTakeOut([lines[0], lines[2]], 1)).toEqual({ line: lines[2], readd: 1 });
  });

  it("has no plan without a matching line", () => {
    expect(planTakeOut([], 1)).toBeNull();
    expect(planTakeOut([line("a", undefined, 2), line("b", 2, 1), line("c", 1, 0)], 1)).toBeNull();
  });
});

describe("withoutDeleted", () => {
  const deleted = line("a", 1, 3);

  it("drops the deleted line from a stale cart", () => {
    const rest = line("b", 1, 1);
    expect(withoutDeleted([deleted, rest], deleted)).toEqual([rest]);
  });

  it("keeps a re-added line that got the same uid", () => {
    const readded = line("a", 1, 2);
    expect(piecesOf(withoutDeleted([readded], deleted), 1)).toBe(2);
  });
});

describe("standingLosses", () => {
  const loss: LostPieces = { id: 1, name: "A", quantity: 3, remaining: 1, retried: false };
  const losses = new Map([[1, loss]]);

  it("keeps a loss while no piece came back", () => {
    expect(standingLosses(losses, [line("b", 1, 1), line("c", 2, 9)])).toBe(losses);
    expect(standingLosses(losses, [])).toBe(losses);
  });

  it("ends it once the cart holds more of the product", () => {
    expect(standingLosses(losses, [line("b", 1, 1), line("a", 1, 2)]).size).toBe(0);
  });
});
