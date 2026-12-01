import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeStorage } from "./safeStorage";
import { MAP_GROUPS, type MapGroup } from "../lib/lineGroups";
import { POI_LAYERS, type PoiKind } from "../lib/poi";

interface MapPrefsState {
  visible: Record<MapGroup, boolean>;
  toggle: (group: MapGroup) => void;
  /** Service layers (car parks, EV charging…): all off by default. */
  pois: Record<PoiKind, boolean>;
  togglePoi: (kind: PoiKind) => void;
  /** Road traffic lines (group "Route"): off by default like every service layer. */
  traffic: boolean;
  toggleTraffic: () => void;
}

const defaults = Object.fromEntries(MAP_GROUPS.map((g) => [g.group, g.defaultOn])) as Record<MapGroup, boolean>;
const poiDefaults = Object.fromEntries(POI_LAYERS.map((l) => [l.kind, false])) as Record<PoiKind, boolean>;

/** Which line groups and service layers the map shows. Remembered on the device. */
export const useMapPrefs = create<MapPrefsState>()(
  persist(
    (set) => ({
      visible: defaults,
      toggle: (group) => set((s) => ({ visible: { ...s.visible, [group]: !s.visible[group] } })),
      pois: poiDefaults,
      togglePoi: (kind) => set((s) => ({ pois: { ...s.pois, [kind]: !s.pois[kind] } })),
      traffic: false,
      toggleTraffic: () => set((s) => ({ traffic: !s.traffic })),
    }),
    {
      name: "m_alt_map",
      storage: safeStorage,
      // Groups added in a later version get their default instead of "undefined";
      // groups removed since (e.g. "school") are dropped.
      merge: (persisted, current) => {
        const saved = (persisted as Partial<MapPrefsState>) ?? {};
        const savedLines: Partial<Record<string, boolean>> = saved.visible ?? {};
        const savedPois: Partial<Record<string, boolean>> = saved.pois ?? {};
        const visible = { ...defaults };
        for (const g of MAP_GROUPS) if (typeof savedLines[g.group] === "boolean") visible[g.group] = savedLines[g.group]!;
        const pois = { ...poiDefaults };
        for (const l of POI_LAYERS) if (typeof savedPois[l.kind] === "boolean") pois[l.kind] = savedPois[l.kind]!;
        return { ...current, visible, pois, traffic: saved.traffic === true };
      },
    }
  )
);

export const MAP_GROUP_DEFAULTS = defaults;
export const POI_DEFAULTS = poiDefaults;
