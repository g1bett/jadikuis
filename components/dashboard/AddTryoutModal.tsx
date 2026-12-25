'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  FileText,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { PendingImageCrop, Tryout } from '@/types/examify';
import { cropPendingImagesFromFile } from '@/lib/client/crop-question-images';
import { Segmented } from '@/components/ui/Primitives';
import { useDashboard } from './DashboardContext';

interface AddTryoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (tryout: Tryout, remainingCredits: number | null) => void;
}

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  DOCX_MIME_TYPE,
]);
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.docx'];

function isSupportedUploadFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase().trim();
  if (ALLOWED_MIME_TYPES.has(mime)) return true;
  const name = (file.name || '').toLowerCase().trim();
  return ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext));
}

interface GenerateDonePayload {
  tryout: Tryout;
  remainingCredits: number | null;
  pendingCrops?: PendingImageCrop[];
}

const SAMPLE_RAW_EXAM_TEXT = `1. Jika 2x + 5 = 17, maka nilai x adalah...
A. 4
B. 5
C. 6
D. 7
E. 8
Kunci: C

2. Pilih pernyataan yang benar mengenai sifat cahaya! (Jawaban lebih dari satu)
A. Cahaya dapat dipantulkan
B. Cahaya membutuhkan medium untuk merambat
C. Cahaya dapat dibiaskan
D. Cahaya merupakan gelombang elektromagnetik

3. Ibu kota negara Jepang adalah...`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AddTryoutModal({
  isOpen,
  onClose,
  onCreated,
}: AddTryoutModalProps) {
  const { credits, openTopUpModal, showToast } = useDashboard();

  const [activeTab, setActiveTab] = useState<'file' | 'text'>('file');
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [rawQuestionText, setRawQuestionText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progressMessage, setProgressMessage] = useState(
    'Menyiapkan dokumen soal...'
  );
  const [progressMeta, setProgressMeta] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setActiveTab('file');
      setUploadedFile(null);
      setRawQuestionText('');
      setErrorMessage(null);
      setIsDragging(false);
      setIsGenerating(false);
      setProgressMessage('Menyiapkan dokumen soal...');
      setProgressMeta(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || isGenerating) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isGenerating, onClose]);

  if (!isOpen) return null;

  const validateAndSelectFile = (file: File | null) => {
    setErrorMessage(null);
    if (!file) {
      setUploadedFile(null);
      return;
    }
    if (!isSupportedUploadFile(file)) {
      setErrorMessage(
        'Format file tidak didukung. Gunakan JPG, PNG, WEBP, PDF, atau DOCX.'
      );
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setErrorMessage('Ukuran file maksimal 5 MB.');
      return;
    }
    setUploadedFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    validateAndSelectFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedText = rawQuestionText.trim();
    if (!uploadedFile && !trimmedText) {
      setErrorMessage('Unggah file soal atau tempel teks soal terlebih dahulu.');
      return;
    }

    if (uploadedFile && uploadedFile.size > MAX_FILE_SIZE) {
      setErrorMessage('Ukuran file maksimal 5 MB.');
      return;
    }

    if (credits < 1) {
      showToast('Kuota kamu habis. Silakan beli kuota terlebih dahulu.', 'error');
      onClose();
      openTopUpModal();
      return;
    }

    setIsGenerating(true);
    setProgressMessage('Menyiapkan dokumen soal...');
    setProgressMeta(null);

    try {
      let storagePath: string | null = null;

      // 1. Upload file directly to Supabase Storage via Signed URL (bypasses 4.5 MB body limit)
      if (uploadedFile) {
        setProgressMessage('Mengunggah file ke penyimpanan cloud...');
        const urlRes = await fetch('/api/tryout/upload-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: uploadedFile.name,
            mimeType: uploadedFile.type || 'application/octet-stream',
            fileSize: uploadedFile.size,
          }),
        });

        const urlData = await urlRes.json().catch(() => null);

        if (urlRes.status === 402) {
          showToast(
            urlData?.error ||
              'Kuota kamu habis. Silakan beli kuota terlebih dahulu.',
            'error'
          );
          onClose();
          openTopUpModal();
          return;
        }

        if (!urlRes.ok || !urlData?.signedUrl || !urlData?.path) {
          const msg =
            urlData?.error ||
            'Gagal menyiapkan unggahan file. Silakan coba lagi.';
          setErrorMessage(msg);
          showToast(msg, 'error');
          return;
        }

        const putRes = await fetch(urlData.signedUrl as string, {
          method: 'PUT',
          headers: {
            'Content-Type': uploadedFile.type || 'application/octet-stream',
          },
          body: uploadedFile,
        });

        if (!putRes.ok) {
          const msg =
            'Gagal mengunggah file ke penyimpanan. Silakan coba lagi.';
          setErrorMessage(msg);
          showToast(msg, 'error');
          return;
        }

        storagePath = urlData.path as string;
      }

      // 2. Call /api/tryout/generate with SSE streaming for real-time progress
      setProgressMessage('Memulai ekstraksi soal dengan AI...');
      const res = await fetch('/api/tryout/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          storagePath,
          fileName: uploadedFile?.name ?? '',
          mimeType: uploadedFile?.type ?? '',
          rawText: trimmedText,
        }),
      });

      const responseContentType = (
        res.headers.get('content-type') || ''
      ).toLowerCase();

      let donePayload: GenerateDonePayload | null = null;

      if (responseContentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let streamError: { error: string; status: number } | null = null;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const rawEvents = buffer.split('\n\n');
          buffer = rawEvents.pop() ?? '';

          for (const rawEvent of rawEvents) {
            const lines = rawEvent.split('\n');
            let eventName = 'message';
            let dataStr = '';
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataStr += line.slice(5).trim();
              }
            }
            if (!dataStr) continue;

            try {
              const payload = JSON.parse(dataStr);
              if (eventName === 'progress') {
                if (typeof payload.message === 'string') {
                  setProgressMessage(payload.message);
                }
                if (
                  typeof payload.current === 'number' &&
                  typeof payload.total === 'number' &&
                  payload.total > 1
                ) {
                  setProgressMeta({
                    current: payload.current,
                    total: payload.total,
                  });
                }
              } else if (eventName === 'done') {
                donePayload = payload as GenerateDonePayload;
              } else if (eventName === 'error') {
                streamError = {
                  error:
                    typeof payload.error === 'string'
                      ? payload.error
                      : 'AI gagal memproses soal.',
                  status:
                    typeof payload.status === 'number' ? payload.status : 502,
                };
              }
            } catch {
              // Ignore malformed SSE chunk
            }
          }
        }

        if (streamError) {
          if (streamError.status === 402) {
            showToast(streamError.error, 'error');
            onClose();
            openTopUpModal();
            return;
          }
          setErrorMessage(streamError.error);
          showToast(streamError.error, 'error');
          return;
        }
      } else {
        const data = await res.json().catch(() => null);
        if (res.status === 402) {
          showToast(
            data?.error ||
              'Kuota kamu habis. Silakan beli kuota terlebih dahulu.',
            'error'
          );
          onClose();
          openTopUpModal();
          return;
        }
        if (!res.ok || !data?.tryout) {
          const msg =
            data?.error ||
            'Gagal memproses soal dengan AI. Silakan coba lagi.';
          setErrorMessage(msg);
          showToast(msg, 'error');
          return;
        }
        donePayload = data as GenerateDonePayload;
      }

      if (!donePayload?.tryout) {
        const msg = 'Gagal memproses soal dengan AI. Silakan coba lagi.';
        setErrorMessage(msg);
        showToast(msg, 'error');
        return;
      }

      let finalTryout = donePayload.tryout;
      const pendingCrops = Array.isArray(donePayload.pendingCrops)
        ? donePayload.pendingCrops
        : [];

      // 3. Refine & crop detected diagrams / option images from PDF or photo and upload to Storage
      if (uploadedFile && pendingCrops.length > 0) {
        setProgressMeta(null);
        setProgressMessage(
          `Menyempurnakan posisi crop ${pendingCrops.length} gambar diagram...`
        );
        try {
          const croppedItems = await cropPendingImagesFromFile(
            uploadedFile,
            pendingCrops,
            {
              questions: finalTryout.questions,
              onProgress: setProgressMessage,
            }
          );
          if (croppedItems.length > 0) {
            setProgressMessage(
              `Mengunggah ${croppedItems.length} gambar diagram soal...`
            );
            const imgFormData = new FormData();
            imgFormData.append('tryoutId', finalTryout.id);
            const manifest = croppedItems.map((item, idx) => {
              const field = `crop_${idx}`;
              const ext = item.blob.type === 'image/webp' ? 'webp' : 'png';
              imgFormData.append(field, item.blob, `${field}.${ext}`);
              return {
                field,
                questionNumber: item.questionNumber,
                target: item.target,
              };
            });
            imgFormData.append('manifest', JSON.stringify(manifest));

            const uploadRes = await fetch('/api/tryout/upload-images', {
              method: 'POST',
              body: imgFormData,
            });
            const uploadData = await uploadRes.json().catch(() => null);
            if (uploadRes.ok && uploadData?.tryout) {
              finalTryout = uploadData.tryout as Tryout;
            }
          }
        } catch (cropErr) {
          console.warn('[AddTryoutModal] Diagram cropping skipped:', cropErr);
        }
      }

      onCreated(
        finalTryout,
        typeof donePayload.remainingCredits === 'number'
          ? donePayload.remainingCredits
          : null
      );
      onClose();
    } catch {
      const msg =
        'Terjadi kesalahan jaringan. Periksa koneksimu dan coba lagi.';
      setErrorMessage(msg);
      showToast(msg, 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-6 jk-backdrop"
      onClick={() => {
        if (!isGenerating) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-[var(--jk-surface)] rounded-t-2xl sm:rounded-2xl border border-[var(--jk-line)] shadow-[var(--jk-shadow-lg)] p-6 space-y-5 jk-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="jk-display text-[24px] leading-tight text-[var(--jk-ink)]">
              Buat Kuis Baru
            </h2>
            <p className="text-[13px] text-[var(--jk-muted)] mt-1">
              Memakai 1 kuota · Sisa kuotamu {credits}
            </p>
          </div>
          {!isGenerating && (
            <button
              type="button"
              onClick={onClose}
              className="jk-icon-btn"
              aria-label="Tutup modal"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {isGenerating ? (
          <div className="py-10 text-center space-y-4">
            <div className="w-11 h-11 rounded-2xl bg-[var(--jk-brand-soft)] text-[var(--jk-brand)] flex items-center justify-center mx-auto">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
            <div className="space-y-1">
              <div className="text-[14.5px] font-semibold text-[var(--jk-ink)]">
                {progressMessage}
              </div>
              <p className="text-[12.5px] text-[var(--jk-muted)] max-w-xs mx-auto">
                AI sedang menyusun soal dan merapikan rumus LaTeX. Modul tebal
                diproses bertahap agar tetap akurat.
              </p>
            </div>
            {progressMeta && progressMeta.total > 1 ? (
              <div className="max-w-xs mx-auto pt-1 space-y-1.5">
                <div className="w-full h-1.5 bg-[var(--jk-paper-2)] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[var(--jk-brand)] rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (progressMeta.current / progressMeta.total) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
                <div className="text-[11.5px] font-medium text-[var(--jk-muted)]">
                  Bagian {progressMeta.current} dari {progressMeta.total}
                </div>
              </div>
            ) : (
              <div className="h-1.5 max-w-xs mx-auto rounded-full bg-[var(--jk-paper-2)] overflow-hidden">
                <div className="h-full w-2/5 rounded-full bg-[var(--jk-brand)] jk-indeterminate" />
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <Segmented
                value={activeTab}
                onChange={(v) => {
                  setActiveTab(v);
                  setErrorMessage(null);
                }}
                options={[
                  { value: 'file', label: 'Unggah File' },
                  { value: 'text', label: 'Tempel Teks' },
                ]}
                ariaLabel="Sumber soal"
              />
              {uploadedFile && activeTab === 'text' && (
                <span className="jk-chip jk-chip-brand">
                  1 file terlampir
                </span>
              )}
              {rawQuestionText.trim() && activeTab === 'file' && (
                <span className="jk-chip jk-chip-brand">
                  Teks soal terisi
                </span>
              )}
            </div>

            {errorMessage && (
              <div className="p-3 rounded-xl bg-[var(--jk-red-soft)] border border-[var(--jk-red)]/25 text-[var(--jk-red)] text-[13px] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {activeTab === 'file' ? (
              <div>
                {uploadedFile ? (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--jk-brand-border)] bg-[var(--jk-brand-soft)]/50 px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[var(--jk-surface)] border border-[var(--jk-brand-border)] text-[var(--jk-brand)] flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold text-[var(--jk-ink)] truncate">
                          {uploadedFile.name}
                        </div>
                        <div className="text-[12px] text-[var(--jk-muted)]">
                          {formatBytes(uploadedFile.size)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="jk-icon-btn !w-8 !h-8 hover:!text-[var(--jk-red)] shrink-0"
                      title="Hapus file"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <label
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-7 cursor-pointer transition ${
                      isDragging
                        ? 'border-[var(--jk-brand)] bg-[var(--jk-brand-soft)]/50'
                        : 'border-[var(--jk-line-strong)] hover:border-[var(--jk-brand)] bg-[var(--jk-sunken)]/70'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-[var(--jk-surface)] border border-[var(--jk-line)] flex items-center justify-center mb-3 text-[var(--jk-ink-2)]">
                      <Upload className="w-4 h-4" />
                    </div>
                    <span className="text-[14px] font-semibold text-[var(--jk-ink)] text-center">
                      Pilih atau seret file soal ke sini
                    </span>
                    <span className="text-[12.5px] text-[var(--jk-muted)] mt-1 text-center">
                      JPG, PNG, WEBP, PDF, atau DOCX · Maks. 5 MB
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      className="hidden"
                      onChange={(e) =>
                        validateAndSelectFile(e.target.files?.[0] ?? null)
                      }
                    />
                  </label>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="raw-question-text" className="jk-label !mb-0">
                    Teks soal
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setRawQuestionText(SAMPLE_RAW_EXAM_TEXT);
                    }}
                    className="text-[12px] font-semibold jk-link"
                  >
                    Isi contoh soal
                  </button>
                </div>
                <textarea
                  id="raw-question-text"
                  rows={6}
                  placeholder="Tempel soal pilihan ganda atau isian singkat di sini..."
                  value={rawQuestionText}
                  onChange={(e) => {
                    setErrorMessage(null);
                    setRawQuestionText(e.target.value);
                  }}
                  className="jk-input"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="jk-btn jk-btn-ghost"
              >
                Batal
              </button>
              <button type="submit" className="jk-btn jk-btn-primary">
                <Sparkles className="w-4 h-4" />
                <span>Proses dengan AI</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
}
