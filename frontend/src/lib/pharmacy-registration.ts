import type { DocumentType, MyPharmacy } from '@/types';

export const DOCUMENT_TYPES: DocumentType[] = ['PHARMACY_LICENSE', 'GST_CERTIFICATE', 'PAN_CARD', 'OTHER'];
export const DOCUMENT_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
/** Vercel rejects request bodies above 4.5 MB before they reach the API. */
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;

export interface PharmacyFormValues {
  name: string;
  licenseNumber: string;
  address: string;
  city: string;
  district: string;
  postalCode: string;
  country: string;
  description: string;
}

export function pharmacyToFormValues(pharmacy?: MyPharmacy | null): PharmacyFormValues {
  return {
    name: pharmacy?.name ?? '',
    licenseNumber: pharmacy?.licenseNumber ?? '',
    address: pharmacy?.address ?? '',
    city: pharmacy?.city ?? '',
    district: pharmacy?.district ?? '',
    postalCode: pharmacy?.postalCode ?? '',
    country: pharmacy?.country ?? '',
    description: pharmacy?.description ?? '',
  };
}

/** Returns the i18n key of the problem, or null when the file can be uploaded. */
export function documentFileProblem(file: File): string | null {
  if (!DOCUMENT_ACCEPT.split(',').includes(file.type)) return 'pharmacyRegister.fileType';
  if (file.size > MAX_DOCUMENT_BYTES) return 'pharmacyRegister.fileTooLarge';
  return null;
}
