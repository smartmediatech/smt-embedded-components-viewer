import { useEffect } from "react";
import { HashRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { AppProvider } from "./context/AppContext";
import { AppLayout } from "./components/AppLayout";
import { AuthPage } from "./pages/auth/AuthPage";
import { Challenges } from "./pages/Challenges";
import { Discover } from "./pages/Discover";
import { Rewards } from "./pages/Rewards";
import { Giveaways } from "./pages/Giveaways";
import { Marketplace } from "./pages/Marketplace";
import { Collection } from "./pages/Collection";
import { Profile } from "./pages/Profile";
import { Map } from "./pages/Map";
import { forgetDeepLinkAfterLogin, peekDeepLinkAfterLogin } from "./deepLink/deepLink";

/**
 * "/" goes to the discover page, keeping its query (a deep link's `?offer=`).
 * Every sign-in lands here, so a deep link visited while logged out continues
 * to its page from here (see keepDeepLinkThroughLogin).
 */
const Home = () => {
  const { search } = useLocation();
  const afterLogin = peekDeepLinkAfterLogin();
  useEffect(() => forgetDeepLinkAfterLogin(), []);
  return <Navigate to={afterLogin ?? { pathname: "/discover", search }} replace />;
};

function App() {
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data?.type === "REWARDS_EVENT") {
        console.log("[REWARDS_EVENT]", event.data.event, event.data.details);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);
  return (
    <HashRouter>
      <AuthProvider>
        <AppProvider>
          <Routes>
            {/* key: a fresh form when switching between log in and sign up */}
            <Route path="/login" element={<AuthPage key="login" mode="login" />} />
            <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
            <Route element={<AppLayout />}>
              <Route path="/" element={<Home />} />
              <Route path="/discover" element={<Discover />} />
              <Route path="/rewards" element={<Rewards />} />
              <Route path="/giveaways" element={<Giveaways />} />
              <Route path="/challenges" element={<Challenges />} />
              <Route path="/marketplace" element={<Marketplace />} />
              <Route path="/collection" element={<Collection />} />
              <Route path="/profile" element={<Profile />} />
              {/* key: switching maps starts fresh, without the other map's open dialog */}
              <Route path="/map" element={<Map key="legacy" />} />
              <Route path="/map-new" element={<Map key="new" variant="new" />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppProvider>
      </AuthProvider>
    </HashRouter>
  );
}

export default App;
