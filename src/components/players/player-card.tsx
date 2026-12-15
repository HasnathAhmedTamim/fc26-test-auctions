import Image from "next/image";
import Link from "next/link";
import { Player } from "@/types/player";
import { buildCompareUrl } from "@/lib/players/compare-link";
import { canOptimizeImage, playerImageSrc } from "@/lib/players/image";

export function PlayerCard({ player, priority = false }: { player: Player; priority?: boolean }) {
  const imageSrc = playerImageSrc(player.image);
  const price = player.basePrice ?? player.price;

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 transition-[transform,border-color] duration-200 ease-[var(--ease-out-quint)] hover:-translate-y-1 hover:border-emerald-400/40 motion-reduce:hover:translate-y-0 sm:rounded-3xl">
      <Link href={`/players/${player.id}`} className="block">
        <div className="relative h-40 w-full overflow-hidden sm:h-60">
          <Image
            src={imageSrc}
            alt={player.name}
            fill
            sizes="(min-width:1280px) 300px, (min-width:640px) 45vw, 50vw"
            priority={priority}
            className="object-cover object-top transition duration-500 group-hover:scale-105 motion-reduce:group-hover:scale-100"
            unoptimized={!canOptimizeImage(imageSrc)}
          />
        </div>
        <div className="p-3 sm:p-5">
          <div className="mb-2 flex items-start justify-between gap-2 sm:mb-3 sm:gap-3">
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold sm:text-lg">{player.name}</h3>
              <p className="truncate text-xs text-slate-400 sm:text-sm">
                {player.club} • {player.nation}
              </p>
            </div>
            <div className="shrink-0 rounded-xl bg-emerald-500 px-2 py-1 text-center text-black sm:rounded-2xl sm:px-3 sm:py-2">
              <p className="text-xs font-semibold">OVR</p>
              <p className="text-base font-black sm:text-lg">{player.rating}</p>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-300 sm:text-sm">
            <span>{player.position}</span>
            <span>{price} coins</span>
          </div>
        </div>
      </Link>
      <Link
        href={buildCompareUrl([player.id])}
        className="absolute right-2 top-2 rounded-full border border-white/20 bg-black/60 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:border-emerald-400/50 hover:bg-emerald-500/20 hover:text-emerald-200 sm:right-3 sm:top-3"
      >
        Compare
      </Link>
    </div>
  );
}
