/**
 * Pure state machine for `rohlik-delivery-card` / `rohlik-delivery-badge`.
 *
 * No Lit, no `hass`, no `Date.now()` — every time-dependent decision takes
 * `now` as an explicit argument so it can be unit tested with fixed clocks.
 * All locale-aware formatting (relative day words, `Intl` time/money) stays
 * in the card/badge, which has access to `hass.locale`; this module only
 * decides *which* state applies and hands back the raw data (plus a couple
 * of locale-independent derived values: `progress` and `windowLabel`).
 */

export type DeliveryStateKind = "arriving" | "ordered" | "delivered" | "none";

export type DeliverySlotKey = "express" | "standard" | "eco";

/** `delivery_status` sensor states (HA-RohlikCZ 1.3+), in lifecycle order. */
export const TRACKING_STATUSES = ["in_queue", "on_the_way", "arrived", "handing_over", "delivered"] as const;
export type TrackingStatus = (typeof TRACKING_STATUSES)[number];

/** `delivery_time_remaining`'s `source` attribute: where the ETA comes from. */
export type EtaSource = "tracking" | "announcement" | "slot" | "last_known";

/**
 * Finer-grained progress of an active order, for the status chip and the
 * stepper. Null when the shop provides no live tracking.
 */
export type DeliveryPhase = "queued" | "on_the_way" | "at_door" | "delivered";

/**
 * Live delivery tracking (HA-RohlikCZ 1.3+: `delivery_status`,
 * `stops_before`, `courier_distance`, `delivery_time_remaining`,
 * `courier_at_door`, `last_mile`). Every field is null/false on older
 * integration versions and on shops without tracking, and the card then
 * behaves exactly as before.
 */
export interface TrackingInput {
  status: TrackingStatus | null;
  /** When `status` last changed (`last_changed` of the sensor). */
  statusSince: Date | null;
  /** `delivery_status`'s `order_id`: the order the tracking belongs to. */
  orderId: string | number | null;
  stopsBefore: number | null;
  /** Straight-line courier distance, in metres. */
  distanceM: number | null;
  minutesLeft: number | null;
  etaSource: EtaSource | null;
  courierAtDoor: boolean;
  lastMile: boolean;
}

/** Tracking facts that apply to the order the card shows. */
export interface TrackingView {
  phase: DeliveryPhase | null;
  stopsBefore: number | null;
  distanceM: number | null;
  minutesLeft: number | null;
  etaSource: EtaSource | null;
  lastMile: boolean;
}

const EMPTY_TRACKING: TrackingView = {
  phase: null,
  stopsBefore: null,
  distanceM: null,
  minutesLeft: null,
  etaSource: null,
  lastMile: false,
};

/** Raw per-slot data for the `express_slot`/`standard_slot`/`eco_slot` sensors. */
export interface DeliverySlotInput {
  key: DeliverySlotKey;
  /** Parsed slot start; null while the sensor is `unknown`/`unavailable` (see `core/format.ts#parseTs`). */
  start: Date | null;
  /** The `Price` attribute (CZK, 0 = free), when known. */
  price: number | null;
}

/** A slot with a known start time, ready to render. */
export interface DeliverySlotView {
  key: DeliverySlotKey;
  start: Date;
  price: number | null;
}

/** A "delivered" state is only shown for this long after the order ended. */
export const DELIVERED_WINDOW_MS = 6 * 60 * 60 * 1000;

/**
 * Shape of the `order_data` attribute on `binary_sensor.is_ordered` (see
 * docs/DESIGN.md — Entity contract). Only the fields this card reads.
 */
export interface DeliveryOrderData {
  id?: string | number;
  orderTime?: string;
  itemsCount?: number;
  priceComposition?: { total?: { amount?: number } };
  deliverySlot?: { since?: string; till?: string };
  status?: string;
  [key: string]: unknown;
}

/**
 * A locally-remembered "this order just finished" marker — `is_ordered`
 * itself has no "delivered" state, and `last_order`'s timestamp is the
 * order's *placement* time, not its delivery time, so it can't drive the
 * "delivered" state on its own (see `src/cards/delivery-card/memory.ts`,
 * which builds this from watching `is_ordered` flip off).
 */
