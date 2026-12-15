"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Button } from "@/components/ui/button";

export function ErrorView({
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
    <section className="py-24" role="alert">
      <Container className="max-w-lg text-center">
        <p className="text-sm uppercase tracking-[0.2em] text-red-400">Something went wrong</p>
        <h1 className="mt-3 text-4xl">We couldn&apos;t load this page</h1>
        <p className="mt-4 text-slate-400">
          Check your connection and try again. If the problem continues, return to a safe page.
        </p>
        {error.digest ? (
          <p className="mt-3 text-xs text-slate-400">Reference: {error.digest}</p>
        ) : null}
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button onClick={reset}>Try again</Button>
          <Button asChild variant="outline">
            <Link href="/">Go home</Link>
          </Button>
        </div>
      </Container>
    </section>
  );
}
