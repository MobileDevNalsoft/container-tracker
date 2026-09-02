// Route: /track/:containerNumber (AppRoutes.trackDeepLink) — the entry point
// for another application embedding this one. It never renders any UI of
// its own: it fires the exact same submitTrack() the search box's submit
// button calls, then hands off to the index route, where the newly-added
// request card resolves and (for a real container) LiveRequestCard's own
// effect carries the user the rest of the way to the live detail page.
import { useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router';
import { AppRoutes } from '@/shared/navigation/routes';
import { LoadingState } from '@/shared/ui/Spinner';
import { useTrackingStore } from '../store/tracking-store';

export function TrackDeepLinkPage(): React.ReactElement {
  const { containerNumber } = useParams<{ containerNumber: string }>();
  const navigate = useNavigate();
  const submitTrack = useTrackingStore((s) => s.submitTrack);
  // React 18 StrictMode double-invokes effects in dev — without this guard
  // a single deep link would submit the same number twice.
  const firedOnce = useRef(false);

  useEffect(() => {
    if (!containerNumber || firedOnce.current) return;
    firedOnce.current = true;
    submitTrack(
      containerNumber,
      (containerId) => {
        navigate(AppRoutes.trackingDetail(containerId));
      },
      null,
    );
    navigate(AppRoutes.root, { replace: true });
  }, [containerNumber, navigate, submitTrack]);

  return <LoadingState />;
}
