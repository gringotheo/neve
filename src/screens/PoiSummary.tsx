import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SkeletonRows } from "../components/Skeleton";
import { createSearchParams, Link, useNavigate } from "react-router-dom";
import { useStops, useStopsRoutes } from "../hooks/useNetwork";
import { StopLineBadges } from "../components/StopLineBadges";
import { nearestStops, pickNearby } from "../lib/nearby";
import { walkMinutes } from "../lib/leave";
import { BackIcon, CloseIcon, ExternalIcon, NavigateIcon, PlayIcon, WalkIcon } from "../components/Icons";
import { PoiTile } from "../components/PoiTile";
import { useHeldError } from "../hooks/useHeldError";
import { useLongTitle } from "../hooks/useLongTitle";
import { useCamVideos, useParkingLive, usePois } from "../hooks/usePois";
import { citizFree, parkingFree, parsePoiKey, pinIcon, poiKey, type CamPoi, type CitizCar, type Poi, type PlugType } from "../lib/poi";
import { withCamVideos } from "../lib/sharedMobility";
import { CITIZ_URL } from "../config";
import { useTrip } from "../store/trip";

interface Props {
  /** "parking:38185-P-003" (the `?lieu=` of the URL). */
  poiKey: string;
  onClose: () => void;
  /** Opened from somewhere else than the map: ‹ instead of ✕. */
  onBack?: () => void;
}

/** Monday first, like M's opening hours. */
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const PLUG_KEYS: Record<PlugType, string> = { type2: "poi.plug.type2", ccs: "poi.plug.ccs", chademo: "poi.plug.chademo", ef: "poi.plug.ef" };

