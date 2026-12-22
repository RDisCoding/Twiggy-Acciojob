/**
 * The 6 Twiggy cities. "City centre" coordinates are the centroid of the dataset's restaurants
 * in that city; eval users (who have no street address) are placed there. Localities are a few
 * named points inside each city's restaurant area, used by the sign-up form.
 */

export type Locality = { name: string; lat: number; lng: number };
export type City = { name: string; aliases: string[]; localities: Locality[] };

export const CITIES: City[] = [
  {
    name: "Bengaluru",
    aliases: ["bangalore", "bengaluru", "blr", "bengalooru"],
    localities: [
      { name: "City centre", lat: 12.968, lng: 77.5871 },
      { name: "Indiranagar", lat: 12.9784, lng: 77.6408 },
      { name: "Koramangala", lat: 12.9352, lng: 77.6245 },
      { name: "Malleshwaram", lat: 13.0031, lng: 77.5643 },
    ],
  },
  {
    name: "Mumbai",
    aliases: ["mumbai", "bombay", "bom"],
    localities: [
      { name: "City centre", lat: 19.059, lng: 72.8782 },
      { name: "Bandra", lat: 19.0596, lng: 72.8295 },
      { name: "Andheri", lat: 19.1197, lng: 72.8468 },
      { name: "Powai", lat: 19.1176, lng: 72.906 },
    ],
  },
  {
    name: "Delhi",
    aliases: ["delhi", "new delhi", "ncr", "dilli"],
    localities: [
      { name: "City centre", lat: 28.6225, lng: 77.2146 },
      { name: "Connaught Place", lat: 28.6315, lng: 77.2167 },
      { name: "Hauz Khas", lat: 28.5494, lng: 77.2001 },
      { name: "Karol Bagh", lat: 28.6519, lng: 77.1909 },
    ],
  },
  {
    name: "Hyderabad",
    aliases: ["hyderabad", "hyd", "secunderabad"],
    localities: [
      { name: "City centre", lat: 17.3892, lng: 78.4804 },
      { name: "Banjara Hills", lat: 17.4156, lng: 78.4347 },
      { name: "Begumpet", lat: 17.4447, lng: 78.4664 },
      { name: "Charminar", lat: 17.3616, lng: 78.4747 },
    ],
  },
  {
    name: "Chennai",
    aliases: ["chennai", "madras", "maa"],
    localities: [
      { name: "City centre", lat: 13.0689, lng: 80.2747 },
      { name: "T. Nagar", lat: 13.0418, lng: 80.2341 },
      { name: "Mylapore", lat: 13.0368, lng: 80.2676 },
      { name: "Anna Nagar", lat: 13.085, lng: 80.2101 },
    ],
  },
  {
    name: "Pune",
    aliases: ["pune", "poona"],
    localities: [
      { name: "City centre", lat: 18.5116, lng: 73.8745 },
      { name: "Koregaon Park", lat: 18.5362, lng: 73.8939 },
      { name: "Shivajinagar", lat: 18.5308, lng: 73.8475 },
      { name: "Kothrud", lat: 18.5074, lng: 73.8077 },
    ],
  },
];

export const CITY_NAMES = CITIES.map((c) => c.name);

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Resolves "Bangalore", "bengaluru ", "Bombay", "Pnue"... to a City, or undefined. */
export function resolveCity(input: unknown): City | undefined {
  if (typeof input !== "string") return undefined;
  const key = input.trim().toLowerCase();
  if (!key) return undefined;
  const exact = CITIES.find((c) => c.name.toLowerCase() === key || c.aliases.includes(key));
  if (exact) return exact;
  let best: { city: City; d: number } | undefined;
  for (const c of CITIES) {
    for (const alias of [c.name.toLowerCase(), ...c.aliases]) {
      const d = levenshtein(key, alias);
      if (d <= 2 && (!best || d < best.d)) best = { city: c, d };
    }
  }
  return best?.city;
}

export function resolveLocality(city: City, name: unknown): Locality {
  if (typeof name === "string") {
    const found = city.localities.find((l) => l.name.toLowerCase() === name.trim().toLowerCase());
    if (found) return found;
  }
  return city.localities[0];
}
