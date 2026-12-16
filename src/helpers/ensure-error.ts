import { formatError } from "./format-error.js";

// Never stringify a thrown value: xero-node rejects with objects and JSON
// strings that carry the caller's Bearer token.
export function ensureError(value: unknown): Error {
  if (value instanceof Error) return value;
  return new Error(formatError(value));
}
