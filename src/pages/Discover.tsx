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
  // Discover links to the challenges and rewards pages.
  const onListNavigation = useCallback(
    (feature: string) => {
      if (feature === "challenges" || feature === "rewards") navigate(`/${feature}`);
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
        className="w-full h-full rounded-lg shadow-lg border-0 grow"
        onNavigation={onNavigation}
        sizeToContent
        useRefreshToken={bootMode === "refresh-token"}
      />

      {modal && <CardModal {...modal} />}
    </>
  );
};
