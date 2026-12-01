/**
 * M sends some names entirely in capitals ("HOCHE - CENTRE", "SILO EST", "GRENOBLE").
 * An exception to "M's data as sent": such a text is shown in normal case,
 * same words, only the letters change. Text with any lower-case letter is left as sent.
 */

/** Kept in capitals: codes seen in M's names and common French ones. */
const KEEP = new Set(["P+R", "ESRF", "PEM", "ABB", "SARL", "EDF", "SNCF", "CHU", "ZI", "ZA", "ZAC", "IUT", "CEA", "ILL", "EMBL", "TER", "TGV", "RD", "RN", "MG"]);
/** Small French words, lower case inside a name ("Cognin les Gorges", "Pont de Claix"). */
const SMALL = new Set(["de", "du", "des", "d", "le", "la", "les", "l", "et", "en", "sur", "sous", "aux", "au", "à"]);

const hasLower = (s: string) => s !== s.toUpperCase();
const hasLetter = (s: string) => s.toLowerCase() !== s.toUpperCase();

export function displayCase(text: string): string {
  if (!hasLetter(text) || hasLower(text)) return text;
  let first = true;
  return text
    .split(/([\s\-'’/()[\],.]+)/)
    .map((part) => {
      if (!part || !hasLetter(part)) return part;
      const isFirst = first;
      first = false;
      if (KEEP.has(part) || /\d/.test(part)) return part;
      const lower = part.toLocaleLowerCase("fr");
      if (!isFirst && SMALL.has(lower)) return lower;
      return lower.charAt(0).toLocaleUpperCase("fr") + lower.slice(1);
    })
    .join("");
}

/**
 * The town at the end of an address M sends for EV stations, after its postcode:
 * "5062B Place de l'Église 38470 COGNIN-LES-GORGES", "[4 places…][38860][Les Deux Alpes]".
 * Null when the address doesn't end that way.
 */
export function townFromAddress(address: string | undefined): string | null {
  const m = /\b\d{5}\]?\s*\[?\s*([^\d\],[]+?)\s*\]?\s*$/.exec(address ?? "");
  return m ? m[1].trim() || null : null;
}
