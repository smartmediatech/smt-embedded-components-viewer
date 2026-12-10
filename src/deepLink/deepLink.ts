import { useEffect, useRef } from "react";
import { useLocation, useNavigate, type Location } from "react-router-dom";
import { LIST_PAGES } from "../components/CardModal";
import type { MapQueryParams } from "../context/AppContext";

/**
 * Deep links (README, "Deep links: one offer, or the map at a position"):
 * - one offer: `offer=<n>` (the Lab's offer number) on a page that hosts a card
 *   modal, e.g. `#/challenges?offer=6029`. The page opens its card modal with
 *   `/card/?offer=<n>&origin=<page>` and the card decides what to show.
 * - the map at a position: `lat`, `lon` and optional `zoom` on the (legacy)
 *   map page, e.g. `#/map?lat=38.1157&lon=13.3614&zoom=15`.
 */
export const OFFER_PARAM = "offer";
const MAP_PARAMS = ["lat", "lon", "zoom"] as const;
const DEEP_LINK_PARAMS = [OFFER_PARAM, ...MAP_PARAMS];

/**
 * Moves deep-link parameters in the page's own query
 * (`/viewer/?offer=6029#/challenges`) into the hash route's query
 * (`#/challenges?offer=6029`), so the rest of the app only looks at the route.
 * A parameter already in the route's query wins. Call once, before the app renders.
 */
export function moveDeepLinkParamsToRoute(): void {
  const page = new URLSearchParams(window.location.search);
  if (!DEEP_LINK_PARAMS.some((name) => page.has(name))) return;

  const hash = window.location.hash.replace(/^#/, "") || "/";
  const queryAt = hash.indexOf("?");
  const path = queryAt < 0 ? hash : hash.slice(0, queryAt);
  const route = new URLSearchParams(queryAt < 0 ? "" : hash.slice(queryAt + 1));
  for (const name of DEEP_LINK_PARAMS) {
    const value = page.get(name)?.trim();
    page.delete(name);
    if (value && !route.has(name)) route.set(name, value);
  }

  const pageQuery = page.toString();
  const routeQuery = route.toString();
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${pageQuery ? `?${pageQuery}` : ""}#${path}${routeQuery ? `?${routeQuery}` : ""}`,
  );
}

/** The offer number in a route's query. */
function readOffer(routeSearch: string): string | null {
  return new URLSearchParams(routeSearch).get(OFFER_PARAM)?.trim() || null;
}

/** A number from a query value, if it is one and within [min, max]. */
function inRange(value: string | null, min: number, max: number): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : undefined;
}

/**
 * The map position in a route's query, checked as the map checks it: `lat`
 * -90..90 and `lon` -180..180, used only together; `zoom` 0..22. Invalid
 * values are ignored. Undefined when nothing usable is there.
 */
export function readMapPosition(routeSearch: string): MapQueryParams | undefined {
  const query = new URLSearchParams(routeSearch);
  const lat = inRange(query.get("lat"), -90, 90);
  const lon = inRange(query.get("lon"), -180, 180);
  const zoom = inRange(query.get("zoom"), 0, 22);
  const position: MapQueryParams = {
    ...(lat !== undefined && lon !== undefined ? { lat, lon } : {}),
    ...(zoom !== undefined ? { zoom } : {}),
  };
  return Object.keys(position).length ? position : undefined;
}

/** A map position as query parameters (`lat=…&lon=…&zoom=…`). */
export function mapPositionQuery(position: MapQueryParams): string {
  const query = new URLSearchParams();
  for (const name of MAP_PARAMS) {
    const value = position[name];
    if (value != null) query.set(name, String(value));
  }
  return query.toString();
}

/** Whether a route is a page that opens offers in a card modal. */
function hostsCardModal(pathname: string): boolean {
  return (LIST_PAGES as readonly string[]).includes(pathname.replace(/^\//, ""));
}

/**
 * Opens the offer the route carries, once: calls `openOffer` with the number,
 * then removes it from the URL, so a refresh doesn't open the card again. For
 * each page that hosts a card modal; `openOffer` opens that modal with
 * `/card/?offer=<n>&origin=<page>`.
 */
export function useOfferDeepLink(openOffer: (offer: string) => void): void {
  const location = useLocation();
  const navigate = useNavigate();
  const openOfferRef = useRef(openOffer);
  useEffect(() => {
    openOfferRef.current = openOffer;
  }, [openOffer]);

  useEffect(() => {
    const offer = readOffer(location.search);
    if (!offer) return;
    openOfferRef.current(offer);
    const route = new URLSearchParams(location.search);
    route.delete(OFFER_PARAM);
    const search = route.toString();
    navigate({ pathname: location.pathname, search: search ? `?${search}` : "" }, { replace: true });
  }, [location, navigate]);
}

/*
 * Keeping a deep link through login. A logged-out visit is sent to #/login,
 * which drops the route and its query, and Google and SMT sign-ins leave the
 * page and come back to "/". So the layout remembers the page and its
 * deep-link query for this tab before it redirects, and the "/" route sends a
 * freshly signed-in user back there.
 */

const PENDING_KEY = "viewer_pending_deep_link";

type PendingDeepLink = { pathname: string; search: string };

/** The deep link a route is, if any: an offer on a list page, or a position on the map. */
function deepLinkOf(pathname: string, routeSearch: string): PendingDeepLink | null {
  // React Router also matches a page with a trailing slash (#/challenges/).
  const trimmed = pathname.replace(/\/+$/, "") || "/";
  const path = trimmed === "/" ? "/rewards" : trimmed;
  const offer = readOffer(routeSearch);
  if (offer && hostsCardModal(path)) {
    return { pathname: path, search: `?${new URLSearchParams({ [OFFER_PARAM]: offer })}` };
  }
  const position = path === "/map" ? readMapPosition(routeSearch) : undefined;
  if (position) return { pathname: path, search: `?${mapPositionQuery(position)}` };
  return null;
}

/**
 * Remembers where a logged-out visit to a deep link was going, or forgets an
 * older one when this visit is not a deep link.
 */
export function keepDeepLinkThroughLogin(location: Location): void {
  const link = deepLinkOf(location.pathname, location.search);
  if (link) sessionStorage.setItem(PENDING_KEY, JSON.stringify(link));
  else sessionStorage.removeItem(PENDING_KEY);
}

/**
 * The page and query to open a remembered deep link on after login; null when
 * there is none. Read-only: {@link forgetDeepLinkAfterLogin} once it has been used.
 */
export function peekDeepLinkAfterLogin(): PendingDeepLink | null {
  const raw = sessionStorage.getItem(PENDING_KEY);
  if (!raw) return null;
  try {
    const { pathname, search } = JSON.parse(raw) as PendingDeepLink;
    if (typeof pathname !== "string" || typeof search !== "string") return null;
    // Checked again: only what keepDeepLinkThroughLogin would have kept.
    return deepLinkOf(pathname, search);
  } catch {
    return null;
  }
}

export function forgetDeepLinkAfterLogin(): void {
  sessionStorage.removeItem(PENDING_KEY);
}
