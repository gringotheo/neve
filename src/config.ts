// Central configuration for the M-Mobilité alternative app.
// All transit/map/real-time data comes from the open API (no key, CORS open).
// Ticket/account access additionally needs a Keycloak login + an x-apikey for pmgback.
// Values the DSI provides go in a .env file (see .env.example) — nothing secret is hard-coded.

export const API_BASE = "https://data.mobilites-m.fr/api";

// Keycloak (OpenID Connect) — realm discovered from the official app.
export const OIDC = {
  issuer: "https://pass.mobilites-m.fr/auth/realms/Passmobilite",
  authEndpoint:
    "https://pass.mobilites-m.fr/auth/realms/Passmobilite/protocol/openid-connect/auth",
  tokenEndpoint:
    "https://pass.mobilites-m.fr/auth/realms/Passmobilite/protocol/openid-connect/token",
  userinfoEndpoint:
    "https://pass.mobilites-m.fr/auth/realms/Passmobilite/protocol/openid-connect/userinfo",
  logoutEndpoint:
    "https://pass.mobilites-m.fr/auth/realms/Passmobilite/protocol/openid-connect/logout",
  // client_id to use — default is the official SPA client; the DSI may issue you your own.
  clientId: import.meta.env.VITE_OIDC_CLIENT_ID ?? "web-portal",
  scope: "openid",
  // Where Keycloak redirects back after login. Must match your app origin.
  redirectUri: `${window.location.origin}${import.meta.env.BASE_URL}titres/connexion`,
};

// Ticketing / account backend (pmgback). Needs the x-apikey header.
// Set VITE_PMG_APIKEY in .env to the key the DSI authorised you to use.
export const PMG = {
  baseUrl: "https://pmgback.mobilites-m.fr/passmobilite-engine",
  apiKey: import.meta.env.VITE_PMG_APIKEY ?? "",
};

// M's ticketing provider: the user's tickets live here, not in pmgback (found in
// M's wallet page). Auth = the Keycloak access token as Bearer, no API key. Called only from
// Titres while signed in.
export const AIRWEB = {
  baseUrl: "https://api.grenoble.run.airweb.fr",
};

// Official M ticketing (web wallet). Validating a ticket and showing the inspection code are
// signed by Airweb's proprietary algorithm, which we don't rebuild from compiled code (a wrong
// signature would cost the rider a fine). Until Airweb hands over their real package, Valider and
// Contrôle open this official surface instead. On a phone with the M app
// installed, the OS may hand this URL off to the native app.
export const M_WALLET_URL = "https://pass.mobilites-m.fr/mywallet/";

// Citiz car-sharing: booking happens on Citiz's site for now (in M Alt: phase 7, with the
// account). M's own link (alpes-loire.citiz.coop) now redirects here.
export const CITIZ_URL = "https://aura.citiz.coop/";

// Grenoble centre, for the initial map view (base map style: src/map/mapStyle.ts).
export const DEFAULT_CENTER: [number, number] = [5.7245, 45.1885];
