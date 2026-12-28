import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import { countryName } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth-store';

export interface CountryOption {
  code: string;
  currency: string;
  name: string;
}

/** Countries a pharmacy can register in, sorted by name. */
export function useCountries() {
  const query = useQuery({
    queryKey: ['countries'],
    queryFn: () => apiClient.get<{ data: { code: string; currency: string }[] }>('/pharmacies/countries'),
    staleTime: Infinity,
  });
  const countries = useMemo<CountryOption[]>(
    () => (query.data?.data ?? [])
      .map((row) => ({ ...row, name: countryName(row.code) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    [query.data],
  );
  return { countries, isError: query.isError, refetch: query.refetch };
}

export function useSetMyCountry() {
  const qc = useQueryClient();
  const fetchProfile = useAuthStore((s) => s.fetchProfile);
  return useMutation({
    mutationFn: (country: string) => apiClient.patch('/pharmacies/me/country', { country }),
    onSuccess: async () => {
      await fetchProfile();
      await qc.invalidateQueries();
    },
  });
}
