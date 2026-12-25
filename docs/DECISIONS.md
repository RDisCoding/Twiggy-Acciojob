# Design decisions

Choices where the brief or dataset left room for interpretation, with the reasoning.

| # | Question | Decision | Why |
|---|---|---|---|
| D1 | Does "under ₹X" mean dish price or order total? Are there fees? | **No delivery fee or taxes: order total = sum of item prices.** Menu prices are treated as tax-inclusive, delivery is free. | The sample intents check `max_total`. With fees, a ₹280 dish would break an "under ₹300" request. |
| D2 | What does the profile's default budget do? | **Soft limit.** If the total is above the budget, `preview_order` returns `NEEDS_AMOUNT_APPROVAL` and gives no confirmation id until it is called again with `approved_total` (the amount the user approved). | Every MCP client has to ask the user, not just Genie. Budget traps can't slip through. |
| D3 | Orders above ₹2,000 | **Always ask again**, using the same approval step as D2 (reason `ABOVE_2000`), whatever the budget. The user then still confirms the preview before `place_order`, so they approve twice. | Brief M5: "asks again above ₹2,000". |
| D4 | Open or closed: `is_open` or `open_hours`? | **`is_open` decides.** `open_hours` is shown as information only. | The dataset README says restaurants with `is_open: false` must not take orders. Checking hours against the clock would make results depend on when the tests run: everything would be closed from 02:00 to 10:00 IST. |
| D5 | User in one city, restaurant in another (e.g. D0001 for a Mumbai user) | **Allowed, with a loud warning.** Search only covers the user's city. If a dish from another city is added by id, the cart and `preview_order` warn with the distance and delivery time ("1,733 km away; about 87 hours"), the assistant must tell the user before asking for a yes, and the web receipt shows it. | The organisers' tests use ids like R001/D0001 directly, and blocking could fail a test that uses a different city. The user still can't miss it. |
| D6 | Spice words | "spicy" means spice level ≥ 3, "mild" or "less spicy" means ≤ 2 (scale 0–5). | The dataset uses 0–5 (the README says 1–5, but 430 dishes have 0). |
| D7 | Diets | `jain` = veg **and** `jain_friendly`. `veg` = `veg_type: veg` (no egg). `eggetarian` = veg or egg. `nonveg` = everything. A request can make the profile's diet stricter, never looser. | Matches the dataset's `veg_type` and `jain_friendly` fields. |
| D8 | Unknown restaurant name ("Spice House 7" in intent 6 does not exist) | **Don't guess.** `get_menu` returns `RESTAURANT_NOT_FOUND` with suggestions, and the agent asks the user. | Guessing could order from the wrong place. |
| D9 | Re-using a confirmation id | **Error** (`CONFIRMATION_ALREADY_USED`, includes the existing `order_id`). No second order is created. | `place_order` must never succeed without a valid, unused id. |
| D10 | Order simulator speed | Accepted after 20 s, preparing after 60 s (the cancellation window). Cooking and travel run at `SIM_SPEED`× (default 10×). | A live demo shows the full lifecycle in a few minutes. |
| D11 | Money | Integer rupees. | The dataset prices are whole rupees, and there are no fees. |
| D12 | The same order twice in a row | **Allowed, with a warning.** `preview_order` warns if an identical order (same restaurant, dishes and quantities) was placed in the last 30 minutes and not cancelled. | Catches an accidental double order without blocking a real repeat. |
