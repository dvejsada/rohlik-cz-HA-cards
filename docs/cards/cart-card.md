# rohlik-cart-card

Live shopping cart: total price, item count, an editable list of cart lines
(quantity stepper, remove), and a product search box that adds straight to
the cart.

## Options

| Option               | Type    | Default | Description |
|-----------------------|---------|---------|-------------|
| `device`              | string  | —       | **Required.** Rohlík.cz device id (pick it in the visual editor). |
| `name`                | string  | —       | Overrides the card title ("Shopping cart" / "Nákupní košík"). |
| `language`            | string  | `auto`  | `auto` \| `cs` \| `en` \| `de`. `auto` follows the Home Assistant UI language; otherwise pins the card's strings, dates and money formatting to that language regardless of the HA locale. |
| `accent`              | string  | —       | Overrides the accent colour (defaults to the theme's primary colour). |
| `show_search`         | boolean | `true`  | Show the product search box. |
| `group_by_category`   | boolean | `false` | Group cart lines under small uppercase category headers. |
| `show_brand`          | boolean | `true`  | Show the brand in each line's secondary text. |
| `show_images`         | boolean | `true`  | Show product pictures in the cart lines and the search results (HA-RohlikCZ 1.4+). Without any picture to show, the rows look the same as with `false`. |
| `max_items`           | number  | automatic | Lines to show before collapsing the rest behind "Show all N". Unset: every line on desktop (the list scrolls within `list_max_height`), 8 on touch devices (unless `list_max_height` is `0`). `0` shows every line everywhere. |
| `list_max_height`     | number  | `360`   | Maximum height of the item list in px on pointer-fine (desktop) devices; beyond that the list scrolls inside the card. Ignored on touch devices, where the list can't scroll inside (it would swallow the swipe meant for the dashboard) and `max_items` keeps a long cart short instead. `0` = unlimited everywhere. |
| `min_order`           | number  | shop minimum | Minimum order value in your account's currency. The card shows an "Above/Below minimum" chip and how much is missing; remaining Xtra no-limit orders count as above the minimum. Unset uses the shop's own minimum (`Minimum Order Price` on `cart_price`, HA-RohlikCZ 1.3+); `0` disables the check. |
| `show_order_button`   | boolean | `true`  | Show the "Order" button in the footer that opens the Rohlík.cz cart. The button is enabled whenever the cart is not empty; Rohlík.cz enforces the real ordering rules at checkout. |
| `checkout_url`        | string  | your shop's cart | URL the "Order" button opens in a new tab. Defaults to `https://www.rohlik.cz/kosik`, or the home page of Knuspr.de / Gurkerl.at / Kifli.hu / Sezamo.ro. |

## YAML example

```yaml
type: custom:rohlik-cart-card
device: 0123456789abcdef0123456789abcdef
show_search: true
group_by_category: false
show_brand: true
show_images: true
max_items: 8
list_max_height: 360
min_order: 500
show_order_button: true
checkout_url: https://www.rohlik.cz/kosik
```

## Behaviour

- **Data**: cart lines come from the `shopping_cart` `todo` entity via
  `todo/item/list`; the total price and item count come from the
  `cart_price` sensor's state and `Total items` attribute. The header chip
  says "Ready to order" when the sensor's `Can Order` attribute is true
  (Rohlík's own "everything is set, you can submit" flag, which only turns
  true once a slot, address and payment are chosen at checkout); otherwise,
  when `min_order` is set, it says "Above minimum" / "Below minimum"
  compared against the cart total, with remaining Xtra no-limit orders
  counting as above the minimum. Without `min_order` and without the flag,
  no chip is shown.
  Items are re-fetched whenever the `todo` entity's state/`last_updated` or
  the `cart_price` state changes.
- **Remove a line**: the `×` button calls `todo.remove_item` with the
  line's `uid`. The row is optimistically removed from the list and
  restored with an inline error if the service call fails.
- **Change quantity (the delete + re-add caveat)**: the integration has no
  "update item" action, so `−`/`+` on a line **deletes the todo item and
  re-adds it** via `rohlikcz.add_to_cart` with the new quantity. This means:
  - Pressing `−` at quantity 1 removes the line instead of going to 0.
  - Home Assistant refreshes the cart only every 10 minutes, so the card first
    reads the shop's cart (`rohlikcz.get_cart_content`) and counts from the
    quantity it finds there. If someone raised 2 to 5 in the shop's app, `−`
    leaves 4. If the product was taken out meanwhile, the card says so and
    changes nothing; if the shop can't be reached, nothing is changed either.
  - The line's `uid` **changes** after every quantity edit. While the edit
    is in flight the card keeps showing the line, its recomputed price and
    the adjusted cart total, ignores the integration's intermediate
    refreshes (which would otherwise flash the line as removed), and
    reloads the true list once when the edit finishes.
  - A request that timed out may still have gone through, so after any failure
    the card checks the shop's cart before it says anything. If the change is
    there, it counts as done; if nothing changed, the card shows an inline
    error and the real quantity.
  - If the product is out of the cart but should not be (e.g. it went out of
    stock before the re-add), the card says so and offers **Put back N×**,
    which adds the previous quantity again unless the product is back already.
    The message stays until it is in the cart or you dismiss it. HA-RohlikCZ
    reports a failed add since 1.4.0-beta2; with older versions the card
    notices only from the cart itself.
  - Both steps disable that row's controls until they resolve, so repeated
    clicks can't race each other.
- **Search** (`show_search`): typing debounces 400 ms and requires at least
  2 characters before calling `rohlikcz.search_product` (`limit: 8`,
  `favourite` from the heart toggle). Results **float over the page in a
  popover** instead of pushing the card's own content down — a
  `position: fixed` panel positioned from the search box's own
  `getBoundingClientRect()` (so it also works when the card is inside a
  dialog), capped at `min(320px, 60vh)` tall with its own scrollbar, and
  kept aligned with the search box on scroll/resize while open. It closes on
  **Escape**, on clicking/tapping anywhere outside the card, and right after
  an item is added. If the box has no matches, the popover shows "No
  results" instead of staying empty.
  - The input is a `role="combobox"` (`aria-expanded`, `aria-controls`) and
    each result row is `role="option"`. **↓/↑** move a highlighted row
    (the list scrolls along; moving the mouse over a row highlights it too); **Enter** on a
    highlighted row adds that product. With nothing highlighted, **Enter**
    falls back to the previous quick-add behaviour: it calls
    `rohlikcz.search_and_add_to_cart` directly with the parsed name/quantity;
    a `success: false` response (or a thrown error) is shown inside the
    popover instead of clearing the box.
  - Each result row also keeps its `+` button, which calls
    `rohlikcz.add_to_cart` with the quantity parsed from the search box text
    (see quick-add parsing below; defaults to 1).
  - **Escape** clears the box and closes the popover.
- **Order button** (`show_order_button`): a primary button in the footer,
  next to Refresh, that opens `checkout_url` (default the Rohlík.cz cart) in
  a new tab. It's enabled whenever the cart isn't empty (Rohlík.cz enforces
  the real ordering rules at checkout); with an empty cart it renders
  disabled (`aria-disabled`, muted, no `href`). When `min_order` is set and
  the cart is below it, a line under the total says how much is missing.
- **Quick-add parsing** (`src/cards/cart-card/parse.ts#parseQuickAdd`): a
  leading integer + space is the quantity ("`3 Mléko`" → qty 3, "Mléko");
  otherwise a trailing "`(N)`" is the quantity ("Mléko (3)" → qty 3,
  "Mléko"); otherwise the quantity defaults to 1 and the whole text is the
  product name.
- **Rows**: name (ellipsized), secondary "category · brand" text (brand
  hidden when `show_brand: false`), a stepper, the line's price, and a
  remove button. `max_items` collapses lines beyond that count behind a
  "Show all (N)" / "Show less" ghost button. With `group_by_category: true`,
  the *currently visible* lines are grouped under category headers, sorted
  alphabetically with uncategorised lines in a final group.
- **Pictures** (`show_images`): HA-RohlikCZ 1.4+ adds an `Image: <url>` line
  to each to-do item's description and an `image` to each search result. When
  no line of the cart has a picture, there is no picture column; when only
  some lack one, those show an empty tile so the names stay aligned. The
  search results are judged on their own in the same way.
- **Empty cart**: shows a "Cart is empty" caption; if the `last_order`
  sensor has an `Items` attribute, an extra hint line reads "Your last
  order had N items" — the search box (if enabled) stays visible so you can
  start a new cart straight away.
- **Missing entities**: if the `shopping_cart` or `cart_price` entities
  can't be found on the configured device, the card shows a localized error
  instead of a blank card.
- **Footer**: the shared "updated N min ago" freshness line (from the
  `updated` sensor), a "Refresh" ghost button that re-fetches the todo items
  on demand, and (if `show_order_button`) the "Order" button — right-aligned
  as a group next to Refresh.
- **Narrow widths**: the card uses a container query (`@container
  (max-width: 420px)`), so it adapts to its own column width rather than the
  viewport. Below 420px: the header wraps so the status chip drops under the
  title; each cart line stacks into two rows (name on
  the first, beside the picture; the stepper/price/remove group
  right-aligned on the second); search results with pictures show the price
  under the name;
  the total's font size shrinks; and the footer buttons go full-width,
  stacked. At any width, long product names wrap onto at most two lines
  instead of being cut off mid-word, and nothing overflows horizontally.

## Grid

12 columns wide (minimum 6). In a sections dashboard the card is **as tall as its content** (`rows: "auto"`), so it never overlaps the card below or leaves an empty band. You can still pick a fixed height in the card's **Layout** tab: the card then fills that cell and scrolls inside it rather than spilling over. With a fixed height the whole card scrolls inside its cell, like Home Assistant's own to-do card; the list then has no height cap of its own (on touch devices it keeps the 8-item limit).
