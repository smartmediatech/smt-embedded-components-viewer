import { useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  BridgedIframe,
  BridgedIframeHandle,
} from "../components/BridgedIframe";
import { CardModal } from "../components/CardModal";
import { useCardModal } from "../components/useCardModal";
import { useApp } from "../context/AppContext";

export const Discover = () => {
  const { smartComponentsHost, setCurrentIframeUrl, appendUrlParams, bootMode } = useApp();
  const iframeRef = useRef<BridgedIframeHandle>(null);
  const navigate = useNavigate();
  // Discover links to the challenges, rewards, marketplace and collection pages.
  const onListNavigation = useCallback(
    (feature: string, focus?: string) => {
      if (feature === "challenges" || feature === "rewards" || feature === "collection") {
        navigate(`/${feature}`);
      } else if (feature === "marketplace") {
        navigate(focus ? `/marketplace?focusItem=${encodeURIComponent(focus)}` : "/marketplace");
      }
    },
    [navigate],
  );
  const { onNavigation, modal } = useCardModal("discover", { onListNavigation });

  const src = appendUrlParams(`${smartComponentsHost}/discover/`);
  useEffect(() => {
    setCurrentIframeUrl(src);
    return () => setCurrentIframeUrl(null);
  }, [src, setCurrentIframeUrl]);

  return (
    <>
      <BridgedIframe
        ref={iframeRef}
        src={src}
        className="w-full h-full border-0 grow"
        onNavigation={onNavigation}
        sizeToContent
        useRefreshToken={bootMode === "refresh-token"}
      />

      {modal && <CardModal {...modal} />}
    </>
  );
};
