# rohlik-favourites-card

Your favourite products as a touch-friendly list with large buttons to add and remove pieces.
Needs HA-RohlikCZ **1.4.0-beta2** or later: the card reads its `favourites` sensor (attribute
`products`). The sensor is disabled by default: enable it in the entity settings first.

## Options

| Option              | Type    | Default | Description |
|---------------------|---------|---------|-------------|
| `device`            | string  | —       | **Required.** Rohlík.cz device id (pick it in the visual editor). |
| `name`              | string  | —       | Overrides the card title. |
| `accent`            | string  | —       | Overrides the accent colour. |
| `language`          | `auto` \| `cs` \| `en` | `auto` | Card language. `auto` follows Home Assistant, German included. |
| `show_search`       | boolean | `true`  | Search box that filters the list (local, no request to the shop). |
| `show_price`        | boolean | `true`  | Show the price (sale prices in the warning colour). |
| `hide_out_of_stock` | boolean | `false` | Leave out products the shop cannot deliver right now. |
| `max_items`         | number  | `12`    | Rows shown before "Show all". `0` shows everything. A search always shows every hit. |

## YAML example

```yaml
type: custom:rohlik-favourites-card
device: 0123456789abcdef0123456789abcdef
max_items: 12
```

## Behaviour

- **+** calls `rohlikcz.add_to_cart` with quantity 1. The row shows the new count at once
  and a short confirmation appears under the list for 4 seconds. Nothing is
  ever ordered; ordering stays in the shop's app. If the add fails, the card checks the
  shop's cart: when the product got there after all it counts as added, otherwise the card
  says so and the row shows what is really in the cart.
- Once a product is in the cart, its row shows **− quantity +**. **−** takes one piece out;
  from 1 the product leaves the cart. One change at a time per product; different products can
  be changed at once.
- The integration cannot set a quantity, so **−** deletes the cart line (`todo.remove_item`) and
  adds the rest back (`rohlikcz.add_to_cart`). Home Assistant refreshes the cart only every 10
  minutes, so the card first reads the shop's cart (`rohlikcz.get_cart_content`) and counts from
  the quantity there: if someone raised 2 to 5 in the shop's app, **−** leaves 4. If the shop can't
  be reached, nothing is changed.
- If a step fails, the card looks at the shop's cart again before it says anything. A change that
  went through counts as done. If the product is out of the cart but should not be, the row says
  so until you choose **Put back** (adds what was there before **−**, unless it is back already)
  or **Leave it out**; the message also goes away once the product is back some other way.
- An out-of-stock product can't be added back, so with 2 or more pieces **−** does not just lower
  the number: it asks whether to remove all of them, and asks again if the shop's cart holds more
  than the card showed. A single piece is removed directly.
  With `hide_out_of_stock` such a product is hidden here even while it is in the cart; remove it
  in the cart card.
- The quantities come from the cart (`todo` entity of the same device) and refresh whenever
  the number of lines or the cart total changes.
- The reload button calls `rohlikcz.get_favourites`; otherwise the integration refreshes the
  list once an hour.
- Rows are at least 72 px high; **+** is 56 × 56 px and **−** 48 × 48 px, sized for wall tablets.
  In rows narrower than about 340 px the stepper stands upright, with **+** on top.
- The card is not a scroll container, so swiping on it scrolls the dashboard.
