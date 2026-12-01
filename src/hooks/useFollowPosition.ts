import { useEffect } from "react";
import { usePosition } from "../store/position";
import { speedOf, type Fix } from "../lib/follow";

/** Fixes less sure than this (metres, the phone's own `accuracy`) are skipped. */
export const BAD_FIX_M = 100;

/**
 * While the follow mode is on, the device's position follows the rider and the map follows it
 *. Asked on the "Démarrer" tap only; refused or unavailable, the follow mode goes by the
 * clock. Memory only, never sent anywhere. Also the speed, to tell riding from walking.
 */
export function useFollowPosition(active: boolean) {
  const setPosition = usePosition((s) => s.setPosition);
  const setSpeed = usePosition((s) => s.setSpeed);
  useEffect(() => {
    if (!active || typeof navigator.geolocation?.watchPosition !== "function" || window.isSecureContext === false) return;
    let fixes: Fix[] = [];
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        // A fix the phone itself rates worse than 100 m is skipped (the dot jumped
        // to another street), unless there is no position at all yet.
        if (pos.coords.accuracy > BAD_FIX_M && usePosition.getState().position) return;
        const fix = { at: pos.timestamp || Date.now(), lat: pos.coords.latitude, lon: pos.coords.longitude };
        fixes = [...fixes.filter((f) => fix.at - f.at <= 30_000), fix];
        setSpeed(speedOf(fixes, pos.coords.speed));
        // No re-centre request: the map follows by itself until the user pans it (each fix pulled the map back 1–2 s after a zoom out).
        setPosition({ lat: fix.lat, lon: fix.lon }, false);
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 5_000 }
    );
    return () => {
      navigator.geolocation.clearWatch(id);
      setSpeed(null);
    };
  }, [active, setPosition, setSpeed]);
}
