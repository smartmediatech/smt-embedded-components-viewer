import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { keepDeepLinkThroughLogin } from "../deepLink/deepLink";
import { AppHeader } from "./AppHeader";

export const AppLayout = () => {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  // The redirect to /login drops the route and its query: keep a deep link
  // (an offer, or a map position) so it opens after login.
  useEffect(() => {
    if (!loading && !isAuthenticated) keepDeepLinkThroughLogin(location);
  }, [loading, isAuthenticated, location]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-black">
        <div className="text-black dark:text-white text-xl font-semibold">Loading…</div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-neutral-100 dark:bg-black">
      <AppHeader />
      <main className="flex flex-col flex-1 p-4 h-full">
        <div className="flex flex-col flex-1 w-full max-w-7xl mx-auto h-full">
          <Outlet />
        </div>
      </main>
    </div>
  );
};
