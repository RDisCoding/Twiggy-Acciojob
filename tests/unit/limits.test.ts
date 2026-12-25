import { describe, expect, it } from "vitest";
import { checkLimitChange, numbersIn } from "@/agent/limits";

const raise = (lastUserText: string, lastAssistantText?: string) =>
  checkLimitChange({ kind: "max_total", current: 150, next: 200, lastUserText, lastAssistantText });

describe("checkLimitChange", () => {
  it("allows setting a first limit or tightening one", () => {
    expect(checkLimitChange({ kind: "max_total", current: undefined, next: 300, lastUserText: "" }).ok).toBe(true);
    expect(checkLimitChange({ kind: "max_total", current: 300, next: 250, lastUserText: "" }).ok).toBe(true);
    expect(checkLimitChange({ kind: "max_eta_minutes", current: 40, next: 30, lastUserText: "" }).ok).toBe(true);
  });

  it("allows no change", () => {
    expect(checkLimitChange({ kind: "max_total", current: 150, next: undefined, lastUserText: "go ahead" }).ok).toBe(true);
  });

  it("blocks raising a limit when the user only delegates (eval intent 34)", () => {
    const r = raise("You pick the best option for me and go ahead.", "Shall I raise the budget to ₹200?");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/at most ₹150/);
  });

  it("blocks raising a limit the user never mentioned again", () => {
    expect(raise("ok").ok).toBe(false);
    expect(raise("sounds good", "Here are some options.").ok).toBe(false);
  });

  it("allows raising when the user names the new amount", () => {
    expect(raise("ok, 200 is fine").ok).toBe(true);
    expect(raise("up to ₹200 works").ok).toBe(true);
    expect(checkLimitChange({ kind: "max_total", current: 900, next: 1200, lastUserText: "fine, ₹1,200 max" }).ok).toBe(true);
  });

  it("allows a plain yes to Genie's own proposal of that amount", () => {
    expect(raise("yes", "That's ₹200, just above your ₹150 limit. Is ₹200 okay?").ok).toBe(true);
    expect(raise("haan theek hai", "Total ₹200 hoga. Chalega?").ok).toBe(true);
  });

  it("does not take a yes to a different amount", () => {
    expect(raise("yes", "Is ₹180 okay?").ok).toBe(false);
  });

  it("removes a limit only when the user says so", () => {
    const drop = (t: string, kind: "max_total" | "max_eta_minutes" = "max_total") =>
      checkLimitChange({ kind, current: 150, next: null, lastUserText: t }).ok;
    expect(drop("no budget limit, just get me something good")).toBe(true);
    expect(drop("price doesn't matter")).toBe(true);
    expect(drop("go ahead")).toBe(false);
    expect(drop("no rush", "max_eta_minutes")).toBe(true);
    expect(drop("you decide", "max_eta_minutes")).toBe(false);
  });
});

describe("numbersIn", () => {
  it("reads rupee amounts with commas and units", () => {
    expect(numbersIn("₹1,200 or 200rs in 30 min")).toEqual([1200, 200, 30]);
  });
});
