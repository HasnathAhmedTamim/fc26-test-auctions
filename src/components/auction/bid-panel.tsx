import { Button } from "@/components/ui/button";

type Props = {
  bidAmount: string;
  setBidAmount: (v: string) => void;
  minNextBid: number;
  maxBid?: number | null;
  onBid: () => void;
  error: string;
  disabled?: boolean;
  /** True while a bid is in flight; blocks double submits. */
  pending?: boolean;
};

export function BidPanel({
  bidAmount,
  setBidAmount,
  minNextBid,
  maxBid,
  onBid,
  error,
  disabled,
  pending = false,
}: Props) {
  const parsedMax = maxBid != null && maxBid > 0 ? maxBid : null;
  const blocked = Boolean(disabled) || pending;

  function applyAmount(amount: number) {
    setBidAmount(String(Math.max(minNextBid, amount)));
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!blocked) onBid();
      }}
      noValidate
    >
      <div className="flex flex-wrap gap-3">
        <input
          aria-label="Bid amount"
          type="number"
          inputMode="numeric"
          min={minNextBid}
          step={5}
          value={bidAmount}
          onChange={(e) => setBidAmount(e.target.value)}
          placeholder={`Min: ${minNextBid}`}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "bid-error" : undefined}
          className="w-full max-w-xs rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        />
        <Button type="submit" disabled={blocked} aria-busy={pending}>
          {pending ? "Placing…" : "Place Bid"}
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => applyAmount(minNextBid)}
        >
          Min ({minNextBid})
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => applyAmount(minNextBid + 10)}
        >
          Min +10
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => applyAmount(minNextBid + 50)}
        >
          Min +50
        </Button>
        {parsedMax != null ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || parsedMax < minNextBid}
            onClick={() => applyAmount(parsedMax)}
            className="border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10"
          >
            Max ({parsedMax})
          </Button>
        ) : null}
      </div>

      <p id="bid-error" role="alert" className="mt-2 min-h-5 text-sm text-red-400">
        {error}
      </p>
    </form>
  );
}
