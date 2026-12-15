import { describe, expect, it } from "vitest";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit.mjs";

describe("createRateLimiter", () => {
  it("blocks after the limit and recovers after the window", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000 });

    expect(limiter.check("a", 0).ok).toBe(true);
    expect(limiter.check("a", 100).ok).toBe(true);
    const blocked = limiter.check("a", 200);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBe(800);
    expect(limiter.check("b", 200).ok).toBe(true);
    expect(limiter.check("a", 1001).ok).toBe(true);
  });

  it("reset clears a key", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.check("a", 0);
    expect(limiter.check("a", 1).ok).toBe(false);
    limiter.reset("a");
    expect(limiter.check("a", 2).ok).toBe(true);
  });
});

describe("getClientIp", () => {
  const h = (value: Record<string, string>) => new Headers(value);

  it("uses the right-most x-forwarded-for entry (proxy-appended)", () => {
    expect(getClientIp(h({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3" }))).toBe("3.3.3.3");
    expect(getClientIp(h({ "x-forwarded-for": "9.9.9.9" }))).toBe("9.9.9.9");
  });

  it("falls back to x-real-ip then unknown", () => {
    expect(getClientIp(h({ "x-real-ip": "4.4.4.4" }))).toBe("4.4.4.4");
    expect(getClientIp(h({}))).toBe("unknown");
    expect(getClientIp(undefined)).toBe("unknown");
  });
});
