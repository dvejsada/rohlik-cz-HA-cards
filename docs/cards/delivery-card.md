# rohlik-delivery-card

Shows the state of your next Rohlík.cz order — ordered, on its way, or
delivered — with a live countdown/ETA, a progress track once the courier is
en route, the courier's announcement, and an order summary. Ships with a
companion badge, `rohlik-delivery-badge`.

## Options

| Option                 | Type    | Default | Description |
|------------------------|---------|---------|-------------|
| `device`               | string  | —       | **Required.** Rohlík.cz device id (pick it in the visual editor). |
| `name`                 | string  | —       | Overrides the card title ("Next delivery" / "Příští rozvoz"). |
| `language`             | string  | `auto`  | Card language: `auto` follows the Home Assistant UI language, or force `cs`/`en`/`de`. Added automatically to every card's editor — see `docs/DESIGN.md`. |
| `accent`               | string  | —       | Overrides the accent colour (defaults to the theme's primary colour). |
| `show_announcement`    | boolean | `true`  | Show the courier's announcement (`delivery_info`) while ordered/arriving. |
| `show_order_summary`   | boolean | `true`  | Show the "N items · price" row. |
| `show_order_items`     | boolean | `true`  | With HA-RohlikCZ 1.4+, make that row a button that unfolds what is in the order. See [Order contents](#order-contents-ha-rohlikcz-14). |
| `show_express_chip`    | boolean | `true`  | Show the "Express available" chip when `is_express_available` is on. |
| `show_refresh`         | boolean | `true`  | Show the manual refresh button. |
| `show_slots`           | boolean | `true`  | In the "no order" state, show up to three compact upcoming-slot rows (Express/Standard/Eco). |
| `show_shop_link`       | boolean | `true`  | In the "delivered" state, show an "Order again on <shop>" link (your account's shop: Rohlík.cz, Knuspr.de, …). |
| `show_tracking`        | boolean | `true`  | With HA-RohlikCZ 1.3+, show live courier tracking: a Queued → On the way → At the door → Delivered stepper and a "2 stops before you · 1.4 km away" line. Hidden when the shop provides no tracking. |
| `show_countdown`       | boolean | `true`  | With HA-RohlikCZ 1.3+, in the last 90 minutes before the courier's estimate the headline becomes the minutes left ("16 min"), counted down in the card, with the clock time in the caption. Once the estimate has passed the headline goes back to the clock time, so a late courier stays visible; at the door it reads "Now". Compact mode and `show_countdown: false` keep the clock time throughout. When the courier is close (`last_mile`) the card border and headline take the accent colour; at the door they turn amber. |
| `compact`              | boolean | `false` | Single-row layout: icon, headline, chip — no track, no rows. |
| `tap_action`           | string  | —       | Set to `none` to disable tapping the card to open the `is_ordered` more-info dialog. |

## YAML example

```yaml
type: custom:rohlik-delivery-card
device: 0123456789abcdef0123456789abcdef
show_announcement: true
show_order_summary: true
show_order_items: true
show_express_chip: true
show_refresh: true
show_slots: true
show_shop_link: true
compact: false
```

## States

The card evaluates these in order — the first match wins:

1. **Arriving** — `is_ordered` is on and either the delivery window has started
   (`now` ≥ `next_order_since`), the courier is on the way, or there is a courier
   estimate for today (`delivery_time_remaining`'s `source` is `tracking` or
   `announcement`), even while the order is still queued: couriers often come
   before the booked window. Headline is the live ETA (`delivery_time`)
   with an "estimated" caption, or the window end with a "by" caption if no
   ETA is published yet. A progress track fills from the window start to
   the window end, with a marker at the ETA (or at "now" if no ETA is
   known). The courier's announcement (`delivery_info`) is shown below it.
2. **Ordered** — `is_ordered` is on, before the window starts and without a
   courier estimate. Headline is
   the window start ("Today 17:00" / "Tomorrow 08:00" / a weekday + date),
   with a countdown caption ("in 3 h 20 min"). The sub-line shows the full
   window and the order id: "Window Today 17:00 – 19:00 · order
   123456789". The announcement row (if any) is shown here too.
3. **Delivered** — `is_ordered` has flipped from on to off within the last 6
   hours. This is tracked by the card itself, not read from an entity:
   `last_order`'s timestamp is the order's *placement* time, not its
   delivery time, so it can't be used to detect "just delivered" (a normal
   order is placed the day before, and it would also fire right after an
   express order is placed and then cancelled). Instead, the card
   remembers the current order's id and window end while `is_ordered` is
   on, and the moment it flips off it stamps that memory with the current
   time — persisted to `localStorage` (per device) so a page reload right
   around delivery time doesn't lose it. Headline is that window-end time
   (or the flip-off time, if the window end wasn't known) with a
   "delivered" caption; the order summary row uses `last_order`'s
   `Items`/`Price` attributes instead of `order_data`. Below it, a muted
   "Order again on rohlik.cz" link opens the shop in a new tab (subject to
   `show_shop_link`).
4. **No order** — nothing ordered, and no order delivered in the last 6
   hours. Headline is the nearest available slot (`first_delivery`, e.g.
   "Zítra 8:00") with a "nearest slot" caption. An "Express available" chip
   appears when `is_express_available` is on (subject to
   `show_express_chip`); a "Slot reserved" chip appears when `is_reserved`
   is on. If `is_reserved`'s attributes contain something that looks like a
   reservation deadline (a key matching `till`/`until`/`expir*`/`end`,
   case-insensitively, holding an ISO timestamp — the exact key varies with
   the upstream API response), a "Reserved until HH:MM" line is shown too.
   Subject to `show_slots`, up to three compact rows follow — one each for
   `express_slot`, `standard_slot` and `eco_slot` — with an icon, the slot
   name, its start (relative day + time), and its price ("free" when 0);
   a slot whose sensor is `unknown`/`unavailable` is skipped.

The refresh button calls `rohlikcz.update_delivery_times` while ordered or
arriving, and `rohlikcz.refresh_slots` in the no-order state — both are
cheap, pollable actions. A spinner replaces the icon while the call is in
flight; a failure shows an inline error line instead of throwing.

If none of the `rohlikcz` entities can be found on the configured device,
the card shows "Rohlík.cz entities not found on this device" instead of a
blank card.

The card re-renders every 30 seconds on its own so the countdown, the
progress marker and the "delivered" 6-hour window stay accurate between
`hass` updates.

## Live tracking (HA-RohlikCZ 1.3+)

When the integration reports `delivery_status`, the card uses it on top of the
booked window:

- The status chip shows the courier's phase: *Queued*, *On the way*, *At the
  door* (amber, also when `courier_at_door` is on).
- A courier that is already on the way turns the card to "arriving" even before
  the window opens (early deliveries).
- `delivered` switches the card to "delivered" right away, with the moment the
  status flipped as the headline.
- The ETA caption names its source ("courier tracking", "courier
  announcement") and counts down.
- `stops_before` and `courier_distance` fill the facts line under the stepper.
- In the last 90 minutes the headline counts down `delivery_time_remaining`
  (`show_countdown`); the badge shows "in 16 min · 2 stops".

Tracking that belongs to a different order (the previous one, still reported as
delivered for a few minutes) is ignored.

## Order contents (HA-RohlikCZ 1.4+)

The integration lists the items of the earliest upcoming order in the `items`
attribute of `is_ordered`. When it does, the "N items · price" row becomes a
button that unfolds them: picture, name, quantity × packaging and the price of
the line ("free" for 0).

- Folded by default. The card remembers the choice only while it is on screen
  and folds the list again when another order takes its place.
- A long order (more than 12 lines) starts with the first 10 and a "Show all"
  button. The list has no scrollbar of its own; the card grows.
- Shown while ordered or arriving. In the "delivered" state it is there only as
  long as the very same order is still listed as upcoming, so the next order's
  items never appear under the one that has just arrived.
- Not in the `compact` layout, nor with `show_order_summary: false`. Without
  the attribute (an older integration, or items not loaded yet) the row is
  plain text.

## Badge — rohlik-delivery-badge

A compact pill for the same state machine, meant for the badge row above a
view. Options: `device` (required), `name`, `language` (`auto`/`cs`/`en`/`de`,
same meaning as the card's), `accent`, `show_name` (adds the device name in
front of the state word in the small label, default `false`).

```yaml
type: custom:rohlik-delivery-badge
device: 0123456789abcdef0123456789abcdef
show_name: false
```

- Icon: `mdi:truck-delivery`, switching to `mdi:check` once delivered.
- Label (small, muted): the state word ("Arriving" / "Ordered" /
  "Delivered" / "No order"), optionally prefixed with the device name.
- Value (bold): the ETA while arriving, the window start (relative day)
  while ordered, the last order's time once delivered, or the nearest slot
  text otherwise.
- The icon turns the theme's warning colour when no order exists but an
  express slot is available.
- Tapping the badge opens the `is_ordered` more-info dialog.