/** The card of a service pin: M's data as sent. */
export function PoiSummary({ poiKey: key, onClose, onBack }: Props) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const setTripTo = useTrip((s) => s.setTo);
  const parsed = parsePoiKey(key);
  // Fetched even when its layer is off (a link straight to the card).
  const list = usePois(parsed?.kind ?? null);
  const failure = useHeldError(list.isError, !!list.data, key);
  const live = useParkingLive(parsed?.kind === "parking");
  // Webcams: which have a video now, each minute while the card is open (232 bytes).
  const videos = useCamVideos(parsed?.kind === "cam");
  const found = list.data?.find((p) => p.id === parsed?.id) ?? null;
  const poi = found?.kind === "cam" && videos.data ? withCamVideos([found], videos.data)[0] : found;
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, [key]);

  const kind = parsed?.kind;
  const lang = i18n.language.startsWith("en") ? "en-GB" : "fr-FR";
  const euro = (n: number) => new Intl.NumberFormat(lang, { style: "currency", currency: "EUR" }).format(n);
  const time = (ms: number) => new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(ms);
  const missing = !parsed || (list.isSuccess && !poi);

  const subtitle = poi ? [poi.city, t(`poi.kind.${poi.kind}`)].filter(Boolean).join(" · ") : kind ? t(`poi.kind.${kind}`) : "";
  // A Voi has no name: "Trottinette Voi" / "Vélo Voi".
  const title = (p: Poi) => (p.kind === "voi" ? t(`poi.voi.${p.vehicle}`) : p.name);
  // Nothing yet while it loads: the title is a placeholder.
  const shownTitle = poi ? title(poi) : missing ? t(kind === "voi" ? "poi.voi.gone" : "poi.missing") : undefined;
  useLongTitle(heading, shownTitle);

  return (
    <div className="stop-summary poi-summary">
      <div className="stop-head" data-sheet-sticky="">
        {onBack && (
          <button type="button" className="icon-button soft" aria-label={t("line.back")} onClick={onBack}>
            <BackIcon size={20} />
          </button>
        )}
        {kind && <PoiTile kind={poi ? pinIcon(poi) : kind} size={40} />}
        <div className="stop-title">
          <h2 ref={heading} tabIndex={-1}>
            {shownTitle ?? (
              <>
                <span className="skeleton skeleton-big skeleton-title" aria-hidden="true" />
                <span className="sr-only">{t("stop.loading")}</span>
              </>
            )}
          </h2>
          {subtitle && <p className="muted">{subtitle}</p>}
        </div>
        {/* Same header buttons as a stop: navigation arrow, then ✕.
            Not for a webcam: you watch it, you don't go to it. */}
        {poi && poi.kind !== "cam" && (
          <button
            type="button"
            className="icon-button soft go-button"
            aria-label={t("stop.goHere")}
            onClick={() => {
              setTripTo({ kind: "place", id: poiKey(poi), name: title(poi), town: poi.city ?? "", lat: poi.lat, lon: poi.lon });
              navigate("/itineraire");
            }}
          >
            <NavigateIcon size={20} />
          </button>
        )}
        {!onBack && (
          <button type="button" className="icon-button soft" aria-label={t("stop.close")} onClick={onClose}>
            <CloseIcon size={20} />
          </button>
        )}
      </div>

      {list.isLoading && !failure.show && <SkeletonRows kind="rows" count={3} label={t("stop.loading")} />}
      {failure.show && (
        <div className="stop-error">
          <p className="error-text" role="alert">{t("poi.error")}</p>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              failure.retry();
              void list.refetch();
            }}
          >
            {t("stop.retry")}
          </button>
        </div>
      )}

      {poi && details(poi)}
      {/* One layout at every sheet height: growing the sheet only shows more. */}
      {poi && <NearStops at={poi} />}
    </div>
  );

  function details(poi: Poi) {
    const rows: [string, ReactNode][] = [];
    let lead: ReactNode = null;
    switch (poi.kind) {
      case "parking": {
        const now = parkingFree(live.data?.[poi.id], Date.now());
        lead = now ? (
          <p className="poi-lead">
            <span className="live-dot" aria-hidden="true" />
            <strong className="poi-big">{now.free}</strong>
            <span className="poi-lead-label">{t("poi.freePlaces", { count: now.free })}</span>
            <span className="poi-lead-note muted">{t("poi.ofTotalAt", { total: poi.places, time: time(now.at) })}</span>
          </p>
        ) : (
          <p className="poi-lead">
            <strong className="poi-mid">{t("poi.places", { count: poi.places })}</strong>
          </p>
        );
        if (poi.prPlaces > 0) rows.push([t("poi.pr"), t("poi.places", { count: poi.prPlaces })]);
        if (poi.free) rows.push([t("poi.price"), t("poi.free")]);
        else {
          if (poi.price1h !== null) rows.push([t("poi.price1h"), euro(poi.price1h)]);
          if (poi.price24h !== null) rows.push([t("poi.price24h"), euro(poi.price24h)]);
        }
        if (poi.heightCm !== null) rows.push([t("poi.height"), `${(poi.heightCm / 100).toLocaleString(lang, { minimumFractionDigits: 2 })} m`]);
        break;
      }
      case "ev":
        lead = (
          <div className="poi-lead poi-lead-col">
            <strong className="poi-mid">
              {t("poi.plugs", { count: poi.plugs })}
              {poi.maxKw !== null && ` · ${t("poi.upToKw", { kw: poi.maxKw })}`}
            </strong>
            {poi.plugTypes.length > 0 && (
              <ul className="poi-chips" aria-label={t("poi.plugTypes")}>
                {poi.plugTypes.map((p) => (
                  <li key={p} className="chip">{t(PLUG_KEYS[p])}</li>
                ))}
              </ul>
            )}
          </div>
        );
        if (poi.operator) rows.push([t("poi.operator"), poi.operator]);
        if (poi.access) rows.push([t("poi.access"), poi.access]);
        if (poi.hours) rows.push([t("poi.hours"), poi.hours]);
        break;
      case "bikeLocker":
        lead = <p className="poi-lead"><strong className="poi-mid">{t("poi.places", { count: poi.places })}</strong>{poi.lockerType && <span className="poi-lead-note muted">{poi.lockerType}</span>}</p>;
        break;
      case "carpool":
        if (poi.places !== null) rows.push([t("poi.capacity"), t("poi.places", { count: poi.places })]);
        if (poi.service) rows.push([t("poi.service"), poi.service]);
        break;
      case "agency": {
        const today = (new Date().getDay() + 6) % 7; // Monday = 0
        lead = (
          <table className="poi-hours">
            <caption className="sr-only">{t("poi.openingHours")}</caption>
            <tbody>
              {DAYS.map((d, i) => (
                <tr key={d} aria-current={i === today ? "date" : undefined}>
                  <th scope="row">{t(`poi.day.${d}`)}</th>
                  <td>{poi.hours[i] ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
        if (poi.phone) rows.push([t("poi.phone"), <a href={`tel:${poi.phone}`}>{poi.phone}</a>]);
        break;
      }
      case "bikeAgency":
        break;
      case "citiz": {
        const free = citizFree(poi);
        lead = (
          <p className="poi-lead">
            <span className="live-dot" aria-hidden="true" />
            <strong className="poi-big">{free}</strong>
            <span className="poi-lead-label">{t("poi.citiz.free", { count: free })}</span>
            {poi.at !== null && (
              <span className="poi-lead-note muted">
                {poi.capacity !== null ? t("poi.ofTotalAt", { total: poi.capacity, time: time(poi.at) }) : t("poi.atTime", { time: time(poi.at) })}
              </span>
            )}
          </p>
        );
        if (poi.price)
          rows.push([
            t("poi.citiz.price"),
            poi.price.perKm !== null
              ? t("poi.citiz.perStepKm", { step: euro(poi.price.perStep), minutes: poi.price.minutes, km: euro(poi.price.perKm) })
              : t("poi.citiz.perStep", { step: euro(poi.price.perStep), minutes: poi.price.minutes }),
          ]);
        break;
      }
      case "voi":
        if (poi.rangeKm !== null)
          lead = (
            <p className="poi-lead">
              <strong className="poi-big">{t("poi.voi.km", { km: poi.rangeKm })}</strong>
              <span className="poi-lead-label">{t("poi.voi.range")}</span>
            </p>
          );
        if (poi.unlock !== null) rows.push([t("poi.voi.unlock"), euro(poi.unlock)]);
        if (poi.perMinute !== null) rows.push([t("poi.voi.then"), t("poi.voi.perMinute", { price: euro(poi.perMinute) })]);
        break;
      case "cam":
        lead = <CamPlayer cam={poi} time={time} />;
        break;
    }
    if (poi.address) rows.push([t("poi.address"), poi.address]);
    return (
      <>
        {lead}
        {rows.length > 0 && (
          <dl className="poi-facts">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {poi.kind === "citiz" && <CitizCars cars={poi.cars} />}
        {poi.kind === "citiz" && (
          <a className="primary-button poi-action" href={CITIZ_URL} target="_blank" rel="noopener noreferrer" aria-label={`${t("poi.citiz.book")} · ${t("common.opensOutside")}`}>
            {t("poi.citiz.book")}
            <ExternalIcon size={16} />
          </a>
        )}
        {poi.kind === "voi" && poi.appUrl && (
          <a className="primary-button poi-action" href={poi.appUrl} target="_blank" rel="noopener noreferrer" aria-label={`${t("poi.voi.open")} · ${t("common.opensOutside")}`}>
            {t("poi.voi.open")}
            <ExternalIcon size={16} />
          </a>
        )}
      </>
    );
  }
}

/** The cars of a Citiz station: free ones first, each with its fuel when known. */
function CitizCars({ cars }: { cars: CitizCar[] }) {
  const { t, i18n } = useTranslation();
  if (cars.length === 0) return null;
  const pct = (n: number) =>
    new Intl.NumberFormat(i18n.language.startsWith("en") ? "en-GB" : "fr-FR", { style: "percent", maximumFractionDigits: 0 }).format(n);
  return (
    <ul className="poi-cars" aria-label={t("poi.citiz.cars")}>
      {cars.map((c) => {
        const engine = t(`poi.citiz.engine.${c.propulsion}`, { defaultValue: c.propulsion });
        const fuel = c.fuel === null ? null : t(c.propulsion === "electric" ? "poi.citiz.battery" : "poi.citiz.tank", { pct: pct(c.fuel) });
        return (
          <li key={c.id} data-state={c.state}>
            <span className="poi-car-name">
              <strong>{c.model}</strong>
              <span className="muted">{[engine, fuel].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="chip poi-car-state">{t(`poi.citiz.car.${c.state}`)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A webcam's latest short video (≈ 1.3 MB): played only on a tap
 * , muted and looping, like M's site. Without one right now, it says so.
 */
function CamPlayer({ cam, time }: { cam: CamPoi; time: (ms: number) => string }) {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState<string | null>(null);
  if (!cam.video) return <p className="poi-lead"><span className="poi-lead-label">{t("poi.cam.none")}</span></p>;
  const at = time(cam.video.at);
  return playing === cam.video.url ? (
    <video className="poi-video" src={cam.video.url} autoPlay muted loop playsInline controls aria-label={t("poi.cam.videoOf", { time: at })} />
  ) : (
    <button type="button" className="poi-video poi-video-play" onClick={() => setPlaying(cam.video!.url)}>
      <PlayIcon size={36} />
      <span>{t("poi.cam.play", { time: at })}</span>
    </button>
  );
}

/**
 * Large: the 3 nearest stops M lists, their lines, and the walk there
 * (straight line × 1.3 at 75 m/min, as the home cards: `lib/leave.ts`). Computed on the device.
 */
function NearStops({ at }: { at: { lat: number; lon: number } }) {
  const { t } = useTranslation();
  const headingId = useId();
  const stops = useStops();
  const candidates = useMemo(() => (stops.data ? nearestStops(stops.data, at, 6) : []), [stops.data, at]);
  const routes = useStopsRoutes(useMemo(() => candidates.map((c) => c.stop.code), [candidates]));
  const near = pickNearby(candidates, routes);
  if (!near.length) return null;
  return (
    <section className="poi-near" aria-labelledby={headingId}>
      <h3 id={headingId} className="favourites-title">
        {t("poi.nearStops")}
      </h3>
      <ul>
        {near.map(({ stop, meters }) => {
          const walk = walkMinutes(meters);
          return (
            <li key={stop.code}>
              <Link className="poi-near-row" to={{ pathname: "/", search: `?${createSearchParams({ arret: stop.code })}` }}>
                <span className="poi-near-name">{stop.name}</span>
                <StopLineBadges routes={routes.get(stop.code)} />
                {walk !== null && (
                  <span className="tile-distance tile-walk">
                    <WalkIcon size={16} />
                    <span aria-hidden="true">{t("route.minutes", { n: walk })}</span>
                    <span className="sr-only">{t("poi.walkMin", { min: walk })}</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
