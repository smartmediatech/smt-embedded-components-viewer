import {
  User,
  ApiGetUserResponse,
  ApiLoginPayload,
  ApiLoginResponse,
  ApiGetAssetProvidersResponse,
  AssetProvider,
} from "../../types/auth.types";
import type { FinishedSession } from "./redirectSignIn";
import checkJwtToken from "./checkJwtExpiration";
import { SessionEndedError, StaleSessionError } from "./errors";
import { getActiveApiBaseUrl, getActiveAppId, getActiveTenantKey, getViewerConfig, setActiveTenant } from "../../config/viewerConfig";

/**
 * Backend and app id come from the runtime config so no customer identifier
 * lives in this repo's source. Read lazily (per call, not at module scope) —
 * the config resolves before the first render, but module evaluation can
 * happen earlier.
 */
const apiBaseUrl = () => getActiveApiBaseUrl();
// Per-tenant: the id must match the publisher config the components load.
const appId = () => getActiveAppId();

// Authentication service
class AuthService {
  private ACCESS_TOKEN: string | null = null;
  private readonly REFRESH_TOKEN_KEY = "refresh_token";
  private readonly USER_KEY = "auth_user";
  /** An access token with no refresh token behind it (SMT login). */
  private readonly ACCESS_TOKEN_KEY = "access_token";
  /** The tenant the session was signed in on: its app id signs every call. */
  private readonly TENANT_KEY = "auth_tenant";
  /** Bumped whenever the session is replaced or cleared, so stale work can tell. */
  private generation = 0;
  private refreshPromise: Promise<string> | null = null;
  private sessionEndListeners = new Set<() => void>();
  private assetProvidersPromise: Promise<AssetProvider[]> | null = null;

  /**
   * Called when the session ends outside AuthContext's own logout: it expired,
   * or a component asked to clear it. AuthProvider drops its user then, so the
   * routes don't go on treating the user as signed in. Returns an unsubscribe.
   */
  onSessionEnd(listener: () => void): () => void {
    this.sessionEndListeners.add(listener);
    return () => this.sessionEndListeners.delete(listener);
  }

  /**
   * An SMT session (access token, no refresh token) belongs to this tab only:
   * it lives in sessionStorage, while a refresh-token session lives in
   * localStorage and is shared by every tab.
   */
  private isTabSession(): boolean {
    return sessionStorage.getItem(this.ACCESS_TOKEN_KEY) !== null;
  }

  /** Where this tab's session keeps its user and tenant. */
  private sessionStore(): Storage {
    return this.isTabSession() ? sessionStorage : localStorage;
  }

  /**
   * Selects the tenant of a saved session, so a reload signs its calls with
   * the right app id. Must run before the app renders.
   */
  restoreSessionTenant(): void {
    const tenant = this.sessionStore().getItem(this.TENANT_KEY);
    if (tenant && tenant in getViewerConfig().tenants) setActiveTenant(tenant);
  }

  private endSession(): void {
    this.clearSession();
    this.sessionEndListeners.forEach((listener) => listener());
  }

  /**
   * Starts a session from a finished sign-in: a platform refresh token (email
   * code, Google), or an access token (SMT login as a public client, which
   * gets no refresh token, so the session ends when the access token does).
   * Then loads the user.
   */
  async startSession(session: FinishedSession, email = ""): Promise<User> {
    this.storeSession(session, email);
    return this.fetchCurrentUser();
  }

  /** Throws if the session was replaced or cleared since `generation`. */
  private assertCurrent(generation: number): void {
    if (generation !== this.generation) throw new StaleSessionError();
  }

