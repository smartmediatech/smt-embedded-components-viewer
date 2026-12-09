import type { ComponentProps } from "react";
import { BridgedIframe } from "./BridgedIframe";
import { ComponentModal } from "./ComponentModal";
import { useApp } from "../context/AppContext";
import { useA11yLabels } from "../i18n/a11yLabels";

/**
 * What the modal over a list page shows: a card, reward or wearable by id (a
 * click in the list, or a request from the modal), or a card by offer number
 * (a deep link, see src/deepLink/deepLink.ts).
 */
export type CardModalView =
  | { type: "card" | "reward" | "wearable"; id: string }
  | { type: "card"; offer: string };

/** The pages that list offers and open them in a card modal. */
export const LIST_PAGES = ["discover", "rewards", "challenges", "giveaways"] as const;

// navigation.go features from the modal's component that show another view in
// the modal.
const VIEWS: Record<string, "card" | "reward" | "wearable"> = {
  engaged: "card",
  reward: "reward",
  "ar-face-filter": "wearable",
};

/**
 * What a navigation.go from the modal's component does to the modal: show
 * another view, "close" when it asks for a list page (the card's origin: done,
 * or a deep link with nothing to show), or undefined to leave the modal alone
 * (e.g. a face's share or send action, or the scanner) and let the page's
 * usual handling run.
 */
export function cardModalRequest(feature: string, focus?: string): CardModalView | "close" | undefined {
  const type = VIEWS[feature];
  if (type && focus) return { type, id: focus };
  if ((LIST_PAGES as readonly string[]).includes(feature)) return "close";
  return undefined;
}

type CardModalProps = {
  view: CardModalView;
  /** The list page the modal sits on, passed to the component as `origin`. */
  origin: (typeof LIST_PAGES)[number];
  onNavigation: ComponentProps<typeof BridgedIframe>["onNavigation"];
  onClose: () => void;
};

/** The modal a list page opens a card, reward or wearable in. */
export const CardModal = ({ view, origin, onNavigation, onClose }: CardModalProps) => {
  const { smartComponentsHost, appendUrlParams, bootMode } = useApp();
  const { labels } = useA11yLabels();
  const src =
    "offer" in view
      ? appendUrlParams(`${smartComponentsHost}/card/`, { offer: view.offer, origin })
      : appendUrlParams(`${smartComponentsHost}/${view.type}/?id=${view.id}&origin=${origin}`);
  return (
    <ComponentModal label={labels[view.type]} onClose={onClose}>
      <BridgedIframe
        // A new iframe per kind of view, as each kind is its own component.
        key={view.type}
        src={src}
        className="w-full h-full rounded-lg shadow-2xl border-0"
        onNavigation={onNavigation}
        useRefreshToken={bootMode === "refresh-token"}
      />
    </ComponentModal>
  );
};
