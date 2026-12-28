import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useUploadPharmacyDocument } from '@/hooks/use-pharmacy';
import { useToast } from '@/hooks/use-toast';
import { DOCUMENT_ACCEPT, DOCUMENT_TYPES, documentFileProblem } from '@/lib/pharmacy-registration';
import type { DocumentType, MyPharmacy } from '@/types';

interface PharmacyDocumentsProps {
  documents: MyPharmacy['documents'];
  onUploaded: () => void;
}

export function PharmacyDocuments({ documents, onUploaded }: PharmacyDocumentsProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const upload = useUploadPharmacyDocument();
  const inputRef = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<DocumentType>('PHARMACY_LICENSE');
  const [error, setError] = useState('');

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = documentFileProblem(file);
    if (problem) {
      setError(t(problem));
      return;
    }
    setError('');
    try {
      await upload.mutateAsync({ file, type });
      toast({ description: t('pharmacyRegister.uploaded') });
      onUploaded();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="space-y-3 rounded-[var(--radius-md)] border border-border-subtle p-4" data-testid="pharmacy-documents">
      <div>
        <h2 className="font-semibold">{t('pharmacyRegister.documentsTitle')}</h2>
        <p className="text-sm text-text-secondary">{t('pharmacyRegister.documentsHint')}</p>
      </div>

      {documents.length === 0 ? (
        <p className="text-sm text-text-secondary">{t('pharmacyRegister.noDocuments')}</p>
      ) : (
        <ul className="space-y-2">
          {documents.map((doc) => (
            <li key={doc.id}>
              <a
                href={doc.fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-primary hover:underline"
              >
                <FileText className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate">{doc.fileName}</span>
                <span className="shrink-0 text-text-secondary">{t(`pharmacyRegister.types.${doc.type}`)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}

      <div>
        <Label htmlFor="document-type">{t('pharmacyRegister.documentType')}</Label>
        <select
          id="document-type"
          className="mt-1 h-11 w-full rounded-[var(--radius-md)] border border-border-subtle bg-surface-base px-3 text-sm"
          value={type}
          onChange={(e) => setType(e.target.value as DocumentType)}
        >
          {DOCUMENT_TYPES.map((value) => (
            <option key={value} value={value}>{t(`pharmacyRegister.types.${value}`)}</option>
          ))}
        </select>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={DOCUMENT_ACCEPT}
        className="hidden"
        onChange={(e) => void handleFile(e)}
        data-testid="pharmacy-document-input"
        aria-label={t('pharmacyRegister.upload')}
      />
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      <Button
        type="button"
        variant="secondary"
        className="w-full"
        loading={upload.isPending}
        onClick={() => inputRef.current?.click()}
      >
        <Upload className="h-4 w-4" aria-hidden />
        {upload.isPending ? t('pharmacyRegister.uploading') : t('pharmacyRegister.upload')}
      </Button>
    </section>
  );
}
