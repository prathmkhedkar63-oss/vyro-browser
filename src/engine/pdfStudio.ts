import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function createSamplePdf(title: string, bodyText: string): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);

  page.drawText('VYRO DOCS STUDIO', { x: 48, y: 780, size: 11, font: fontBold, color: rgb(0.35, 0.35, 0.4) });
  page.drawText(title, { x: 48, y: 742, size: 22, font: fontBold, color: rgb(0.08, 0.08, 0.1) });
  page.drawText(bodyText, { x: 48, y: 696, size: 12, font: fontRegular, color: rgb(0.2, 0.2, 0.24), maxWidth: 495 });

  const bytes = await pdf.save();
  return { bytes, pageCount: pdf.getPageCount() };
}

export async function mergePdfs(buffers: Uint8Array[]): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const merged = await PDFDocument.create();
  for (const buf of buffers) {
    const src = await PDFDocument.load(buf);
    const copied = await merged.copyPages(src, src.getPageIndices());
    copied.forEach((p) => merged.addPage(p));
  }
  const bytes = await merged.save();
  return { bytes, pageCount: merged.getPageCount() };
}

export async function splitPdf(buffer: Uint8Array, startPage: number, endPage: number): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const src = await PDFDocument.load(buffer);
  const total = src.getPageCount();
  const from = Math.max(0, Math.min(total - 1, startPage - 1));
  const to = Math.max(from, Math.min(total - 1, endPage - 1));
  const indices: number[] = [];
  for (let i = from; i <= to; i += 1) indices.push(i);

  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, indices);
  copied.forEach((p) => out.addPage(p));
  const bytes = await out.save();
  return { bytes, pageCount: out.getPageCount() };
}

export async function compressPdf(buffer: Uint8Array): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const src = await PDFDocument.load(buffer, { updateMetadata: false });
  const bytes = await src.save({ useObjectStreams: true });
  return { bytes, pageCount: src.getPageCount() };
}

export async function imagesToPdf(
  images: Array<{ bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' }>,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const pdf = await PDFDocument.create();
  for (const img of images) {
    const embedded = img.mime === 'image/png' ? await pdf.embedPng(img.bytes) : await pdf.embedJpg(img.bytes);
    const page = pdf.addPage([embedded.width, embedded.height]);
    page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
  }
  const bytes = await pdf.save();
  return { bytes, pageCount: pdf.getPageCount() };
}

export async function watermarkPdf(buffer: Uint8Array, watermarkText: string): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const pdf = await PDFDocument.load(buffer);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    page.drawText(watermarkText, {
      x: width * 0.16,
      y: height * 0.45,
      size: 38,
      font,
      color: rgb(0.45, 0.48, 0.56),
      opacity: 0.25,
      rotate: degrees(32),
    });
  }
  const bytes = await pdf.save();
  return { bytes, pageCount: pdf.getPageCount() };
}

export async function signPdf(buffer: Uint8Array, signerName: string): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const pdf = await PDFDocument.load(buffer);
  const font = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const metaFont = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  const target = pages[pages.length - 1];
  if (target) {
    target.drawText(signerName, { x: 48, y: 92, size: 22, font, color: rgb(0.05, 0.1, 0.2) });
    target.drawText(`Signed via VYRO Docs · ${new Date().toISOString().slice(0, 10)}`, {
      x: 48,
      y: 72,
      size: 9,
      font: metaFont,
      color: rgb(0.35, 0.38, 0.45),
    });
  }
  const bytes = await pdf.save();
  return { bytes, pageCount: pdf.getPageCount() };
}

export async function scrubPdfMetadata(buffer: Uint8Array): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const pdf = await PDFDocument.load(buffer);
  pdf.setTitle('');
  pdf.setAuthor('');
  pdf.setSubject('');
  pdf.setKeywords([]);
  pdf.setProducer('VYRO Zero-Metadata Engine');
  pdf.setCreator('');
  const bytes = await pdf.save();
  return { bytes, pageCount: pdf.getPageCount() };
}
