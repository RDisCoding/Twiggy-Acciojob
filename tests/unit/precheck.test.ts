import { describe, expect, it } from "vitest";
import { profileConflict } from "@/agent/precheck";

describe("profileConflict", () => {
  const veg = { diet: "veg" as const, allergens: ["peanut"] };

  it("flags a request for an allergen or a diet clash", () => {
    expect(profileConflict("I want to order peanut chikki", veg)?.allergens).toEqual(["peanut"]);
    expect(profileConflict("Order chicken tikka masala", veg)?.dietReason).toMatch(/vegetarian/);
    expect(profileConflict("egg fried rice please", { diet: "nonveg", allergens: ["egg"] })?.allergens).toEqual(["egg"]);
    expect(profileConflict("Order an aloo paratha", { diet: "jain", allergens: [] })?.dietReason).toMatch(/Jain/);
    expect(profileConflict("I want prawn curry", { diet: "nonveg", allergens: ["shellfish"] })?.summary).toMatch(/shellfish/);
  });

  it("ignores messages that state exclusions", () => {
    for (const t of ["no peanuts please", "something without peanut", "a peanut-free sweet", "I'm allergic to peanuts, get me a dessert", "jain food, no onion no garlic"]) {
      expect(profileConflict(t, { diet: "jain", allergens: ["peanut"] }), t).toBeNull();
    }
  });

  it("ignores safe requests", () => {
    for (const t of ["paneer for dinner", "something spicy under 300", "kuch meetha", "make it two", "yes"]) expect(profileConflict(t, veg), t).toBeNull();
  });
});
