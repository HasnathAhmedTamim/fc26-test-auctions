"use client";

import { useEffect, useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";

type Props = Omit<ButtonProps, "onClick"> & {
  onConfirm: () => void;
  confirmLabel?: string;
};

/**
 * Two-step inline confirmation for irreversible actions. First click arms the button
 * (it asks "Confirm?"), second click runs `onConfirm`. Disarms itself after a few seconds.
 * Non-blocking, so socket events keep flowing while the prompt is visible.
 */
export function ConfirmButton({ onConfirm, confirmLabel = "Confirm", children, disabled, ...props }: Props) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const id = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(id);
  }, [armed]);

  const isArmed = armed && !disabled;

  if (!isArmed) {
    return (
      <Button type="button" {...props} disabled={disabled} onClick={() => setArmed(true)}>
        {children}
      </Button>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5" role="group" aria-label="Confirm action">
      <Button
        type="button"
        variant="destructive"
        size={props.size}
        autoFocus
        onClick={() => {
          setArmed(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </Button>
      <Button type="button" variant="ghost" size={props.size} onClick={() => setArmed(false)}>
        Cancel
      </Button>
    </span>
  );
}
