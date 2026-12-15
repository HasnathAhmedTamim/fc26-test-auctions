// Hosts allowed by `images.remotePatterns` in next.config.ts. Anything else must stay unoptimized.
const OPTIMIZED_HOSTS = new Set(["images.unsplash.com", "media.contentapi.ea.com", "images.ctfassets.net"]);

export function playerImageSrc(image?: string | null) {
  return image?.trim() ? image.trim() : "/player-placeholder.svg";
}

/** True when next/image may proxy/optimize this source (local or a whitelisted remote host). */
export function canOptimizeImage(src: string) {
  if (!/^https?:\/\//i.test(src)) return true;
  try {
    const url = new URL(src);
    return url.protocol === "https:" && OPTIMIZED_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}
