import { useEffect, useRef } from "react";
import {
  BridgedIframe,
  BridgedIframeHandle,
} from "../components/BridgedIframe";
import { CardModal } from "../components/CardModal";
import { useCardModal } from "../components/useCardModal";
import { useApp } from "../context/AppContext";

export const Giveaways = () => {
  const { smartComponentsHost, setCurrentIframeUrl, appendUrlParams, bootMode } = useApp();
  const iframeRef = useRef<BridgedIframeHandle>(null);
  const { onNavigation, modal } = useCardModal("giveaways");

  const src = appendUrlParams(`${smartComponentsHost}/giveaways/`);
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
