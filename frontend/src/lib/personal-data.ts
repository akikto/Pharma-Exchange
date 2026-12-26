import { LOCAL_DB_KEYS, removeLocalJson } from '@/lib/local-db';
import { queryClient } from '@/lib/query-client';
import { useWatchlistStore } from '@/stores/watchlist-store';

/** Remove everything cached for the signed-in user, so the next person on this device cannot see it. */
export async function clearPersonalData(): Promise<void> {
  queryClient.clear();
  useWatchlistStore.setState({ medicineIds: [] });
  await Promise.allSettled([
    LOCAL_DB_KEYS.listingDraft,
    LOCAL_DB_KEYS.watchlistCache,
    LOCAL_DB_KEYS.priceAlertsCache,
    LOCAL_DB_KEYS.triggeredAlertsCache,
    LOCAL_DB_KEYS.recentSearches,
  ].map(removeLocalJson));
}
