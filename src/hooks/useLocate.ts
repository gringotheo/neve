import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePosition } from "../store/position";
import type { UserPosition } from "../map/TransitMap";

/**
 * Asks the device for its position, only when called (a tap: "Me localiser", or a trip search
 * from "Ma position"). The result goes to the shared position store (memory only).
 * `recenter: false` keeps the map where it is (the trip search frames the trip instead).
 */
export function useLocate() {
  const { t } = useTranslation();
  const setPosition = usePosition((s) => s.setPosition);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const locate = useCallback(
    (opts: { recenter?: boolean; onDone?: (p: UserPosition | null) => void } = {}) => {
      if (!("geolocation" in navigator)) {
        setMessage(t("map.locateUnsupported"));
        opts.onDone?.(null);
        return;
      }
      // Plain http (e.g. a phone on the Wi-Fi in dev): Safari refuses without asking, whatever
      // the settings say, so "refused, check your settings" would mislead.
      if (window.isSecureContext === false) {
        setMessage(t("map.locateInsecure"));
        opts.onDone?.(null);
        return;
      }
      setLocating(true);
      setMessage(t("map.locating"));
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const p = { lon: pos.coords.longitude, lat: pos.coords.latitude };
          setPosition(p, opts.recenter ?? true);
          setLocating(false);
          setMessage(null);
          opts.onDone?.(p);
        },
        (err) => {
          setLocating(false);
          setMessage(err.code === err.PERMISSION_DENIED ? t("map.locateDenied") : t("map.locateUnavailable"));
          opts.onDone?.(null);
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 }
      );
    },
    [t, setPosition]
  );

  return { locate, locating, message, setMessage };
}
