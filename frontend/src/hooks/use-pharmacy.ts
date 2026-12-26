import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import type { DocumentType, MyPharmacy, Pharmacy, PharmacyProfile } from '@/types';

export function usePharmacyProfile(id?: string) {
  return useQuery({
    queryKey: ['pharmacy', id],
    queryFn: () => apiClient.get<PharmacyProfile>(`/pharmacies/${id}`),
    enabled: !!id,
  });
}

export function useDemoShops() {
  return useQuery({
    queryKey: ['pharmacy', 'demo-shops'],
    queryFn: () => apiClient.get<Pharmacy[]>('/pharmacies/demo-shops'),
  });
}

export function useMyPharmacy(enabled: boolean) {
  return useQuery({
    queryKey: ['pharmacy', 'me'],
    queryFn: () => apiClient.get<MyPharmacy>('/pharmacies/me'),
    enabled,
  });
}

export function useUploadPharmacyDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, type }: { file: File; type: DocumentType }) => {
      const uploaded = await apiClient.upload<{ url: string; fileName: string }>('/upload/document', file);
      return apiClient.post('/pharmacies/documents', { type, fileUrl: uploaded.url, fileName: uploaded.fileName });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pharmacy', 'me'] }),
  });
}
