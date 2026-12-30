import React, { useEffect, useState } from 'react';
import {
  Combine,
  Droplets,
  Eraser,
  FileCheck2,
  FileDown,
  FileImage,
  Lock,
  Moon,
  PenTool,
  ScanLine,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';
import type { PdfDocRecord } from '../../shared/types';
import {
  base64ToUint8,
  compressPdf,
  createSamplePdf,
  imagesToPdf,
  mergePdfs,
  scrubPdfMetadata,
  signPdf,
  splitPdf,
  uint8ToBase64,
  watermarkPdf,
} from '../../engine/pdfStudio';

interface PdfDocsStudioProps {
  open: boolean;
  onClose: () => void;
}

export const PdfDocsStudio: React.FC<PdfDocsStudioProps> = ({ open, onClose }) => {
  const [docs, setDocs] = useState<PdfDocRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [darkModePreview, setDarkModePreview] = useState(true);
  const [statusMessage, setStatusMessage] = useState('Ready â€” Select or import a PDF');

  useEffect(() => {
    if (!open || !window.vyro) return;
    window.vyro.docs.list().then((items) => {
      setDocs(items);
      if (items[0] && !selectedId) setSelectedId(items[0].id);
    });
  }, [open, selectedId]);

  if (!open) return null;

  const selectedDoc = docs.find((d) => d.id === selectedId) ?? docs[0] ?? null;

  const savePdfBytes = async (name: string, bytes: Uint8Array, pageCount: number, locked = false) => {
    const rec = await window.vyro.docs.saveRecord({
      name,
      pageCount,
      sizeBytes: bytes.length,
      locked,
      darkMode: darkModePreview,
      base64Data: uint8ToBase64(bytes),
    });
    const updated = await window.vyro.docs.list();
    setDocs(updated);
    setSelectedId(rec.id);
    setStatusMessage(`${name} saved (${pageCount} pg Â· ${(bytes.length / 1024).toFixed(1)} KB)`);
  };

  const handleImportPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const arr = new Uint8Array(await file.arrayBuffer());
    const { bytes, pageCount } = await compressPdf(arr);
    await savePdfBytes(file.name, bytes, pageCount);
  };

  const handleImgToPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const items = await Promise.all(
      files.map(async (f) => ({
        bytes: new Uint8Array(await f.arrayBuffer()),
        mime: f.type === 'image/png' ? ('image/png' as const) : ('image/jpeg' as const),
      })),
    );
    const { bytes, pageCount } = await imagesToPdf(items);
    await savePdfBytes(`Scan-${Date.now()}.pdf`, bytes, pageCount);
  };

  const ensureWorkingBytes = async (): Promise<{ name: string; bytes: Uint8Array }> => {
    if (selectedDoc) {
      return { name: selectedDoc.name, bytes: base64ToUint8(selectedDoc.base64Data) };
    }
    const sample = await createSamplePdf('VYRO Encrypted Brief', 'Generated locally inside VYRO PDF & Docs Studio.');
    return { name: 'VYRO-Document.pdf', bytes: sample.bytes };
  };

  const runTool = async (tool: 'scanner' | 'merge' | 'split' | 'compress' | 'sign' | 'watermark' | 'scrub' | 'lock') => {
    try {
      if (tool === 'scanner') {
        const res = await createSamplePdf(`Scan ${new Date().toLocaleTimeString()}`, 'Document captured cleanly in VYRO Scanner.');
        await savePdfBytes(`Scan-${Date.now()}.pdf`, res.bytes, res.pageCount);
        return;
      }
      const { name, bytes } = await ensureWorkingBytes();
      if (tool === 'merge') {
        const list = docs.length >= 2 ? docs.slice(0, 2).map((d) => base64ToUint8(d.base64Data)) : [bytes, bytes];
        const out = await mergePdfs(list);
        await savePdfBytes(`Merged-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'split') {
        const out = await splitPdf(bytes, 1, 1);
        await savePdfBytes(`Split-P1-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'compress') {
        const out = await compressPdf(bytes);
        await savePdfBytes(`Compressed-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'sign') {
        const out = await signPdf(bytes, 'VYRO Verified Signer');
        await savePdfBytes(`Signed-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'watermark') {
        const out = await watermarkPdf(bytes, 'CONFIDENTIAL Â· VYRO');
        await savePdfBytes(`Watermarked-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'scrub') {
        const out = await scrubPdfMetadata(bytes);
        await savePdfBytes(`CleanMeta-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'lock' && selectedDoc) {
        await window.vyro.docs.saveRecord({ ...selectedDoc, locked: !selectedDoc.locked });
        setDocs(await window.vyro.docs.list());
        setStatusMessage(selectedDoc.locked ? 'Document unlocked' : 'Document locked in Studio');
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'PDF operation failed');
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#000000]/96 backdrop-blur-3xl overflow-y-auto no-scrollbar px-4 pt-4 pb-8"
      role="region"
      aria-label="PDF and Docs Studio"
    >
      <div className="max-w-lg mx-auto flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="font-display text-[17px] font-bold tracking-[0.2em] text-white">PDF & DOCS STUDIO</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PDF Studio"
            className="st-action-3d chrome-glass w-9 h-9 rounded-full flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status + Import Actions */}
        <div className="chrome-glass chrome-glass-prism rounded-2xl p-3.5 flex items-center justify-between gap-2">
          <span className="text-[12px] text-cyan-200 truncate">{statusMessage}</span>
          <div className="flex gap-2 shrink-0">
            <label className="st-action-3d chrome-glass px-3 py-1.5 rounded-full text-[11px] text-white cursor-pointer">
              Import PDF
              <input type="file" accept="application/pdf" onChange={handleImportPdf} className="hidden" />
            </label>
            <label className="st-action-3d chrome-pill-button px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer">
              <FileImage className="w-3.5 h-3.5" />
              <span>Img2PDF</span>
              <input type="file" accept="image/png,image/jpeg" multiple onChange={handleImgToPdf} className="hidden" />
            </label>
          </div>
        </div>

        {/* 10 Studio Tools */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {(
            [
              { id: 'scanner', label: 'Scanner', icon: ScanLine },
              { id: 'merge', label: 'Merge', icon: Combine },
              { id: 'split', label: 'Split', icon: Scissors },
              { id: 'compress', label: 'Compress', icon: FileDown },
              { id: 'sign', label: 'Sign PDF', icon: PenTool },
              { id: 'watermark', label: 'Watermark', icon: Droplets },
              { id: 'scrub', label: 'Scrub Meta', icon: Eraser },
              { id: 'lock', label: 'Lock/Unlock', icon: Lock },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => runTool(id)}
              className="st-action-3d chrome-glass rounded-xl p-3 flex flex-col items-center gap-1.5 text-zinc-200"
            >
              <Icon className="w-4 h-4 text-cyan-200" />
              <span className="text-[11px] font-medium">{label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDarkModePreview((d) => !d)}
            className={`st-action-3d rounded-xl p-3 flex flex-col items-center gap-1.5 ${
              darkModePreview ? 'chrome-pill-button font-semibold' : 'chrome-glass text-zinc-200'
            }`}
          >
            <Moon className="w-4 h-4" />
            <span className="text-[11px] font-medium">Dark PDF</span>
          </button>
        </div>

        {/* Document List */}
        <div className="chrome-glass rounded-2xl p-4 flex flex-col gap-2.5">
          <span className="text-[11px] uppercase tracking-wider text-[#8E8E93]">Workspace Documents ({docs.length})</span>
          {docs.length === 0 ? (
            <p className="text-[12px] text-[#8E8E93] py-3">
              Tap Scanner, Img2PDF, or Import PDF to create your first local encrypted document.
            </p>
          ) : (
            docs.map((doc) => (
              <div
                key={doc.id}
                onClick={() => setSelectedId(doc.id)}
                className={`p-3 rounded-xl flex items-center justify-between gap-3 cursor-pointer ${
                  selectedDoc?.id === doc.id ? 'bg-white/10 border border-cyan-200/40' : 'bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileCheck2 className="w-4 h-4 text-cyan-200 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-white truncate">{doc.name}</p>
                    <p className="text-[11px] text-[#8E8E93] tabular-nums">
                      {doc.pageCount} pg Â· {(doc.sizeBytes / 1024).toFixed(1)} KB {doc.locked ? 'Â· Locked' : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    await window.vyro.docs.deleteRecord(doc.id);
                    setDocs(await window.vyro.docs.list());
                  }}
                  className="text-zinc-400 hover:text-rose-300"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
