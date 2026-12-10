import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  BridgedIframe,
  BridgedIframeHandle,
  ComponentInteraction,
} from "../components/BridgedIframe";
import { ComponentModal } from "../components/ComponentModal";
import { TENANTS, useApp } from "../context/AppContext";
import { useA11yLabels } from "../i18n/a11yLabels";
import { mapPositionQuery, readMapPosition } from "../deepLink/deepLink";

type ModalType = "card" | "reward" | "wearable";

// navigation.go features from the modal's component that open another modal
// view, as on the Discover page; any other feature closes the modal.
const MODAL_TYPES: Record<string, ModalType> = {
  engaged: "card",
  reward: "reward",
  "ar-face-filter": "wearable",
};

/** "legacy" loads the old map; "new" loads map-v2 from the components host. */
export const Map = ({ variant = "legacy" }: { variant?: "legacy" | "new" }) => {
  const {
    legacyComponentsHost,
    tenant,
    mapComponentConfig,
    mapQueryParams,
    pendingMapCommand,
    clearPendingMapCommand,
    mapIframeHandle,
    setMapIframeHandle,
    setCurrentIframeUrl,
    appendUrlParams,
    bootMode,
    smartComponentsHost,
    setMapQueryParams,
  } = useApp();
  const { labels } = useA11yLabels();
  // What the modal over the map shows: the picked-up SMT's card, or wherever
  // that card navigates to (a reward, a wearable).
  const [modal, setModal] = useState<{ id: string; type: ModalType }>();

  // After a pickup the map reports interaction { action: "pickup", status:
  // "completed", smtId }. It is the only message that names the picked-up SMT
  // (the navigation.go "inventory" that follows has no id), and the map cannot
  // show an SMT itself, so the host opens its card.
  const onInteraction = useCallback((interaction: ComponentInteraction) => {
    if (interaction.action === "pickup" && interaction.status === "completed" && interaction.smtId) {
      setModal({ id: interaction.smtId, type: "card" });
    }
  }, []);

  const onModalNavigation = useCallback(async (feature: string, focus?: string) => {
    const type = focus ? MODAL_TYPES[feature] : undefined;
    if (type && focus) {
      setModal({ id: focus, type });
      // Handled here: a non-undefined reply skips BridgedIframe's default
      // handling, which would otherwise reject ar-face-filter with an alert.
      return { feature: "", params: {} };
    }
    setModal(undefined);
    return undefined;
  }, []);

  const handleRef = useCallback(
    (handle: BridgedIframeHandle | null) => {
      setMapIframeHandle(handle);
    },
    [setMapIframeHandle],
  );

  const isNew = variant === "new";

  // A deep link to a position on the legacy map (#/map?lat=…&lon=…&zoom=…):
  // read whenever the route's query changes (a first visit, another deep link
  // while the map is open, Back/Forward), then handed to the settings panel's
  // values, so the panel's changes apply after it. Until then the iframe
  // already opens at the route's position.
  const location = useLocation();
  const routePosition = useMemo(
    () => (isNew ? undefined : readMapPosition(location.search)),
    [isNew, location.search],
  );
  // The route query whose position is in the panel's values.
  const [appliedSearch, setAppliedSearch] = useState<string>();
  useEffect(() => {
    if (!routePosition) {
      setAppliedSearch(undefined);
      return;
    }
    setMapQueryParams(routePosition);
    setAppliedSearch(location.search);
  }, [routePosition, location.search, setMapQueryParams]);
  const position =
    routePosition && appliedSearch !== location.search ? routePosition : mapQueryParams;

  // The legacy map reads its tenant from a config file next to it, defaulting to
  // ./map-config.json, which a host can only have one of. config_url picks the
  // tenant's own map-config.<fqdn>.json instead, so one map serves every tenant.
  // A bare file name, not "./…": the map does not URL-decode the value, and
  // URLSearchParams would send the slash as %2F.
  const fqdn = TENANTS[tenant]?.fqdn;
  // The new map reads its tenant from ?fqdn= like the other components, and
  // its position from the query. The legacy map gets its position in a query
  // inside the URL hash (#/?lat=…&lon=…&zoom=…), the form documented for it.
  const positionQuery = mapPositionQuery(position);
  const src = isNew
    ? appendUrlParams(`${smartComponentsHost}/map-v2/`, {
        fqdn,
        lat: position.lat != null ? String(position.lat) : undefined,
        lon: position.lon != null ? String(position.lon) : undefined,
        zoom: position.zoom != null ? String(position.zoom) : undefined,
      })
    : appendUrlParams(`${legacyComponentsHost}/map/`, {
        config_url: fqdn ? `map-config.${fqdn}.json` : undefined,
      }) + (positionQuery ? `#/?${positionQuery}` : "");
  useEffect(() => {
    setCurrentIframeUrl(src);
    return () => setCurrentIframeUrl(null);
  }, [src, setCurrentIframeUrl]);

  useEffect(() => {
    if (!pendingMapCommand || !mapIframeHandle) {
      return;
    }

    // Commands are queued briefly when the host navigates to /map before the iframe bridge is ready.
    let cancelled = false;

    const sendPendingMapCommand = async () => {
      try {
        if (pendingMapCommand.type === "viewport") {
          await mapIframeHandle.request("map.viewport.set", {
            center: pendingMapCommand.center,
            ...(pendingMapCommand.zoom != null ? { zoom: pendingMapCommand.zoom } : {}),
          });
        } else {
          await mapIframeHandle.request("map.userLocation.focus", {
            ...(pendingMapCommand.zoom != null ? { zoom: pendingMapCommand.zoom } : {}),
          });
        }
      } catch (error) {
        console.error("Sending pending map command failed:", error);
      } finally {
        if (!cancelled) {
          clearPendingMapCommand();
        }
      }
    };

    void sendPendingMapCommand();

    return () => {
      cancelled = true;
    };
  }, [pendingMapCommand, clearPendingMapCommand, mapIframeHandle]);

  return (
    <>
      <BridgedIframe
        // A new iframe for a new src: changing the src of a loaded iframe adds
        // a history entry inside it, so Back would move the map, not the route.
        key={src}
        ref={handleRef}
        src={src}
        className="w-full h-full rounded-lg shadow-lg border-0 grow"
        componentConfig={mapComponentConfig}
        onInteraction={onInteraction}
        useRefreshToken={bootMode === "refresh-token"}
      />

      {modal && (
        <ComponentModal label={labels[modal.type]} onClose={() => setModal(undefined)}>
          <BridgedIframe
            key={`${modal.type}:${modal.id}`}
            src={appendUrlParams(`${smartComponentsHost}/${modal.type}/`, {
              id: modal.id,
              origin: "map",
            })}
            className="w-full h-full rounded-lg shadow-2xl border-0"
            onNavigation={onModalNavigation}
            useRefreshToken={bootMode === "refresh-token"}
          />
        </ComponentModal>
      )}
    </>
  );
};
