import { describe, expect, it } from "vitest";

import { ensureError } from "../ensure-error.js";
import { formatError } from "../format-error.js";

const secret = "synthetic-token-value";
const sdkError = (statusCode: number, body: unknown = "") => ({
  response: {
    statusCode,
    body,
    request: { headers: { authorization: `Bearer ${secret}` } },
  },
  body,
});

describe("thrown values never expose the request", () => {
  for (const [name, value] of [
    ["object", sdkError(429)],
    ["JSON string", JSON.stringify(sdkError(429))],
    ["JSON string with an unknown status", JSON.stringify(sdkError(500))],
    ["unrelated string", `Bearer ${secret}`],
    ["plain object", { authorization: `Bearer ${secret}` }],
  ] as const) {
    it(name, () => {
      expect(ensureError(value).message).not.toContain(secret);
      expect(formatError(value)).not.toContain(secret);
    });
  }

  it("keeps the reason from a JSON string", () => {
    expect(formatError(JSON.stringify(sdkError(429)))).toBe(
      "Too many requests to Xero. Please try again in a moment.",
    );
    const refused = sdkError(400, {
      Message: "A validation exception occurred",
      Elements: [{ ValidationErrors: [{ Message: "The date cannot be changed." }] }],
    });
    expect(formatError(JSON.stringify(refused))).toBe(
      "400 A validation exception occurred: The date cannot be changed.",
    );
  });

  it("keeps an Error as it is", () => {
    const error = new Error("Employee ID is required");
    expect(ensureError(error)).toBe(error);
  });
});