  /**
   * Email and password against the platform (`/v1/user/login`), signed with
   * the tenant's app id. Needs no tenant config, unlike the other methods.
   */
  async loginWithPassword(email: string, password: string): Promise<FinishedSession> {
    const payload: ApiLoginPayload = { token: email, token_type: "email", auth_data: { password } };
    let response: Response;
    try {
      response = await fetch(`${apiBaseUrl()}/v1/user/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "App-Id": appId() },
        body: JSON.stringify(payload),
      });
    } catch {
      throw new Error("Couldn't reach the sign-in service. Check your connection and try again.");
    }
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { message?: unknown };
      throw new Error(typeof data.message === "string" && data.message ? data.message : "Invalid email or password.");
    }
    const data: ApiLoginResponse = await response.json();
    return {
      kind: "access",
      accessToken: data.payload.access_token.token,
      expiresIn: data.payload.access_token.expires_in,
      refreshToken: data.payload.refresh_token.token,
    };
  }

  /** Keeps the tokens without loading the user (AuthProvider loads it on mount). */
  storeSession(session: FinishedSession, email = ""): void {
    this.clearTabSession();
    if (session.refreshToken) {
      // Replaces the session shared by all tabs.
      this.clearSharedSession();
      localStorage.setItem(this.REFRESH_TOKEN_KEY, session.refreshToken);
    } else if (session.kind === "access") {
      // SMT: this tab only, so other tabs keep their sessions. Kept in
      // sessionStorage so a reload doesn't sign the user out.
      sessionStorage.setItem(this.ACCESS_TOKEN_KEY, session.accessToken);
    }
    if (session.kind === "access") this.ACCESS_TOKEN = session.accessToken;
    this.generation += 1;
    const store = this.sessionStore();
    store.setItem(this.USER_KEY, JSON.stringify({ email }));
    store.setItem(this.TENANT_KEY, getActiveTenantKey());
  }

  async logout(): Promise<void> {
    try {
      // Call logout endpoint to invalidate tokens on server
      await this.smtFetch(`${apiBaseUrl()}/v1/user/logout`, {
        method: "POST",
      });
    } catch (error) {
      // Continue with local logout even if API call fails
      console.error("Logout API call failed:", error);
    } finally {
      this.endSession();
    }
  }

  /**
   * Ends this tab's session. An SMT session is cleared from this tab only, so
   * it can't remove the session another tab signed in with email or Google.
   */
  clearSession(): void {
    const tabOnly = this.isTabSession();
    this.clearTabSession();
    if (!tabOnly) this.clearSharedSession();
    this.generation += 1;
  }

  private clearTabSession(): void {
    this.ACCESS_TOKEN = null;
    this.assetProvidersPromise = null;
    sessionStorage.removeItem(this.ACCESS_TOKEN_KEY);
    sessionStorage.removeItem(this.USER_KEY);
    sessionStorage.removeItem(this.TENANT_KEY);
  }

  private clearSharedSession(): void {
    localStorage.removeItem(this.REFRESH_TOKEN_KEY);
    localStorage.removeItem(this.USER_KEY);
    localStorage.removeItem(this.TENANT_KEY);
  }

  getCurrentUser(): User | null {
    const userStr = this.sessionStore().getItem(this.USER_KEY);
    if (!userStr) return null;

    try {
      return JSON.parse(userStr);
    } catch {
      return null;
    }
  }

  getToken(): string | null {
    return this.ACCESS_TOKEN ?? sessionStorage.getItem(this.ACCESS_TOKEN_KEY);
  }

  getRefreshToken(): string | null {
    // A tab signed in with SMT (access token only) stays that session even if
    // another tab later signs in someone else and writes a refresh token:
    // mixing the two would show one user and hand components the other.
    if (sessionStorage.getItem(this.ACCESS_TOKEN_KEY)) return null;
    return localStorage.getItem(this.REFRESH_TOKEN_KEY);
  }

  isAuthenticated(): boolean {
    const refresh = this.getRefreshToken();
    // Make sure remaining user session is at least 5 min
    if (refresh) return checkJwtToken(refresh, 5 * 60 * 1000);
    // An access-token-only session (SMT login) lasts as long as its token.
    return checkJwtToken(this.getToken(), 60 * 1000);
  }

  async refreshAccessToken(): Promise<string> {
    // If there's already a refresh in progress, return that promise
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    // Create a new refresh promise
    this.refreshPromise = this.performRefresh();

    try {
      const token = await this.refreshPromise;
      return token;
    } finally {
      // Clear the promise after completion (success or failure)
      this.refreshPromise = null;
    }
  }

  private async performRefresh(): Promise<string> {
    const refreshToken = this.getRefreshToken();

    // Check if refresh token has expired before making network request
    if (!checkJwtToken(refreshToken)) {
      throw new SessionEndedError("Refresh token has expired");
    }

    try {
      const response = await fetch(`${apiBaseUrl()}/v1/access_token`, {
        method: "POST",
        headers: {
          "App-Id": appId(),
          Authorization: `Bearer ${refreshToken ?? ""}`,
        },
        cache: "no-store",
      });

      if (response.status === 401) {
        // Unauthorized (invalid refresh token or app id mismatch)
        throw new SessionEndedError(
          "Unauthorized: Invalid refresh token or app ID mismatch",
        );
      }

      if (!response.ok) {
        throw new Error("Failed to refresh access token");
      }

      const json: Record<string, any> = await response.json();
      const payload = json.payload as { access_token: { token: string } };
      const newAccessToken = payload.access_token.token;

      // Update stored access token
      this.ACCESS_TOKEN = newAccessToken;

      return newAccessToken;
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error("Failed to refresh access token");
    }
  }

  async getAccessToken(): Promise<string> {
    let accessToken = this.getToken();

    // Check if access token is valid
    if (!accessToken || !checkJwtToken(accessToken)) {
      if (!this.getRefreshToken()) {
        // An access-token-only session (SMT login) can't be renewed.
        this.endSession();
        throw new SessionEndedError();
      }
      // Access token is invalid or expired, refresh it
      try {
        accessToken = await this.refreshAccessToken();
      } catch (error) {
        // A network error may pass; an expired or rejected refresh token won't.
        if (error instanceof SessionEndedError) this.endSession();
        throw new Error("Failed to refresh access token. Please login again.");
      }
    }

    return accessToken;
  }

  async smtFetch(url: string, options?: RequestInit): Promise<Response> {
    const accessToken = await this.getAccessToken();

    // Merge headers with App-Id and Authorization
    const headers = {
      ...options?.headers,
      "App-Id": appId(),
      Authorization: `Bearer ${accessToken}`,
    };

    // Perform the fetch with the updated headers
    const response = await fetch(url, {
      ...options,
      headers,
    });

    return response;
  }

  /**
   * Loads the signed-in user. Throws {@link StaleSessionError}, and stores
   * nothing, if the session was replaced or cleared while the call ran.
   */
  async fetchCurrentUser(): Promise<User> {
    const generation = this.generation;
    try {
      const response = await this.smtFetch(`${apiBaseUrl()}/v1/user`);
      this.assertCurrent(generation);

      if (!response.ok) {
        throw new Error("Failed to fetch user");
      }

      const data: ApiGetUserResponse = await response.json();
      this.assertCurrent(generation);

      // Get email from stored user or use empty string as fallback
      const store = this.sessionStore();
      const storedUserStr = store.getItem(this.USER_KEY);
      let email = "";
      if (storedUserStr) {
        try {
          const storedUser = JSON.parse(storedUserStr);
          email = storedUser.email || "";
        } catch {
          // Ignore parse errors
        }
      }

      // Transform API response to our User type (same way as login)
      const user: User = {
        id: data.payload.id,
        email: email,
        name:
          `${data.payload.properties.first_name || ""} ${data.payload.properties.last_name || ""}`.trim() ||
          "User",
        firstName: data.payload.properties.first_name,
        lastName: data.payload.properties.last_name,
        avatarUri: await this.signAssetUrl(data.payload.properties.avatar_uri),
      };
      // Signing the avatar is another request: the session may have changed.
      this.assertCurrent(generation);

      // Update stored user
      store.setItem(this.USER_KEY, JSON.stringify(user));

      return user;
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error("Failed to fetch current user");
    }
  }

  /**
   * The CDNs that need signed requests, read once per session. A failure
   * isn't cached, so the next call tries again.
   */
  private getAssetProviders(): Promise<AssetProvider[]> {
    if (!this.assetProvidersPromise) {
      this.assetProvidersPromise = this.smtFetch(`${apiBaseUrl()}/v1/user/asset_providers`)
        .then(async (response) => {
          if (!response.ok) throw new Error("Failed to fetch asset providers");
          const data: ApiGetAssetProvidersResponse = await response.json();
          return data.payload.asset_provider ?? [];
        })
        .catch((error) => {
          this.assetProvidersPromise = null;
          throw error;
        });
    }
    return this.assetProvidersPromise;
  }

  /**
   * Adds the CDN signature to an asset URL (e.g. the avatar), the way the
   * components' asset provider does. Without it the CDN answers 403
   * MissingKey. URLs on other hosts, or when providers can't be read, are
   * returned unchanged.
   */
  async signAssetUrl(url: string | undefined): Promise<string | undefined> {
    if (!url) return url;

    let providers: AssetProvider[];
    try {
      providers = await this.getAssetProviders();
    } catch (error) {
      console.error("Failed to fetch asset providers:", error);
      return url;
    }

    let hostname: string;
    try {
      hostname = new URL(url).hostname;
    } catch {
      return url;
    }

    const provider = providers.find((p) => {
      try {
        return new URL(p.uri).hostname === hostname;
      } catch {
        return false;
      }
    });
    if (!provider) return url;

    const query = Object.entries(provider.descriptor)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
      .join("&");
    return `${url}${url.includes("?") ? "&" : "?"}${query}`;
  }
}

export const authService = new AuthService();
