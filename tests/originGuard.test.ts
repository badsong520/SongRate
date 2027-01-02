import { describe, expect, it } from "vitest";
import { isTrustedRequest } from "../src/server/originGuard.js";

const check = (headers: Record<string, string>) =>
  isTrustedRequest({ headers: { host: "127.0.0.1:8787", ...headers } } as never, "127.0.0.1");

describe("origin guard", () => {
  it("allows local clients and the extension", () => {
    expect(check({})).toBe(true);
    expect(check({ origin: "http://127.0.0.1:8787" })).toBe(true);
    expect(check({ origin: "http://localhost:5173" })).toBe(true);
    expect(check({ origin: "chrome-extension://abc" })).toBe(true);
  });
  it("blocks foreign sites and DNS rebinding", () => {
    expect(check({ origin: "https://evil.example" })).toBe(false);
    expect(check({ origin: "null" })).toBe(false);
    expect(check({ host: "evil.example" })).toBe(false);
  });
});
