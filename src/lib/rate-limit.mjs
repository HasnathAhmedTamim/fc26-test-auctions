// Tiny in-memory sliding-window rate limiter. Suitable for a single Node instance.
export function createRateLimiter({ limit, windowMs }) {
  const hits = new Map();

  function prune(now) {
    for (const [key, stamps] of hits.entries()) {
      if (!stamps.length || now - stamps[stamps.length - 1] >= windowMs) hits.delete(key);
    }
  }

  return {
    // Records an attempt for `key` and reports whether it is allowed.
    check(key, now = Date.now()) {
      if (hits.size > 5000) prune(now);

      const stamps = (hits.get(key) ?? []).filter((stamp) => now - stamp < windowMs);
      if (stamps.length >= limit) {
        hits.set(key, stamps);
        return { ok: false, retryAfterMs: Math.max(0, windowMs - (now - stamps[0])) };
      }

      stamps.push(now);
      hits.set(key, stamps);
      return { ok: true, retryAfterMs: 0 };
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

// Shared instances keyed on globalThis so Next route bundles and the custom server share state.
export function getSharedLimiter(name, options) {
  const store = (globalThis.__rateLimiters ??= new Map());
  if (!store.has(name)) store.set(name, createRateLimiter(options));
  return store.get(name);
}

export function getClientIp(headers) {
  const forwarded = headers?.get?.("x-forwarded-for") ?? "";
  // The right-most entry is the one appended by our proxy; left-most entries are client-controlled.
  const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean);
  const last = parts[parts.length - 1];
  return last || headers?.get?.("x-real-ip")?.trim() || "unknown";
}
