/**
 * Pure cart arithmetic behind the favourites card's stepper. The integration
 * has no "set quantity" action, so taking a piece out means deleting a whole
 * cart line and adding the rest back. No Lit, no `hass`.
 */
import type { CartLine } from "../cart-card/parse";
import { cartQuantities } from "./data";

/** How to take one piece of a product out of the cart. */
export interface TakeOutPlan {
  /** The line to delete. */
  line: CartLine;
  /** Pieces to add back afterwards; 0 = deleting the line is all. */
  readd: number;
}

/** Pieces that were deleted and did not make it back into the cart. */
export interface LostPieces {
  id: number;
  name: string;
  /** Pieces the deleted line had; "put back" adds this many. */
  quantity: number;
  /** Pieces of the product still in the cart (its other lines). */
  remaining: number;
  /** Putting them back was tried again and failed. */
  retried: boolean;
}

export function piecesOf(lines: CartLine[], productId: number): number {
  return cartQuantities(lines).get(productId) ?? 0;
}

/**
 * Plans "one piece less". If the product has several lines only the smallest
 * is touched: a line of one needs no second step at all, and otherwise the
 * fewest pieces are at stake should adding them back fail.
 */
export function planTakeOut(lines: CartLine[], productId: number): TakeOutPlan | null {
  let smallest: CartLine | null = null;
  for (const line of lines) {
    if (line.productId !== productId || line.quantity < 1) continue;
    if (!smallest || line.quantity < smallest.quantity) smallest = line;
  }
  return smallest && { line: smallest, readd: smallest.quantity - 1 };
}

/**
 * Drops the deleted line from a cart that still lists it, because re-reading
 * failed. The same line with another quantity is a new one: the add went
 * through after all.
 */
export function withoutDeleted(lines: CartLine[], deleted: CartLine): CartLine[] {
  return lines.filter((l) => l.uid !== deleted.uid || l.quantity !== deleted.quantity);
}

/** Losses that still stand: one ends as soon as the cart holds more of the product again. */
export function standingLosses(
  losses: Map<number, LostPieces>,
  lines: CartLine[],
): Map<number, LostPieces> {
  const kept = [...losses].filter(([id, loss]) => piecesOf(lines, id) <= loss.remaining);
  return kept.length === losses.size ? losses : new Map(kept);
}
