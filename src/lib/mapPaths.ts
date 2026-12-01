/** The screens drawn over the map on a phone: the map tab, Horaires and its lines (H2), Itinéraire. */
export function isMapPath(pathname: string): boolean {
  return pathname === "/" || pathname === "/itineraire" || /^\/horaires(\/[^/]+)?$/.test(pathname);
}
