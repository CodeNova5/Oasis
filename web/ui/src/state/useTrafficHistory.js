import { useEffect, useState } from "react";
import { getTrafficHistory as requestTrafficHistory, isAvailable } from "../bridge/client.js";
import {
  getTrafficHistory as getPreviewHistory,
} from "../data/trafficHistoryPreview.js";
import { normalizeTrafficHistory } from "../data/trafficHistoryNative.js";

/**
 * One period of Traffic history.
 *
 * In the desktop app this reads `traffic.history`; a missing native service, a
 * failed request, or a bridge that is not running falls back to the labelled
 * preview model. `source` lets the page say which one it is showing instead of
 * presenting sample bytes as measured traffic.
 */
export function useTrafficHistory(periodId) {
  const nativeAvailable = isAvailable();
  const [state, setState] = useState(() => ({
    period: nativeAvailable ? null : getPreviewHistory(periodId),
    source: nativeAvailable ? "loading" : "preview",
    error: "",
  }));

  useEffect(() => {
    let cancelled = false;

    if (!nativeAvailable) {
      setState({ period: getPreviewHistory(periodId), source: "preview", error: "" });
      return undefined;
    }

    setState({ period: null, source: "loading", error: "" });

    requestTrafficHistory(periodId)
      .then((payload) => {
        if (cancelled) return;
        const normalized = normalizeTrafficHistory(payload);
        if (!normalized) {
          setState({ period: null, source: "unavailable", error: "" });
          return;
        }
        setState({ period: normalized, source: "native", error: "" });
      })
      .catch((error) => {
        if (cancelled) return;
        setState({
          period: getPreviewHistory(periodId),
          source: "preview",
          error: error?.message || "The native Activity service did not answer.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [nativeAvailable, periodId]);

  return state;
}
