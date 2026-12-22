/**
 * What is in the upcoming order: reads the `items` attribute of
 * `binary_sensor.is_ordered` (HA-RohlikCZ 1.4+). Pure, no Lit.
 */
import type { HassEntity } from "../../core/types";
import { imageUrl } from "../../core/thumb";
import type { DeliveryStateKind } from "./state";

/** One line of the order. */
export interface OrderItem {
  name: string;
  /** Packaging, e.g. "1 l"; empty when unknown. */
  amount: string;
  quantity: number | null;
  /** Price of the whole line, not of one piece. */
  price: number | null;
  image: string | null;
}

type OrderId = string | number;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Id of the order `is_ordered` describes (the earliest upcoming one), or null. */
export function listedOrderId(entity: HassEntity | undefined): string | null {
  const data = entity?.attributes?.["order_data"] as { id?: unknown } | null | undefined;
  const id = data?.id;
  return typeof id === "string" || typeof id === "number" ? String(id) : null;
}

/** Parses the `items` attribute; entries without a name are dropped, order kept. */
export function readOrderItems(entity: HassEntity | undefined): OrderItem[] {
  const raw = entity?.attributes?.["items"];
  if (!Array.isArray(raw)) return [];
  const out: OrderItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const name = text(item["name"]);
    if (!name) continue;
    out.push({
      name,
      amount: text(item["textual_amount"]),
      quantity: num(item["quantity"]),
      price: num(item["price"]),
      image: imageUrl(item["image"]),
    });
  }
  return out;
}

/**
 * The items of the order the card is showing, or none when the attribute may
 * describe another one. While ordered/arriving the card shows the listed
 * order itself. "Delivered" comes from the courier tracking, which can still
 * report the previous order after the next one has moved up the list, so
 * there both ids must be known and equal.
 */
export function itemsOfShownOrder(
  entity: HassEntity | undefined,
  state: DeliveryStateKind,
  trackedOrderId: OrderId | null | undefined,
): OrderItem[] {
  if (entity?.state !== "on" || state === "none") return [];
  if (state === "delivered") {
    const listed = listedOrderId(entity);
    if (listed === null || trackedOrderId == null || String(trackedOrderId) !== listed) return [];
  }
  return readOrderItems(entity);
}

/** Lines of a long order to start with; the rest is behind "show all". */
const ITEMS_LIMIT = 10;

/** Up to this many more are shown right away: the button would take their place. */
const ITEMS_SLACK = 2;

/** The lines to show before "show all": all of a short order, the first ten of a long one. */
export function firstItems(items: OrderItem[]): OrderItem[] {
  return items.length > ITEMS_LIMIT + ITEMS_SLACK ? items.slice(0, ITEMS_LIMIT) : items;
}
