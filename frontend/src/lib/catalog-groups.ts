import type { Listing } from '@/types';

export function isRenderableListing(listing: Listing | null | undefined): listing is Listing {
  return Boolean(listing?.id && listing.medicine?.id && listing.pharmacy?.id);
}

export interface CatalogGroup {
  key: string;
  /** Set when the sellers' country is known; offers from different countries are never compared. */
  country?: string;
  currency?: string | null;
  medicineId: string;
  medicineName: string;
  company: string;
  packSize: string;
  listings: Listing[];
  sellerCount: number;
  bestPrice: number;
  bestListingId: string;
}

export function groupListingsByMedicine(listings: Listing[]): CatalogGroup[] {
  const map = new Map<string, Listing[]>();

  for (const listing of listings) {
    if (!isRenderableListing(listing)) continue;
    const key = `${listing.medicine.id}:${listing.pharmacy.country ?? ''}`;
    const existing = map.get(key) ?? [];
    existing.push(listing);
    map.set(key, existing);
  }

  return Array.from(map.entries()).map(([key, groupListings]) => {
    const sorted = [...groupListings].sort(
      (a, b) => Number(a.finalPrice) - Number(b.finalPrice),
    );
    const best = sorted[0]!;
    return {
      key,
      country: best.pharmacy.country ?? undefined,
      currency: best.pharmacy.currency,
      medicineId: best.medicine.id,
      medicineName: best.medicine.name,
      company: best.medicine.company,
      packSize: best.medicine.packSize,
      listings: sorted,
      sellerCount: new Set(sorted.map((l) => l.pharmacy?.id).filter(Boolean)).size,
      bestPrice: Number(best.finalPrice),
      bestListingId: best.id,
    };
  }).sort((a, b) => a.medicineName.localeCompare(b.medicineName));
}

export function filterListingsByQuery(listings: Listing[], query: string): Listing[] {
  const q = query.trim().toLowerCase();
  if (!q) return listings.filter(isRenderableListing);
  return listings.filter((l) => {
    if (!isRenderableListing(l)) return false;
    const m = l.medicine;
    return (
      m.name.toLowerCase().includes(q)
      || m.company.toLowerCase().includes(q)
      || (m.genericName?.toLowerCase().includes(q) ?? false)
      || (m.brandName?.toLowerCase().includes(q) ?? false)
    );
  });
}

export function filterListingsNearby(listings: Listing[], city?: string): Listing[] {
  if (!city) return listings;
  const normalized = city.toLowerCase();
  return listings.filter((l) => l.pharmacy.city?.toLowerCase() === normalized);
}
