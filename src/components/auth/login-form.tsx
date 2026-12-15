"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { getSession, signIn } from "next-auth/react";
import { getSafePath, resolvePostAuthPath } from "@/lib/safe-path";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";

type LoginFormProps = {
  callbackUrl?: string;
};

export function LoginForm({ callbackUrl }: LoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const safeCallbackUrl = resolvePostAuthPath(getSafePath(callbackUrl));

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    startTransition(async () => {
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
        callbackUrl: safeCallbackUrl,
      });

      if (result?.error) {
        setError(
          (result as { code?: string }).code === "rate_limited"
            ? "Too many attempts. Please wait a few minutes and try again."
            : "Invalid email or password"
        );
        return;
      }

      let target = safeCallbackUrl;
      if (!getSafePath(callbackUrl)) {
        // No explicit callback: send admins to the control panel.
        try {
          const session = await getSession();
          const role = (session?.user as { role?: "admin" | "manager" } | undefined)?.role;
          target = resolvePostAuthPath(undefined, role);
        } catch {
          // keep the default path
        }
      }

      router.replace(target);
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-8 space-y-4">
      <label className="block">
        <span className="mb-1 block text-sm text-slate-300">Email</span>
        <input
          type="email"
          required
          autoComplete="email"
          placeholder="manager@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 outline-none focus:border-emerald-400/60"
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm text-slate-300">Password</span>
        <div className="relative">
          <input
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 pr-12 outline-none focus:border-emerald-400/60"
          />
          <button
            type="button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-slate-400 transition hover:text-slate-200 focus-visible:text-slate-200"
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </label>

      <p className="text-xs text-slate-400">
        Forgot your password? Contact your tournament admin to reset it.
      </p>

      {error ? (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      ) : null}

      <Button
        disabled={isPending}
        className="w-full"
>
        {isPending ? "Logging in..." : "Login"}
      </Button>
    </form>
  );
}
