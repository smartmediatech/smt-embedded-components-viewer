import {
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
  forwardRef,
  useCallback,
} from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { getViewerConfig } from "../config/viewerConfig";
import { authService } from "../services/authService";
import { componentKeyOf, useA11yLabels } from "../i18n/a11yLabels";
import { useAuth } from "../context/AuthContext";
import ParentBridge from "@/types/smt-base-bridge/parent-bridge";
import Swal from "sweetalert2";
import { scrollFrameIntoView, trackScrolls } from "./scrollFrameIntoView";

// Extend Window interface to include OneTrust
declare global {
  interface Window {
    OneTrust?: {
      OnConsentChanged: (callback: () => void) => void;
      IsAlertBoxClosed: () => boolean;
    };
    OnetrustActiveGroups?: string;
  }
}

/**
 * An `interaction` request from a component: something the user did, reported
 * so the host can react. Mirrors the map's `InteractionBridgePayload`.
 *
 * Stages: `started` → `completed` | `failed`; `cancelled` is sent alone (with
 * its own `eventId`) when the user declines; an AR handoff (`context`
 * `ar-world` / `ar-engaged`) sends only `started`.
 */
export interface ComponentInteraction {
  /** Ties `started` to the `completed` or `failed` that follows. */
  eventId: string;
  action: "pickup" | "drop";
  status: "started" | "completed" | "failed" | "cancelled";
  smtId: string;
  context?: "map" | "ar-world" | "ar-engaged" | "unknown";
  /** Sent for drops. */
  location?: { lat: number; lon: number };
  /** Sent when `status` is `failed`. */
  error?: { message: string; requestId?: string | number };
}

interface BridgedIframeProps {
  src: string;
  className?: string;
  useRefreshToken?: boolean;
  sizeToContent?: boolean;
  componentConfig?: Record<string, unknown>;
  onNavigation?: (
    feature: string,
    focus?: string,
    extra?: string,
    params?: Record<string, string | boolean | number>,
  ) => Promise<
    | {
        feature: string;
        focus?: string;
        extra?: string;
        params: Record<string, string | boolean | number>;
      }
    | undefined
  >;
  onInteraction?: (interaction: ComponentInteraction) => void;
}

export interface BridgedIframeHandle {
  // Convenience helpers for pages that need to talk to an already-mounted child iframe.
  goTo: (params: {
    feature: string;
    focus?: string;
    extra?: string;
    params?: Record<string, any>;
  }) => Promise<unknown>;
  request: <TResult = unknown>(
    name: string,
    payload?: Record<string, any>,
  ) => Promise<TResult>;
}

export const BridgedIframe = forwardRef<
  BridgedIframeHandle,
  BridgedIframeProps
