import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { CardModal, CardModalView, LIST_PAGES, cardModalRequest } from "./CardModal";
import { useOfferDeepLink } from "../deepLink/deepLink";

type ListPageName = (typeof LIST_PAGES)[number];

type CardModalOptions = {
  /**
   * Page-specific handling for a navigation.go the hook does not handle
   * itself (from the list, or from the modal), e.g. switching to another page.
   */
  onListNavigation?: (feature: string, focus?: string) => void;
};

/**
 * The card modal of a list page: one modal that shows a card, reward or
 * wearable, opened from a click in the list, a request from the modal, or a
 * deep link (`?offer=<n>`, see src/deepLink/deepLink.ts).
 *
 * Returns the list iframe's `onNavigation`, and `modal`: undefined while the
 * modal is closed, otherwise the props for `<CardModal>`.
 */
export function useCardModal(origin: ListPageName, options: CardModalOptions = {}) {
  const [view, setView] = useState<CardModalView>();
  const onListNavigationRef = useRef(options.onListNavigation);
  useEffect(() => {
    onListNavigationRef.current = options.onListNavigation;
  }, [options.onListNavigation]);

  // From the list: open a card, reward or wearable; "discover" closes the modal.
  const onNavigation = useCallback(async (feature: string, focus?: string) => {
    const request = cardModalRequest(feature, focus);
    if (request && request !== "close") {
      setView(request);
    } else if (feature === "discover") {
      setView(undefined);
    } else {
      onListNavigationRef.current?.(feature, focus);
    }
    return undefined;
  }, []);

  // From the modal: another view, or close when the card asks for a list page
  // (its origin); anything else gets the list's handling and leaves the modal open.
  const onModalNavigation = useCallback(async (feature: string, focus?: string) => {
    const request = cardModalRequest(feature, focus);
    if (request === "close") {
      setView(undefined);
    } else if (request) {
      setView(request);
      return undefined;
    }
    return onNavigation(feature, focus);
  }, [onNavigation]);

  useOfferDeepLink(useCallback((offer: string) => setView({ type: "card", offer }), []));

  const onClose = useCallback(() => setView(undefined), []);
  const modal = useMemo<ComponentProps<typeof CardModal> | undefined>(
    () => (view ? { view, origin, onNavigation: onModalNavigation, onClose } : undefined),
    [view, origin, onModalNavigation, onClose],
  );

  return { onNavigation, modal };
}
