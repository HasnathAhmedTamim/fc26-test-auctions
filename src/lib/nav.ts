/**
 * Shared active-route logic for the navbar, mobile sheet and dashboard nav.
 * `exact` links (e.g. "/" or "/dashboard") only match their own path.
 */
export function isActive(pathname: string | null | undefined, href: string, exact = false): boolean {
  if (!pathname) return false;
  if (href === "/" || exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