>(
  ({ src, className, onNavigation, onInteraction, useRefreshToken, sizeToContent, componentConfig }, ref) => {
  const {
    suppressReferrer,
    setMapQueryParams,
    mapIframeHandle,
    setPendingMapCommand,
    senderAddress,
    senderAccountIndex,
  } = useApp();
  const { lang, labels } = useA11yLabels();
  const componentKey = componentKeyOf(src);
  const [iframe, setIframe] = useState<HTMLIFrameElement | null>(null);
  const bridgeRef = useRef<ParentBridge | null>(null);
  const [iframeSrc, setIframeSrc] = useState<string | null>(null);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  useEffect(() => {
    locationRef.current = location;
  }, [location]);
  const onNavigationRef = useRef(onNavigation);
  const onInteractionRef = useRef(onInteraction);
  const useRefreshTokenRef = useRef(useRefreshToken);
  const componentConfigRef = useRef(componentConfig);
  const senderAddressRef = useRef(senderAddress);
  const senderAccountIndexRef = useRef(senderAccountIndex);
  const { refreshUser } = useAuth();
  const refreshUserRef = useRef(refreshUser);
  // Keep the latest props available to bridge handlers without tearing down the bridge.
  useEffect(() => {
    onNavigationRef.current = onNavigation;
  }, [onNavigation]);
  useEffect(() => {
    onInteractionRef.current = onInteraction;
  }, [onInteraction]);
  useEffect(() => {
    useRefreshTokenRef.current = useRefreshToken;
  }, [useRefreshToken]);
  useEffect(() => {
    componentConfigRef.current = componentConfig;
  }, [componentConfig]);
  useEffect(() => {
    senderAddressRef.current = senderAddress;
  }, [senderAddress]);
  useEffect(() => {
    senderAccountIndexRef.current = senderAccountIndex;
  }, [senderAccountIndex]);
  useEffect(() => {
    refreshUserRef.current = refreshUser;
  }, [refreshUser]);

 const getCookie = (name: string): string | null => {
  const match = document.cookie.match(
    new RegExp(`(?:^|; )${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([^;]*)`)
  );

  return match ? decodeURIComponent(match[1]) : null;
};

// Consent group that gates tracking — configured, not hardcoded, since it
// differs per OneTrust tenant.
const consentGroup = getViewerConfig().oneTrust?.consentGroup ?? "C0002";

// Helper function to check OneTrust consent
const checkOneTrustConsent = useCallback((): {
  canTrack: boolean;
  isReady: boolean;
} => {
  // OneTrust script not loaded yet
  if (!window.OneTrust) {
    return { canTrack: false, isReady: false };
  }

  // True once user has interacted with banner / preference center
  const hasInteracted = !!getCookie("OptanonAlertBoxClosed");

  // Active consent groups
  const activeGroups = window.OnetrustActiveGroups || "";
  const activeGroupList = activeGroups
      .split(",")
      .map((group) => group.trim())
      .filter((group) => group.length > 0);
    const canTrack = activeGroupList.includes(consentGroup);

  return {
    canTrack,
    isReady: hasInteracted,
  };
}, [consentGroup]);

const isBridgeErrorCode = (error: unknown, code: string): error is { code: string } => {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
};

  // Send consent update to child iframe
  const sendConsentUpdate = useCallback(() => {
    if (!bridgeRef.current) return;

    const consentStatus = checkOneTrustConsent();
    console.log("Sending consent update to child:", consentStatus);

    void bridgeRef.current
      .sendRequest("tracking.consent.update", consentStatus)
      .catch((error: unknown) => {
        if (isBridgeErrorCode(error, "NOT_SUPPORTED")) {
          console.log("Child iframe does not support tracking.consent.update");
          return;
        }

        console.error("Error sending consent update:", error);
      });
  }, [checkOneTrustConsent]);

  const setIframeRef = useCallback(
    (element: HTMLIFrameElement | null) => {
      if (element !== iframe) {
        setIframe(element);
      }
    },
    [iframe],
  );

  // Set up OneTrust consent change listener.
  //
  // OneTrust is injected at runtime from config.json, so window.OneTrust is
  // usually NOT populated when this effect first runs — registering only once
  // would mean consent changes are never pushed to the iframes. Poll briefly
  // until the script lands, then register.
  useEffect(() => {
    let registered = false;
    let timer: number | undefined;

    const tryRegister = () => {
      if (registered) return true;
      if (!window.OneTrust) return false;

      window.OneTrust.OnConsentChanged(() => {
        console.log("OneTrust consent changed");
        sendConsentUpdate();
      });
      registered = true;
      console.log("OneTrust consent listener registered");
      return true;
    };

    if (!tryRegister()) {
      // ~10s of grace, then give up quietly: a deployment with no oneTrust
      // block in its config legitimately never loads the script.
      let attempts = 0;
      timer = window.setInterval(() => {
        attempts += 1;
        if (tryRegister() || attempts > 40) {
          window.clearInterval(timer);
        }
      }, 250);
    }

    return () => {
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [sendConsentUpdate]);

  useEffect(() => {
    if (!iframe) {
      console.error("Iframe not available");
      return;
    }

    if (!window.SMTBaseBridge) {
      console.error("SMTBaseBridge not available on window object");
      console.log(
        "Available window properties:",
        Object.keys(window).filter(
          (k) =>
            k.toLowerCase().includes("bridge") ||
            k.toLowerCase().includes("smt"),
        ),
      );
      return;
    }

    const BridgeError = window.SMTBaseBridge.BridgeError;
    const childOrigin = new URL(src);
    // Create the bridge before setting iframe src so the child can request data immediately on load.
    const bridge = new window.SMTBaseBridge.ParentBridge(iframe, {
      origin: childOrigin.origin,
      meta: {},
    });
    bridgeRef.current = bridge;

    // Core bridge handlers expose shared host capabilities to every component.
    bridge.addRequestHandler("tracking.consent.request", async () => {
      const consentStatus = checkOneTrustConsent();
      console.log("[ComponentBridge] 'tracking.consent.request' called, returning:", consentStatus);
      return consentStatus;
    });

    // Components can pull their initial host-owned config on startup.
    bridge.addRequestHandler("component.config.get", async () => {
      return componentConfigRef.current ?? {};
    });

    // Child components ask the host for auth instead of owning tokens directly.
    bridge.addRequestHandler("session.get", async () => {
      // Access token or refresh token is supported
      // An SMT (OIDC) sign-in as a public client has no refresh token, so it
      // can only hand over its access token.
      if (useRefreshTokenRef.current && authService.getRefreshToken()) {
        const refreshToken = authService.getRefreshToken();
        console.log(
          "[ComponentBridge] 'session.get' called, returning refreshToken:",
          refreshToken ? "present" : "null",
        );
        return { refreshToken };
      } else {
        //If returning Access token, you are expected to manage the refresh token life cycle
        const accessToken = await authService.getAccessToken();
        console.log(
          "[ComponentBridge] 'session.get' called, returning accessToken:",
          accessToken ? "present" : "null",
        );
        return { accessToken };
      }
    });

    // Embedded logout is routed back through the host app.
    bridge.addRequestHandler("session.clear", async () => {
      console.log("[ComponentBridge] 'session.clear' called");
      await authService.logout();
      navigate("/login");
      return {};
    });

    // A component changed the user (e.g. the profile's name or avatar), so the
    // host's copy — shown in the sidebar and top bar — is re-read.
    bridge.addRequestHandler("user.changed", async () => {
      console.log("[ComponentBridge] 'user.changed' called");
      await refreshUserRef.current();
      return {};
    });

    // Resale/marketplace components need a chain address to sign listing,
    // cancel and purchase requests with. This example container has no real
    // wallet, so it answers with the dev-configurable value from the Dev menu.
    bridge.addRequestHandler("wallet.address.get", async () => {
      const address = senderAddressRef.current;
      console.log(
        "[ComponentBridge] 'wallet.address.get' called, returning:",
        address ? "present" : "empty",
      );
      return { address: address || null, index: senderAccountIndexRef.current };
    });

    bridge.addRequestHandler("navigation.go", async ({ payload }) => {
      console.log("[ComponentBridge] 'navigation.go' called with params:", payload);
      const { feature, focus, extra, params } = payload as {
        feature: string;
        focus: string;
        extra: string;
        params: Record<string, any>;
      };
      if (onNavigationRef.current) {
        const result = await onNavigationRef.current(feature, focus, extra, params);
        if (result !== undefined) return result;
        // undefined = page didn't handle it, fall through to default
      }
      if (feature === "map") {
        // The map uses URL params for initial state and dedicated map.* commands for live actions.
        const lat = Number.parseFloat(String(params?.lat));
        const lon = Number.parseFloat(String(params?.lon));
        const zoom = Number.parseFloat(String(params?.zoom));
        const hasCoordinates = Number.isFinite(lat) && Number.isFinite(lon);
        const hasZoom = Number.isFinite(zoom);
        const wantsUserLocation =
          params?.userLocation === true || params?.userLocation === "true";

        // Both map tabs (legacy and map-v2) take the same map.* commands.
        const onMapPage =
          locationRef.current.pathname === "/map" || locationRef.current.pathname === "/map-new";
        if (onMapPage) {
          if (wantsUserLocation) {
            if (mapIframeHandle) {
              try {
                await mapIframeHandle.request("map.userLocation.focus", {
                  ...(hasZoom ? { zoom } : {}),
                });
                return {};
              } catch (error) {
                console.warn("map.userLocation.focus failed", error);
              }
            }
            // If the iframe is not ready yet, queue a one-shot command for the map page to consume.
            setPendingMapCommand({
              type: "user-location",
              ...(hasZoom ? { zoom } : {}),
            });
            return {};
          }

          if (hasCoordinates) {
            if (mapIframeHandle) {
              try {
                await mapIframeHandle.request("map.viewport.set", {
                  center: { latitude: lat, longitude: lon },
                  ...(hasZoom ? { zoom } : {}),
                });
                return {};
              } catch (error) {
                console.warn("map.viewport.set failed", error);
              }
            }
            // If the iframe is not ready yet, queue a one-shot viewport command for the map page to consume.
            setPendingMapCommand({
              type: "viewport",
              center: { latitude: lat, longitude: lon },
              ...(hasZoom ? { zoom } : {}),
            });
            return {};
          }

          // Already on a map tab: stay there rather than switching maps.
          return {};
        }

        if (wantsUserLocation) {
          setPendingMapCommand({
            type: "user-location",
            ...(hasZoom ? { zoom } : {}),
          });
          navigate("/map");
          return {};
        }

        if (hasCoordinates) {
          // When opening the map page from elsewhere, carry initial viewport through the URL.
          setMapQueryParams({
            lat,
            lon,
            ...(hasZoom ? { zoom } : {}),
          });
          navigate("/map");
          return {};
        }

        navigate("/map");
        return {};
      }
      if (
        feature === "ar" ||
        feature === "ar-face-filter" ||
        feature === "ar-wearable" ||
        feature === "ar-engaged" ||
        feature === "eight-wall"
      ) {
        alert("Request to goto " + feature + " rejected");
        return {};
      }
      //supported route
      return { feature, focus, extra, params };
    });

    bridge.addRequestHandler("navigation.open", async ({ payload }) => {
      console.log("[ComponentBridge] 'navigation.open' called with params:", payload);
      const url = (payload as { url?: unknown } | undefined)?.url;

      // The URL crosses the bridge from the iframe, so treat it as untrusted:
      //  - restrict to http(s), or a `javascript:` URL would execute in this
      //    (host) document rather than the iframe's;
      //  - noopener, or the opened tab can reach back through window.opener and
      //    navigate this page (reverse tabnabbing).
      if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
        console.warn("[ComponentBridge] refused navigation.open for:", url);
        return new BridgeError(
          "INVALID_PARAMETER",
          "navigation.open requires an http(s) url",
        ).toJson();
      }

      window.open(url, "_blank", "noopener,noreferrer");
      return {};
    });

    // Fire-and-forget report of a user action; the component ignores the reply.
    bridge.addRequestHandler("interaction", async ({ payload }) => {
      const interaction = payload as ComponentInteraction | undefined;
      if (interaction?.action && interaction.status) {
        onInteractionRef.current?.(interaction);
      }
      return {};
    });

    // Return a bridge error for host features this example container does not implement.
    bridge.addRequestHandler("alert.notify", async () => {
      return new BridgeError("NOT_SUPPORTED", "alert.notify is not supported").toJson();
    });

    bridge.addRequestHandler("alert.notifyDetail", async () => {
      return new BridgeError(
        "NOT_SUPPORTED",
        "alert.notifyDetail is not supported",
      ).toJson();
    });

    bridge.addRequestHandler("alert.confirm", async () => {
      return new BridgeError("NOT_SUPPORTED", "alert.confirm is not supported").toJson();
    });

    bridge.addRequestHandler("alert.inform", async () => {
      return new BridgeError("NOT_SUPPORTED", "alert.inform is not supported").toJson();
    });

    // The child can ask the host to present a full-page loading state. It
    // covers the whole app, menu included, so nothing navigates away mid-way
    // (a purchase uses it for each step). `detail` is an optional second line.
    bridge.addRequestHandler("loader.show", async ({ payload }) => {
      const { label, detail } = payload as { label?: string; detail?: string };
      const title = label || "Loading...";

      // A loader that's already up just changes its text, so a multi-step
      // process doesn't re-animate the popup at every step.
      if (Swal.isVisible() && Swal.isLoading()) {
        Swal.update({ title, text: detail ?? "" });
        // update() re-renders the actions area, which drops the spinner.
        Swal.showLoading();
        return {};
      }

      Swal.fire({
        title,
        text: detail,
        allowOutsideClick: false,
        allowEscapeKey: false,
        allowEnterKey: false,
        showConfirmButton: false,
        background: "var(--color-ink)",
        color: "#fff",
        backdrop: "rgba(0, 0, 0, 0.7)",
        customClass: {
          popup: "rounded-2xl! border border-white/10 w-[min(360px,calc(100vw-32px))]!",
          title: "font-display font-normal! text-[26px]! leading-tight! pt-2!",
          htmlContainer: "text-[13px]! text-white/60! mt-1!",
          loader: "border-brand! border-r-transparent! border-l-transparent!",
        },
        didOpen: () => {
          Swal.showLoading();
        },
      });

      return {};
    });

    bridge.addRequestHandler("loader.hide", async () => {
      Swal.close();
      return {};
    });

    // Inline components can request height changes when sizeToContent is enabled.
    bridge.addRequestHandler("frame.resize", async ({ payload }) => {
      if (!sizeToContent) {
        return new BridgeError(
          "NOT_SUPPORTED",
          "frame.resize is not supported when sizeToContent is disabled",
        ).toJson();
      }

      const { height } = payload as { height: number };
      if (typeof height !== "number" || height < 0) {
        return new BridgeError(
          "INVALID_PARAMETER",
          "height must be a positive number",
        ).toJson();
      }

      if (iframe) {
        iframe.style.height = `${height}px`;
        console.log(`Iframe height resized to ${height}px`);
      }

      return {};
    });

    // Record page scrolls from now on, before the frame can take focus.
    if (sizeToContent) trackScrolls();
    // A sized frame never scrolls itself; the page does. Safari doesn't scroll
    // the page for focus inside a cross-origin frame, so the component asks.
    bridge.addRequestHandler("frame.scrollIntoView", async ({ payload }) => {
      if (!sizeToContent) {
        return new BridgeError(
          "NOT_SUPPORTED",
          "frame.scrollIntoView is not supported when sizeToContent is disabled",
        ).toJson();
      }

      const { top, bottom, focusedAt } = payload as { top: number; bottom: number; focusedAt?: number };
      if (typeof top !== "number" || typeof bottom !== "number" || bottom < top) {
        return new BridgeError(
          "INVALID_PARAMETER",
          "top and bottom must be numbers, bottom >= top",
        ).toJson();
      }

      if (iframe) {
        await scrollFrameIntoView(iframe, top, bottom, typeof focusedAt === "number" ? focusedAt : undefined);
      }
      return {};
    });

    console.log("Bridge handlers registered successfully");

    // Only start loading the child once all handlers are in place.
    setIframeLoaded(false);
    setIframeSrc(src);

    // Send initial consent status once bridge is ready
    // Use a small delay to ensure child is ready to receive
    const consentTimer = setTimeout(() => {
      sendConsentUpdate();
    }, 1000);

    // Cleanup
    return () => {
      clearTimeout(consentTimer);
      if (bridge) {
        bridge.sendRequest("session.clear", {}).catch(() => {});
        bridge.removeRequestHandler("tracking.consent.request");
        bridge.removeRequestHandler("component.config.get");
        bridge.removeRequestHandler("session.get");
        bridge.removeRequestHandler("session.clear");
        bridge.removeRequestHandler("user.changed");
        bridge.removeRequestHandler("wallet.address.get");
        bridge.removeRequestHandler("navigation.go");
        bridge.removeRequestHandler("navigation.open");
        bridge.removeRequestHandler("interaction");
        bridge.removeRequestHandler("alert.notify");
        bridge.removeRequestHandler("alert.notifyDetail");
        bridge.removeRequestHandler("alert.confirm");
        bridge.removeRequestHandler("alert.inform");
        bridge.removeRequestHandler("loader.show");
        bridge.removeRequestHandler("loader.hide");
        bridge.removeRequestHandler("frame.resize");
        bridge.removeRequestHandler("frame.scrollIntoView");
        bridge.dispose();
        if (bridgeRef.current === bridge) {
          bridgeRef.current = null;
        }
      }
      // Close any open SweetAlert modals on cleanup
      Swal.close();
    };
  }, [
    src,
    navigate,
    iframe,
    sizeToContent,
    useRefreshToken,
    checkOneTrustConsent,
    sendConsentUpdate,
    setMapQueryParams,
    mapIframeHandle,
    setPendingMapCommand,
  ]);

  useEffect(() => {
    if (!bridgeRef.current || !iframeSrc || !iframeLoaded) {
      return;
    }

    // Live config updates are replay-safe, so they are pushed whenever the prop changes.
    bridgeRef.current
      .sendRequest("component.config.update", componentConfig ?? {})
      .catch((error) => {
        console.warn("component.config.update failed", error);
      });
  }, [componentConfig, iframeSrc, iframeLoaded]);

  useImperativeHandle(ref, () => ({
    goTo: async (params: {
      feature: string;
      focus?: string;
      extra?: string;
      params?: Record<string, any>;
    }) => {
      if (!bridgeRef.current) {
        throw new Error("Bridge not initialized");
      }
      // navigation.go is the generic route-level request shared by components.
      return bridgeRef.current.sendRequest("navigation.go", params);
    },
    request: async <TResult = unknown>(
      name: string,
      payload: Record<string, any> = {},
    ): Promise<TResult> => {
      if (!bridgeRef.current) {
        throw new Error("Bridge not initialized");
      }
      // request() exposes namespaced component-specific commands such as map.viewport.set.
      return bridgeRef.current.sendRequest(name, payload) as Promise<TResult>;
    },
  }), []);

  return (
    <iframe
      key={`${String(useRefreshToken)}-${String(suppressReferrer)}`}
      ref={setIframeRef}
      src={iframeSrc || undefined}
      className={className}
      // A short name per component, in the component's language (2.4.1, 4.1.2).
      title={componentKey ? labels[componentKey] : labels.embedded}
      lang={lang}
      onLoad={() => setIframeLoaded(true)}
      allow="geolocation; camera; microphone; fullscreen; autoplay; clipboard-write; encrypted-media; gyroscope; accelerometer; web-share; xr-spatial-tracking"
      referrerPolicy={suppressReferrer ? "no-referrer" : undefined}
    />
  );
  },
);

BridgedIframe.displayName = "BridgedIframe";
