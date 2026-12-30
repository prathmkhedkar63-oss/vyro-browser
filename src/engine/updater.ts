import type { ReleaseUpdateInfo } from '../shared/types';

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function extractSha256FromBody(body: string): string {
  const match = body.match(/\b([a-fA-F0-9]{64})\b/);
  return match ? match[1].toLowerCase() : '';
}

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  published_at?: string;
  body?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export async function checkGitHubLatestRelease(
  currentVersion: string,
  repoSlug: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ReleaseUpdateInfo> {
  const cleanRepo = repoSlug.trim() || 'vyro-browser/vyro';
  const endpoint = `https://api.github.com/repos/${cleanRepo}/releases/latest`;
  const resp = await fetchImpl(endpoint, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
  });

  if (!resp.ok) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      tagName: `v${currentVersion}`,
      publishedAt: '',
      releaseNotes: `GitHub release check returned HTTP ${resp.status} for ${cleanRepo}.`,
      downloadUrl: `https://github.com/${cleanRepo}/releases`,
      assetName: 'vyro-android-release.apk',
      sha256: '',
    };
  }

  const data = (await resp.json()) as GitHubReleaseResponse;
  const tagName = data.tag_name ?? `v${currentVersion}`;
  const latestVersion = tagName.replace(/^v/i, '');
  const apkOrExe =
    data.assets?.find((a) => a.name.endsWith('.apk') || a.name.endsWith('.exe')) ?? data.assets?.[0];
  const body = data.body ?? 'Latest VYRO build.';

  return {
    currentVersion,
    latestVersion,
    hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
    tagName,
    publishedAt: data.published_at ?? '',
    releaseNotes: body,
    downloadUrl: apkOrExe?.browser_download_url ?? data.html_url ?? `https://github.com/${cleanRepo}/releases`,
    assetName: apkOrExe?.name ?? `vyro-${latestVersion}.apk`,
    sha256: extractSha256FromBody(body),
  };
}
