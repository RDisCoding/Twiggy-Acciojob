import { describe, expect, it } from "vitest";
import { speakable } from "@/components/genie/voice";

describe("speakable", () => {
  it("reads a typical order reply naturally", () => {
    const reply = "Your order is placed! 🎉\n- **Order ID:** `ord_s8enwhzjj4`\n- **Items:** 2 × Chilli Paneer\n- **Total:** ₹1,184\n- **ETA:** ~26 min";
    expect(speakable(reply)).toBe("Your order is placed! Items: 2 Chilli Paneer. Total: 1,184 rupees. ETA: about 26 minutes");
  });

  it("drops emojis, keycaps, ids and links", () => {
    expect(speakable("1️⃣ **Paneer Tikka** (D0042) – ₹249, 25 min. See [the menu](https://x.y)")).toBe("1 Paneer Tikka, 249 rupees, 25 minutes. See the menu");
  });
});
