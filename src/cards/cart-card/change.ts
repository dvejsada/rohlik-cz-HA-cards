/**
 * Cart changes that stay correct when the card's copy of the cart is old or a
 * request times out. Home Assistant re-reads the cart only every ten minutes,
 * and a request that timed out may still have gone through, so quantities are
 * worked out from, and failures checked against, the shop's own cart.
 */
import { callRohlik } from "../../core/actions";
import { currencyFromUnit } from "../../core/shop";
import { imageUrl } from "../../core/thumb";
import type { HomeAssistant, ServiceCallResponse } from "../../core/types";
import { parseTodoItem, type CartLine, type TodoItemInput } from "./parse";

/** What a cart request needs to reach the right account. */
export interface CartAccess {
  hass: HomeAssistant;
  configEntryId: string;
  /** The `shopping_cart` to-do entity. */
  entityId: string;
}

/** Home Assistant's copy of the cart (up to ten minutes old). Throws when it can't be read. */
export async function readCart(hass: HomeAssistant, entityId: string): Promise<CartLine[]> {
  const result = await hass.callWS<{ items: TodoItemInput[] }>({
    type: "todo/item/list",
    entity_id: entityId,
  });
  return (result.items ?? [])
    .map((item) => parseTodoItem(item))
    .filter((line): line is CartLine => line !== null);
}

function parseLiveProduct(raw: unknown): CartLine | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const productId = Number(item["id"]);
  const quantity = Number(item["quantity"]);
  if (!(productId > 0) || !Number.isFinite(quantity)) return null;
  const line: CartLine = {
    uid: String(item["cart_item_id"] ?? ""),
    name: String(item["name"] ?? ""),
    quantity,
    price: Number(item["price"]) || 0,
    productId,
  };
  if (item["category_name"]) line.category = String(item["category_name"]);
  if (item["brand"]) line.brand = String(item["brand"]);
  const currency = currencyFromUnit(
    typeof item["currency"] === "string" ? item["currency"] : undefined,
  );
  if (currency) line.currency = currency;
  const image = imageUrl(item["image"]);
  if (image) line.image = image;
  return line;
}

/** The cart as the shop has it right now. Throws when it can't be read. */
export async function readLiveCart({ hass, configEntryId }: CartAccess): Promise<CartLine[]> {
  // Not `callRohlik`: a failed check is handled here and needs no HA notification.
  const result: ServiceCallResponse<{ products?: unknown }> = await hass.callService(
    "rohlikcz",
    "get_cart_content",
    { config_entry_id: configEntryId },
    undefined,
    false,
    true,
  );
  const products = result?.response?.products;
  if (!Array.isArray(products)) throw new Error("no cart in the response");
  return products.map(parseLiveProduct).filter((line): line is CartLine => line !== null);
}

/** Pieces of a product in the cart. */
export function piecesOf(lines: CartLine[], productId: number): number {
  return lines.reduce((sum, line) => (line.productId === productId ? sum + line.quantity : sum), 0);
}

/**
 * `lines` with one product as in `fresh`. For changes that run in parallel:
 * a read made for one product may predate the change of another.
 */
export function withProduct(lines: CartLine[], fresh: CartLine[], productId: number): CartLine[] {
  return [
    ...lines.filter((line) => line.productId !== productId),
    ...fresh.filter((line) => line.productId === productId),
  ];
}

interface Settled {
  lines: CartLine[] | null;
  /** The lines come from the shop, not from Home Assistant's copy. */
  live: boolean;
}

/**
 * The cart after a change. Once the shop confirmed everything, Home
 * Assistant's copy will do if it shows the expected quantity; anything else is
 * checked with the shop, falling back to the copy.
 */
async function settle(
  access: CartAccess,
  confirmed: boolean,
  productId: number,
  expected: number,
): Promise<Settled> {
  const copy = (): Promise<CartLine[] | null> =>
    readCart(access.hass, access.entityId).catch(() => null);
  if (confirmed) {
    const lines = await copy();
    if (lines && piecesOf(lines, productId) === expected) return { lines, live: false };
  }
  try {
    return { lines: await readLiveCart(access), live: true };
  } catch {
    return { lines: await copy(), live: false };
  }
}

export interface AddResult {
  /** The pieces are in the cart, also when the request only seemed to fail. */
  added: boolean;
  /** The cart afterwards; null when it could not be read. */
  lines: CartLine[] | null;
}

/** Adds pieces of a product; `before` = the pieces shown so far. Never throws. */
export async function addPieces(
  access: CartAccess,
  productId: number,
  quantity: number,
  before: number,
): Promise<AddResult> {
  let confirmed = false;
  try {
    await callRohlik(access.hass, access.configEntryId, "add_to_cart", {
      product_id: productId,
      quantity,
    });
    confirmed = true;
  } catch {
    /* It may have gone through all the same: see below. */
  }
  const { lines } = await settle(access, confirmed, productId, before + quantity);
  const added = confirmed || (!!lines && piecesOf(lines, productId) === before + quantity);
  return { added, lines };
}

export interface ChangeResult {
  /** "failed" = nothing changed; "lost" = the product is out of the cart but should not be. */
  outcome: "done" | "failed" | "lost";
  /** The cart afterwards; null when it could not be read. */
  lines: CartLine[] | null;
}

/**
 * Gives a cart line another quantity (0 = none). The integration has no action
 * for that, so the line is deleted and the new quantity added. `line` must come
 * from `readLiveCart`: whatever else the line holds is deleted too. Never throws.
 */
export async function setLineQuantity(
  access: CartAccess,
  line: CartLine & { productId: number },
  quantity: number,
): Promise<ChangeResult> {
  const { productId } = line;
  let deleted = false;
  let confirmed = false;
  try {
    // Home Assistant only deletes items it knows. A line that got another id in
    // the shop since the last refresh needs a refresh first.
    const known = await readCart(access.hass, access.entityId);
    if (!known.some((l) => l.uid === line.uid)) {
      await callRohlik(access.hass, access.configEntryId, "update_data");
    }
    await access.hass.callService(
      "todo",
      "remove_item",
      { item: line.uid },
      { entity_id: access.entityId },
    );
    deleted = true;
    if (quantity > 0) {
      await callRohlik(access.hass, access.configEntryId, "add_to_cart", {
        product_id: productId,
        quantity,
      });
    }
    confirmed = true;
  } catch {
    /* Either step may have gone through all the same: see below. */
  }

  const { lines, live } = await settle(access, confirmed, productId, quantity);
  if (!lines) return { outcome: confirmed ? "done" : deleted ? "lost" : "failed", lines };
  // A copy that missed the delete still lists the old line.
  const cart = live || !deleted ? lines : lines.filter((l) => l.uid !== line.uid);
  const pieces = piecesOf(cart, productId);
  if (pieces === quantity) return { outcome: "done", lines: cart };
  if (confirmed) return { outcome: live && pieces === 0 ? "lost" : "done", lines: cart };
  return { outcome: pieces === 0 ? "lost" : "failed", lines: cart };
}

/** A line of the product in a cart read, narrowed for `setLineQuantity`. */
export function lineOf(
  lines: CartLine[],
  productId: number,
): (CartLine & { productId: number }) | undefined {
  return lines.find((l): l is CartLine & { productId: number } => l.productId === productId);
}
