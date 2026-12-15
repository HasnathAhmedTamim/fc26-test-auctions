"use client";

import { useEffect } from "react";

// Catches errors thrown by the root layout itself, so it must render its own <html>/<body>.
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#020617",
          color: "#f8fafc",
          fontFamily: "system-ui, sans-serif",
          textAlign: "center",
          padding: "1.5rem",
        }}
      >
        <div role="alert" style={{ maxWidth: "28rem" }}>
          <p style={{ color: "#f87171", letterSpacing: "0.2em", textTransform: "uppercase", fontSize: "0.85rem" }}>
            Something went wrong
          </p>
          <h1 style={{ fontSize: "2rem", margin: "0.75rem 0" }}>We couldn&apos;t load this page</h1>
          <p style={{ color: "#94a3b8" }}>Check your connection and try again.</p>
          {error.digest ? <p style={{ color: "#94a3b8", fontSize: "0.75rem" }}>Reference: {error.digest}</p> : null}
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: "1.5rem",
              background: "#10b981",
              color: "#020617",
              border: 0,
              borderRadius: "0.5rem",
              padding: "0.6rem 1.2rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
