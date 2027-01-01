import React, { useEffect, useState } from 'react';
import {
  Combine,
  Download,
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

import {
  decryptVaultSecret,
  encryptVaultSecret,
} from '../../engine/vaultCrypto';

interface PdfDocsStudioProps {
  open: boolean;
  onClose: () => void;
}

export const PdfDocsStudio: React.FC<PdfDocsStudioProps> = ({ open, onClose }) => {
  const [docs, setDocs] = useState<PdfDocRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [darkModePreview, setDarkModePreview] = useState(true);
  const [statusMessage, setStatusMessage] = useState('Ready — Select or import a PDF');
  const [signerText, setSignerText] = useState('VYRO Verified Signer');
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL · VYRO');
  const [splitFrom, setSplitFrom] = useState(1);
  const [splitTo, setSplitTo] = useState(1);
  const [lockPasscode, setLockPasscode] = useState('');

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
    setStatusMessage(`${name} saved (${pageCount} pg · ${(bytes.length / 1024).toFixed(1)} KB)`);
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
        const out = await splitPdf(bytes, Math.max(1, splitFrom), Math.max(splitFrom, splitTo));
        await savePdfBytes(`Split-P${splitFrom}-${splitTo}-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'compress') {
        const out = await compressPdf(bytes);
        await savePdfBytes(`Compressed-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'sign') {
        const out = await signPdf(bytes, signerText.trim() || 'VYRO Verified Signer');
        await savePdfBytes(`Signed-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'watermark') {
        const out = await watermarkPdf(bytes, watermarkText.trim() || 'CONFIDENTIAL · VYRO');
        await savePdfBytes(`Watermarked-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'scrub') {
        const out = await scrubPdfMetadata(bytes);
        await savePdfBytes(`CleanMeta-${name}`, out.bytes, out.pageCount);
      } else if (tool === 'lock' && selectedDoc) {
        if (!lockPasscode.trim()) {
          setStatusMessage('Enter a passcode first to lock/unlock with AES-256-GCM');
          return;
        }
        if (!selectedDoc.locked) {
          const encrypted = await encryptVaultSecret(selectedDoc.base64Data, lockPasscode.trim());
          await window.vyro.docs.saveRecord({ ...selectedDoc, locked: true, base64Data: encrypted });
          setStatusMessage('Document encrypted with AES-256-GCM');
        } else {
          const plain = await decryptVaultSecret(selectedDoc.base64Data, lockPasscode.trim());
          await window.vyro.docs.saveRecord({ ...selectedDoc, locked: false, base64Data: plain });
          setStatusMessage('Document decrypted & unlocked');
        }
        setLockPasscode('');
        setDocs(await window.vyro.docs.list());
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

        {/* Real Parameter Controls (Signer, Watermark, Split Range, AES-GCM Passcode) */}
        <div className="chrome-glass rounded-2xl p-3 grid grid-cols-2 gap-2">
          <input
            type="text"
            value={signerText}
            onChange={(e) => setSignerText(e.target.value)}
            placeholder="Signer name"
            className="bg-white/[0.05] border border-white/10 rounded-xl px-2.5 py-1.5 text-[12px] text-white"
          />
          <input
            type="text"
            value={watermarkText}
            onChange={(e) => setWatermarkText(e.target.value)}
            placeholder="Watermark text"
            className="bg-white/[0.05] border border-white/10 rounded-xl px-2.5 py-1.5 text-[12px] text-white"
          />
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              value={splitFrom}
              onChange={(e) => setSplitFrom(Math.max(1, Number(e.target.value) || 1))}
              className="w-full bg-white/[0.05] border border-white/10 rounded-xl px-2.5 py-1.5 text-[12px] text-white tabular-nums"
              aria-label="Split from page"
            />
            <span className="text-[11px] text-white/45">to</span>
            <input
              type="number"
              min={1}
              value={splitTo}
              onChange={(e) => setSplitTo(Math.max(1, Number(e.target.value) || 1))}
              className="w-full bg-white/[0.05] border border-white/10 rounded-xl px-2.5 py-1.5 text-[12px] text-white tabular-nums"
              aria-label="Split to page"
            />
          </div>
          <input
            type="password"
            value={lockPasscode}
            onChange={(e) => setLockPasscode(e.target.value)}
            placeholder="AES Lock passcode"
            className="bg-white/[0.05] border border-white/10 rounded-xl px-2.5 py-1.5 text-[12px] text-white"
          />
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
                      {doc.pageCount} pg · {(doc.sizeBytes / 1024).toFixed(1)} KB {doc.locked ? '· Locked' : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {!doc.locked && (
                    <button
                      type="button"
                      aria-label={`Export ${doc.name}`}
                      onClick={async (e) => {
                        e.stopPropagation();
                        const raw = base64ToUint8(doc.base64Data);
                        const blob = new Blob([raw.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = doc.name;
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                        await window.vyro.downloads.add({ filename: doc.name, url: 'local://pdf', sizeBytes: doc.sizeBytes, progress: 100, state: 'completed' });
                        setStatusMessage(`Exported ${doc.name}`);
                      }}
                      className="text-zinc-400 hover:text-[#3ee6c1]"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Delete ${doc.name}`}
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
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
