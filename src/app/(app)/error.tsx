"use client";

import { ErrorView } from "@/components/common/error-view";

export default function AppGroupError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorView {...props} />;
}
