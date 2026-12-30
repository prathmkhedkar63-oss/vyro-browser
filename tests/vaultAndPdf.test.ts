import { describe, expect, it } from 'vitest';
import { decryptVaultSecret, encryptVaultSecret, hashPasscode } from '../src/engine/vaultCrypto';
import { createSamplePdf, mergePdfs, scrubPdfMetadata, splitPdf, watermarkPdf } from '../src/engine/pdfStudio';
import { checkGitHubLatestRelease, compareSemver, extractSha256FromBody } from '../src/engine/updater';

describe('Vault AES-GCM, PDF Studio & GitHub Updater', () => {
  it('encrypts and decrypts zero-knowledge Vault secrets with PBKDF2 + AES-GCM', async () => {
    const { hash, salt } = await hashPasscode('vyro-4242');
    const verified = await hashPasscode('vyro-4242', salt);
    expect(verified.hash).toBe(hash);

    const encrypted = await encryptVaultSecret('top-secret-seed', 'vyro-4242');
    const decrypted = await decryptVaultSecret(encrypted, 'vyro-4242');
    expect(decrypted).toBe('top-secret-seed');

    await expect(decryptVaultSecret(encrypted, 'wrong-pass')).rejects.toThrow();
  });

  it('creates, merges, splits, watermarks, and scrubs PDF metadata cleanly', async () => {
    const a = await createSamplePdf('Doc A', 'First page content');
    const b = await createSamplePdf('Doc B', 'Second page content');
    const merged = await mergePdfs([a.bytes, b.bytes]);
    expect(merged.pageCount).toBe(2);

    const split = await splitPdf(merged.bytes, 1, 1);
    expect(split.pageCount).toBe(1);

    const wm = await watermarkPdf(split.bytes, 'CONFIDENTIAL');
    expect(wm.pageCount).toBe(1);

    const clean = await scrubPdfMetadata(wm.bytes);
    expect(clean.pageCount).toBe(1);
    expect(clean.bytes.length).toBeGreaterThan(200);
  });

  it('compares semantic versions and parses GitHub release SHA-256 checksums', async () => {
    expect(compareSemver('1.2.0', '1.0.9')).toBe(1);
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
    const sha = 'a'.repeat(64);
    expect(extractSha256FromBody(`Checksum SHA-256: ${sha}`)).toBe(sha);

    const mockFetch = (async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v1.1.0',
          published_at: '2026-12-30T10:00:00Z',
          body: `Release notes\nSHA-256: ${sha}`,
          assets: [{ name: 'vyro-1.1.0.apk', browser_download_url: 'https://github.com/vyro/releases/vyro.apk' }],
        }),
        { status: 200 },
      )) as unknown as typeof fetch;

    const info = await checkGitHubLatestRelease('1.0.0', 'vyro/vyro', mockFetch);
    expect(info.hasUpdate).toBe(true);
    expect(info.sha256).toBe(sha);
    expect(info.assetName).toBe('vyro-1.1.0.apk');
  });
});
