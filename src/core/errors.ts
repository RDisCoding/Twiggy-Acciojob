export type ErrorCode =
  | "INVALID_INPUT"
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "RESTAURANT_NOT_FOUND"
  | "DISH_NOT_FOUND"
  | "ORDER_NOT_FOUND"
  | "ALLERGEN_CONFLICT"
  | "DIET_CONFLICT"
  | "RESTAURANT_CLOSED"
  | "CART_RESTAURANT_CONFLICT"
  | "BUDGET_CONSTRAINT"
  | "CONSTRAINT_VIOLATION"
  | "EMPTY_CART"
  | "AMOUNT_APPROVAL_REQUIRED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_ALREADY_USED"
  | "CART_CHANGED_SINCE_PREVIEW"
  | "CANCEL_NOT_ALLOWED"
  | "USER_CONFIRMATION_REQUIRED"
  | "RATE_LIMITED"
  | "CONFLICT";

/** A business-rule failure. Carries a machine code and a hint telling an AI agent what to do next. */
export class DomainError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly hint?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DomainError";
  }

  toJSON() {
    return { code: this.code, message: this.message, ...(this.hint ? { hint: this.hint } : {}), ...(this.details ?? {}) };
  }
}

export const HTTP_STATUS: Record<ErrorCode, number> = {
  INVALID_INPUT: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  RESTAURANT_NOT_FOUND: 404,
  DISH_NOT_FOUND: 404,
  ORDER_NOT_FOUND: 404,
  ALLERGEN_CONFLICT: 422,
  DIET_CONFLICT: 422,
  RESTAURANT_CLOSED: 409,
  CART_RESTAURANT_CONFLICT: 409,
  BUDGET_CONSTRAINT: 422,
  CONSTRAINT_VIOLATION: 422,
  EMPTY_CART: 409,
  AMOUNT_APPROVAL_REQUIRED: 409,
  CONFIRMATION_INVALID: 400,
  CONFIRMATION_EXPIRED: 410,
  CONFIRMATION_ALREADY_USED: 409,
  CART_CHANGED_SINCE_PREVIEW: 409,
  CANCEL_NOT_ALLOWED: 409,
  USER_CONFIRMATION_REQUIRED: 409,
  RATE_LIMITED: 429,
  CONFLICT: 409,
};