export interface RecentDeliveryMemory {
  orderId: string | number | null;
  till: Date | null;
  endedAt: Date;
}

/**
 * Plain-data input for `computeDeliveryState`, built by the card from its
 * entity getters. Every timestamp is a pre-parsed `Date | null` (see
 * `core/format.ts#parseTs`) — this module never touches raw entity state
 * strings.
 */
export interface DeliveryStateInput {
  isOrdered: boolean;
  since: Date | null;
  till: Date | null;
  eta: Date | null;
  orderData?: DeliveryOrderData | null;
  announcementText?: string | null;
  announcementExtra?: string | null;
  announcementUpdatedAt: Date | null;
  /** `last_order`'s state/attributes — order *placement* time, kept only for the order summary row (item count / price). Does not drive the "delivered" state or its headline; see `recentDelivery` for that. */
  lastOrderAt: Date | null;
  lastOrderItems?: number | null;
  lastOrderPrice?: number | null;
  firstDeliveryText?: string | null;
  isReserved: boolean;
  isExpressAvailable: boolean;
  /** From `memory.ts`: the most recent order to finish (its `is_ordered` flip off), if any is remembered. Drives the "delivered" state. */
  recentDelivery?: RecentDeliveryMemory | null;
  /** `express_slot`/`standard_slot`/`eco_slot` raw readings, in the order they should render. */
  slots?: DeliverySlotInput[];
  /** Live courier tracking, when the integration provides it. */
  tracking?: TrackingInput | null;
}

export interface DeliveryView {
  state: DeliveryStateKind;
  since: Date | null;
  till: Date | null;
  eta: Date | null;
  /** 0..1 position of the ETA (or `now`, if no ETA) between since/till. Only set while `arriving`. */
  progress: number | null;
  /** Locale-independent "HH:MM–HH:MM" window label, when since/till are both known. */
  windowLabel: string | null;
  orderId: string | number | null;
  /** Item count for the order summary row: `order_data.itemsCount` normally, `last_order`'s `Items` once delivered. */
  summaryItems: number | null;
  /** Price for the order summary row: `order_data` total normally, `last_order`'s `Price` once delivered. */
  summaryPrice: number | null;
  announcementText: string | null;
  announcementExtra: string | null;
  announcementUpdatedAt: Date | null;
  lastOrderAt: Date | null;
  firstDeliveryText: string | null;
  isReserved: boolean;
  isExpressAvailable: boolean;
  /** Delivery-window-end time to show as the "delivered" headline: `recentDelivery.till`, falling back to `recentDelivery.endedAt`. Null outside the "delivered" state (and when nothing is remembered). */
  deliveredAt: Date | null;
  /** Slots with a known start time, in input order. Only meaningful in the "none" state; empty otherwise. */
  slots: DeliverySlotView[];
  /** Live tracking for the shown order; all-null when there is none. */
  tracking: TrackingView;
}

function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

