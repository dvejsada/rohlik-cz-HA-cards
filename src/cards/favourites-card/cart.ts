/** What the favourites card remembers about pieces lost in a failed change. No Lit, no `hass`. */
import { piecesOf } from "../cart-card/change";
import type { CartLine } from "../cart-card/parse";

/** Pieces that were deleted and did not make it back into the cart. */
export interface LostPieces {
  id: number;
  name: string;
  /** Pieces the deleted line had; "put back" adds this many. */
  quantity: number;
  /** Putting them back was tried again and failed. */
  retried: boolean;
}

/** Losses that still stand: one ends as soon as the cart holds the product again. */
export function standingLosses(
  losses: Map<number, LostPieces>,
  lines: CartLine[],
): Map<number, LostPieces> {
  const kept = [...losses].filter(([id]) => piecesOf(lines, id) === 0);
  return kept.length === losses.size ? losses : new Map(kept);
}
