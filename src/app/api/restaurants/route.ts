import { searchRestaurants, type SearchParams } from "@/core/catalog/search";
import { withAuth } from "@/lib/http";

export const runtime = "nodejs";

const num = (v: string | null) => (v === null || v === "" ? undefined : Number(v));
const bool = (v: string | null) => (v === null ? undefined : v === "true" || v === "1");

/** GET /api/restaurants?query=&cuisine=&max_price=&max_eta_minutes=&spice_min=&spice_max=&min_rating=&veg_only=&exclude_allergens=a,b&include_closed=&sort_by=&limit= */
export const GET = withAuth(async (ctx, req) => {
  const q = new URL(req.url).searchParams;
  const params: SearchParams = {
    query: q.get("query") ?? q.get("q") ?? undefined,
    cuisine: q.get("cuisine") ?? undefined,
    max_price: num(q.get("max_price")),
    max_eta_minutes: num(q.get("max_eta_minutes") ?? q.get("max_eta")),
    spice_min: num(q.get("spice_min")),
    spice_max: num(q.get("spice_max")),
    min_rating: num(q.get("min_rating")),
    veg_only: bool(q.get("veg_only") ?? q.get("veg")),
    exclude_allergens: q.get("exclude_allergens")?.split(",").filter(Boolean),
    include_closed: bool(q.get("include_closed")),
    sort_by: (q.get("sort_by") as SearchParams["sort_by"]) ?? undefined,
    limit: num(q.get("limit")),
  };
  return searchRestaurants(ctx, params);
});