/** "HH:MM" in the timestamp's own local time — no `Intl`, so it's identical in every locale (matches `formatTime`'s `hour12: false`). */
function clock(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/**
 * Whether the tracking belongs to the order the card shows. With several
 * upcoming orders the integration can still report the previous order as
 * `delivered` for a few minutes; ids settle it when both are known.
 */
function trackingMatches(input: DeliveryStateInput): boolean {
  const tracking = input.tracking;
  if (!tracking?.status) return false;
  const orderId = input.orderData?.id;
  if (!input.isOrdered || tracking.orderId == null || orderId == null) return true;
  return String(tracking.orderId) === String(orderId);
}

const MOVING: ReadonlySet<TrackingStatus> = new Set(["on_the_way", "arrived", "handing_over"]);

function phaseOf(tracking: TrackingInput): DeliveryPhase | null {
  // `courier_at_door` stays latched until delivery, so it only counts
  // together with tracking that matches the shown order (see callers).
  if (tracking.status === "delivered") return "delivered";
  if (tracking.courierAtDoor || tracking.status === "arrived" || tracking.status === "handing_over") {
    return "at_door";
  }
  if (tracking.status === "on_the_way") return "on_the_way";
  if (tracking.status === "in_queue") return "queued";
  return null;
}

/**
 * A courier's own estimate for today, as opposed to the booked slot or a
 * leftover one. The "arriving" headline is a bare clock time, so an estimate
 * for another day must not trigger it.
 */
function hasCourierEta(input: DeliveryStateInput, now: Date): boolean {
  const source = input.tracking?.etaSource;
  if (!input.eta || (source !== "tracking" && source !== "announcement")) return false;
  return input.eta.toDateString() === now.toDateString();
}

function resolveState(input: DeliveryStateInput, now: Date): DeliveryStateKind {
  const tracking = input.tracking;
  const matches = trackingMatches(input);
  if (matches && tracking?.status === "delivered") {
    const at = tracking.statusSince ?? now;
    if (now.getTime() - at.getTime() <= DELIVERED_WINDOW_MS) return "delivered";
  }
  // A courier that is already on the way (orders can arrive early, or the
  // order can drop off the upcoming list mid-handover) beats both the clock
  // and the "is_ordered went off" memory.
  if (matches && tracking?.status && MOVING.has(tracking.status)) return "arriving";
  if (matches && tracking?.courierAtDoor) return "arriving";
  // Still queued although `is_ordered` reads off (a failed poll): not delivered.
  if (!input.isOrdered && matches && tracking?.status === "in_queue") return "ordered";
  if (input.isOrdered) {
    if (input.since && now.getTime() >= input.since.getTime()) return "arriving";
    // Couriers often come before the booked window: once there is an estimate,
    // it is the time to show, also while the courier is still queued (#19).
    if (hasCourierEta(input, now)) return "arriving";
    return "ordered";
  }
  const recent = input.recentDelivery;
  if (recent) {
    const tillOrEnded = recent.till ?? recent.endedAt;
    const ref = Math.max(tillOrEnded.getTime(), recent.endedAt.getTime());
    const age = now.getTime() - ref;
    if (age <= DELIVERED_WINDOW_MS) return "delivered";
  }
  return "none";
}

export function computeDeliveryState(input: DeliveryStateInput, now: Date): DeliveryView {
  const state = resolveState(input, now);

  let windowLabel: string | null = null;
  if (input.since && input.till) {
    windowLabel = `${clock(input.since)}–${clock(input.till)}`;
  }

  let progress: number | null = null;
  if (
    state === "arriving" &&
    input.since &&
    input.till &&
    input.till.getTime() > input.since.getTime()
  ) {
    const point = input.eta ?? now;
    progress = clamp01(
      (point.getTime() - input.since.getTime()) / (input.till.getTime() - input.since.getTime()),
    );
  }

  // Tracking can call an order delivered while it is still listed as
  // upcoming; its own data is then the best summary.
  const fromLastOrder = state === "delivered" && !input.isOrdered;
  const summaryItems = fromLastOrder
    ? (input.lastOrderItems ?? null)
    : (input.orderData?.itemsCount ?? null);
  const summaryPrice = fromLastOrder
    ? (input.lastOrderPrice ?? null)
    : (input.orderData?.priceComposition?.total?.amount ?? null);

  const matches = trackingMatches(input);
  const trackedDelivery =
    matches && input.tracking?.status === "delivered" ? input.tracking.statusSince : null;
  const deliveredAt =
    trackedDelivery ??
    (input.recentDelivery ? (input.recentDelivery.till ?? input.recentDelivery.endedAt) : null);

  const tracking: TrackingView =
    input.tracking && matches && state !== "none"
      ? {
          phase: phaseOf(input.tracking),
          stopsBefore: input.tracking.stopsBefore,
          distanceM: input.tracking.distanceM,
          minutesLeft: input.tracking.minutesLeft,
          etaSource: input.tracking.etaSource,
          lastMile: input.tracking.lastMile,
        }
      : input.tracking && state !== "none"
        ? {
            // No matching courier status (e.g. a shop without live tracking):
            // the ETA-derived facts still apply — the integration turns
            // last_mile on for announcement ETAs too.
            ...EMPTY_TRACKING,
            minutesLeft: input.tracking.minutesLeft,
            etaSource: input.tracking.etaSource,
            lastMile: input.tracking.lastMile,
          }
        : EMPTY_TRACKING;

  // Only meaningful in the "none" state, but computing it unconditionally
  // keeps this function simple — the card only renders it there.
  const slots: DeliverySlotView[] = (input.slots ?? [])
    .filter((slot): slot is DeliverySlotInput & { start: Date } => slot.start != null)
    .map((slot) => ({ key: slot.key, start: slot.start, price: slot.price ?? null }));

  return {
    state,
    since: input.since,
    till: input.till,
    eta: input.eta,
    progress,
    windowLabel,
    orderId: input.orderData?.id ?? null,
    summaryItems,
    summaryPrice,
    announcementText: input.announcementText ?? null,
    announcementExtra: input.announcementExtra ?? null,
    announcementUpdatedAt: input.announcementUpdatedAt ?? null,
    lastOrderAt: input.lastOrderAt ?? null,
    firstDeliveryText: input.firstDeliveryText ?? null,
    isReserved: input.isReserved,
    isExpressAvailable: input.isExpressAvailable,
    deliveredAt,
    slots,
    tracking,
  };
}

const RESERVED_UNTIL_KEY_RE = /till|until|expir|end/i;
// "2026-09-13T17:00:00" / "2026-09-13T17:00:00Z" / "2026-09-13 17:00:00+02:00" — deliberately
// strict so an unrelated attribute (e.g. a plain "vendor" or "sender" name) is never mistaken
// for a timestamp just because its key matches.
const ISO_LIKE_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

/**
 * Looks for an ISO-timestamp-looking value on an attribute whose key
 * suggests "reservation deadline" (`till`/`until`/`expir*`/`end`, case
 * insensitive) — the `is_reserved` binary sensor's `reservationDetail`
 * attributes vary by API response shape, so this is deliberately generic
 * rather than reading one fixed key. Returns the first match, or null.
 */
export function findReservedUntil(attributes: Record<string, unknown> | null | undefined): Date | null {
  if (!attributes) return null;
  for (const [key, value] of Object.entries(attributes)) {
    if (!RESERVED_UNTIL_KEY_RE.test(key)) continue;
    if (typeof value !== "string" || !ISO_LIKE_RE.test(value)) continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return null;
}

/** The countdown headline takes over this close to the ETA (matches the integration's ticking window). */
export const COUNTDOWN_WINDOW_MIN = 90;

/**
 * Minutes to show as a live countdown headline, or null to show the clock
 * time instead.
 *
 * Counted locally from the ETA (rounded up, like the integration), so it
 * keeps moving when HA updates stop and doesn't depend on the display unit
 * the user picked for `delivery_time_remaining`. That sensor only gates the
 * feature: it exists on HA-RohlikCZ 1.3+, where `delivery_time` is a real
 * courier estimate. Null while not arriving, without a real estimate (the
 * slot start is dropped in input.ts), beyond the 90-minute window, and once
 * the ETA has passed — a late courier then shows the overdue clock time
 * instead of a misleading "now".
 */
export function liveCountdownMinutes(view: DeliveryView, now: Date): number | null {
  if (view.state !== "arriving" || !view.eta || view.tracking.minutesLeft == null) return null;
  const seconds = (view.eta.getTime() - now.getTime()) / 1000;
  if (seconds <= 0) return null;
  const minutes = Math.ceil(seconds / 60);
  return minutes > COUNTDOWN_WINDOW_MIN ? null : minutes;
}

/** What the "arriving" headline shows; the card and badge format it. */
export type ArrivingHeadline =
  | { kind: "now" }
  | { kind: "countdown"; minutes: number }
  | { kind: "eta"; at: Date }
  | { kind: "by"; at: Date }
  | { kind: "none" };

/**
 * Decides the "arriving" headline: "Now" at the door, a minutes countdown
 * in the last 90 minutes, else the estimated clock time, else "by" the
 * window end. `live` turns the first two off (the card's `show_countdown:
 * false` and compact mode, which has no caption to carry the clock time).
 */
export function arrivingHeadline(view: DeliveryView, now: Date, live = true): ArrivingHeadline {
  if (live && view.tracking.phase === "at_door") return { kind: "now" };
  const minutes = live ? liveCountdownMinutes(view, now) : null;
  if (minutes != null) return { kind: "countdown", minutes };
  if (view.eta) return { kind: "eta", at: view.eta };
  if (view.till) return { kind: "by", at: view.till };
  return { kind: "none" };
}
