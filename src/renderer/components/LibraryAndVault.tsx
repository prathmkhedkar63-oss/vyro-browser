import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Download,
  FolderOpen,
  Fingerprint,
  History,
  KeyRound,
  Lock,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Unlock,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import type { BookmarkItem, ClosedTabEntry, DownloadItem, HistoryEntry, OfflineSnapshotItem, VaultItem } from '../../shared/types';
import { decryptVaultSecret, encryptVaultSecret } from '../../engine/vaultCrypto';
import { SiteFavicon } from './SiteFavicon';

interface LibraryHubProps {
  open: boolean;
  initialSection?: 'bookmarks' | 'history' | 'downloads' | 'offline' | 'vault';
  lastClosed: ClosedTabEntry | null;
  onNavigate: (url: string) => void;
  onRestoreClosed: () => void;
  onClose: () => void;
}

export const LibraryAndVault: React.FC<LibraryHubProps> = ({
  open,
  initialSection = 'bookmarks',
  lastClosed,
  onNavigate,
  onRestoreClosed,
  onClose,
}) => {
  const isAndroid = window.vyro.system.getPlatform() === 'android';
  const [section, setSection] = useState(initialSection);
  const [query, setQuery] = useState('');
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [downloadError, setDownloadError] = useState('');
  const [offlineSnapshots, setOfflineSnapshots] = useState<OfflineSnapshotItem[]>([]);
  const [offlineError, setOfflineError] = useState('');
  const [backupMessage, setBackupMessage] = useState('');

  const [vaultInit, setVaultInit] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [vaultError, setVaultError] = useState('');
  const [vaultItems, setVaultItems] = useState<VaultItem[]>([]);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});
  const [newLabel, setNewLabel] = useState('');
  const [newSecret, setNewSecret] = useState('');

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (!open || !window.vyro) return;
    window.vyro.bookmarks.list().then(setBookmarks).catch(() => {});
    window.vyro.history.list().then(setHistory).catch(() => {});
    window.vyro.downloads.list().then(setDownloads).catch(() => {});
    window.vyro.offline.list().then(setOfflineSnapshots).catch((error) => {
      setOfflineError(error instanceof Error ? error.message : String(error));
    });
    window.vyro.vault.isInitialized().then(setVaultInit).catch(() => {});
    window.vyro.vault.isUnlocked().then((unlocked) => {
      setVaultUnlocked(unlocked);
      if (unlocked) window.vyro.vault.listItems().then(setVaultItems).catch(() => {});
    });
  }, [open]);

  useEffect(() => {
    if (!open || section !== 'downloads') return;
    let active = true;
    const refresh = async () => {
      try {
        const current = await window.vyro.downloads.list();
        if (active) setDownloads(current);
      } catch (error) {
        if (active) setDownloadError(error instanceof Error ? error.message : String(error));
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 900);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, section]);

  if (!open) return null;

  const handleVaultSubmit = async (biometric = false) => {
    setVaultError('');
    if (!vaultInit) {
      if (passcode.trim().length < 4) {
        setVaultError('Choose a passcode of at least 4 characters');
        return;
      }
      await window.vyro.vault.setupPasscode(passcode);
      setVaultInit(true);
      setVaultUnlocked(true);
      setVaultItems(await window.vyro.vault.listItems());
      return;
    }

    const ok = await window.vyro.vault.unlock(passcode, biometric);
    if (!ok) {
      setVaultError('Invalid Vault passcode');
      return;
    }
    setVaultUnlocked(true);
    setVaultItems(await window.vyro.vault.listItems());
  };

  const handleDownloadAction = async (action: 'pause' | 'resume' | 'cancel' | 'showInFolder', id: string) => {
    setDownloadError('');
    try {
      const succeeded = await window.vyro.downloads[action](id);
      if (!succeeded) setDownloadError('That download is no longer available for this action.');
      setDownloads(await window.vyro.downloads.list());
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : String(error));
    }
  };

  const exportBackup = async () => {
    setBackupMessage('');
    try {
      const contents = await window.vyro.backup.export();
      const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'vyro-bookmarks-history.json';
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const importBackup = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void file.text()
        .then((contents) => window.vyro.backup.import(contents))
        .then(async (result) => {
          setBookmarks(await window.vyro.bookmarks.list());
          setHistory(await window.vyro.history.list());
          setBackupMessage(`Imported ${result.bookmarks} bookmarks and ${result.history} history entries.`);
        })
        .catch((error) => setBackupMessage(error instanceof Error ? error.message : String(error)));
    };
    input.click();
  };

  const handleAddVaultSecret = async () => {
    if (!newLabel.trim() || !newSecret.trim()) return;
    const key = passcode || 'biometric-session-key';
    const cipher = await encryptVaultSecret(newSecret, key);
    const updated = await window.vyro.vault.saveItem({
      label: newLabel.trim(),
      category: 'secret',
      encryptedPayload: cipher,
    });
    setVaultItems(updated);
    setNewLabel('');
    setNewSecret('');
  };

  const handleRevealSecret = async (item: VaultItem) => {
    if (decryptedMap[item.id]) {
      setDecryptedMap((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      return;
    }
    try {
      const text = await decryptVaultSecret(item.encryptedPayload, passcode || 'biometric-session-key');
      setDecryptedMap((prev) => ({ ...prev, [item.id]: text }));
    } catch {
      setDecryptedMap((prev) => ({ ...prev, [item.id]: '[Locked with original passcode]' }));
    }
  };

  const q = query.trim().toLowerCase();

  return (
    <div
      className="fixed inset-0 z-40 bg-[#09090b] overflow-y-auto no-scrollbar px-4 pt-4 pb-8"
      role="region"
      aria-label="Library Hub and Biometric Vault"
    >
      <div className="max-w-lg mx-auto flex flex-col gap-3">
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="vx-mono text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-100">Library</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Library"
            className="vx-panel w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
              { id: 'history', label: 'History', icon: History },
              { id: 'downloads', label: 'Downloads', icon: Download },
              { id: 'offline', label: 'Offline', icon: WifiOff },
              { id: 'vault', label: 'Vault', icon: Lock },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`px-2.5 py-1.5 rounded-md text-[11.5px] font-medium flex items-center gap-1.5 shrink-0 ${
                section === id ? 'vx-btn-primary' : 'vx-panel text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {section !== 'vault' && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${section}...`}
            className="vx-panel rounded-lg px-3 py-2 text-[12.5px] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-white/25"
          />
        )}

        {isAndroid && (section === 'bookmarks' || section === 'history') && (
          <div className="flex items-center justify-between gap-2">
            <p role="status" className="text-[10.5px] text-zinc-500">{backupMessage}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => void exportBackup()} className="vx-panel-2 rounded-md px-2 py-1 text-[10.5px] text-zinc-300">
                Export
              </button>
              <button type="button" onClick={importBackup} className="vx-panel-2 rounded-md px-2 py-1 text-[10.5px] text-zinc-300">
                Import
              </button>
            </div>
          </div>
        )}

        {lastClosed && section === 'history' && (
          <button
            type="button"
            onClick={onRestoreClosed}
            className="vx-panel rounded-lg px-3 py-2 flex items-center justify-between text-[12px] hover:border-white/25"
          >
            <span className="text-zinc-300 truncate">Closed: {lastClosed.tab.title}</span>
            <span className="vx-mono text-[11px] text-[var(--vyro-accent)] flex items-center gap-1 shrink-0">
              <RotateCcw className="w-3 h-3" />
              <span>Restore</span>
            </span>
          </button>
        )}

        {section === 'bookmarks' && (
          <div className="flex flex-col gap-1.5">
            {bookmarks
              .filter((b) => !q || b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q))
              .map((bm) => (
                <div key={bm.id} className="vx-panel rounded-lg px-3 py-2.5 flex items-center justify-between gap-2.5">
                  <SiteFavicon url={bm.url} title={bm.title} size={24} />
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate(bm.url);
                      onClose();
                    }}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-[12.5px] font-medium text-zinc-100 truncate">{bm.title}</p>
                    <p className="vx-mono text-[10.5px] text-zinc-500 truncate">{bm.url}</p>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.vyro.bookmarks.remove(bm.id);
                      setBookmarks(await window.vyro.bookmarks.list());
                    }}
                    aria-label={`Delete ${bm.title}`}
                    className="text-zinc-500 hover:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
          </div>
        )}

        {section === 'history' && (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={async () => {
                  await window.vyro.history.clear(true);
                  setHistory(await window.vyro.history.list());
                }}
                className="vx-mono text-[10.5px] text-rose-300 hover:underline"
              >
                Clear (Keep YouTube)
              </button>
            </div>
            {history
              .filter((h) => !q || h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q))
              .map((entry) => (
                <div key={entry.id} className="vx-panel rounded-lg px-3 py-2.5 flex items-center justify-between gap-2.5">
                  <SiteFavicon url={entry.url} title={entry.title} size={24} />
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate(entry.url);
                      onClose();
                    }}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-[12.5px] font-medium text-zinc-100 truncate">{entry.title}</p>
                    <p className="vx-mono text-[10.5px] text-zinc-500 truncate">{entry.url}</p>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.vyro.history.remove(entry.id);
                      setHistory(await window.vyro.history.list());
                    }}
                    className="text-zinc-500 hover:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
          </div>
        )}

        {section === 'downloads' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10.5px] text-zinc-500">Saved in Downloads. Verify files before opening.</p>
              <button
                type="button"
                aria-label="Clear download history"
                onClick={async () => {
                  await window.vyro.downloads.clear();
                  setDownloads(await window.vyro.downloads.list());
                }}
                className="vx-panel-2 rounded-md px-2 py-1 text-[10.5px] text-zinc-400 hover:text-zinc-100"
              >
                Clear
              </button>
            </div>
            {downloadError && <p role="alert" className="text-[11px] text-rose-300">{downloadError}</p>}
            {downloads.map((dl) => (
              <div key={dl.id} className="vx-panel rounded-lg px-3 py-2.5 flex items-center gap-2.5">
                <Download className="h-4 w-4 shrink-0 text-zinc-500" />
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium text-zinc-100 truncate">{dl.filename}</p>
                  <p className="vx-mono text-[10.5px] text-zinc-500">
                    {dl.state === 'progressing' || dl.state === 'paused'
                      ? `${isAndroid ? `${((dl.receivedBytes ?? 0) / 1048576).toFixed(1)} MB` : `${((dl.receivedBytes ?? 0) / 1024).toFixed(0)} KB`} received · ${dl.progress}% · ${dl.state}`
                      : `${isAndroid ? `${(dl.sizeBytes / 1048576).toFixed(1)} MB` : `${(dl.sizeBytes / 1024).toFixed(0)} KB`} · ${dl.state}`}
                  </p>
                  {(dl.state === 'progressing' || dl.state === 'paused') && (
                    <div
                      className="mt-1 h-1 overflow-hidden rounded bg-white/10"
                      role="progressbar"
                      aria-label={`Download progress for ${dl.filename}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={dl.progress}
                    >
                      <div className="h-full bg-[var(--vyro-accent)]" style={{ width: `${dl.progress}%` }} />
                    </div>
                  )}
                </div>
                {dl.state === 'progressing' && dl.canPause !== false && (
                  <button type="button" aria-label={`Pause ${dl.filename}`} onClick={() => void handleDownloadAction('pause', dl.id)} className="text-zinc-500 hover:text-zinc-100">
                    <Pause className="h-3.5 w-3.5" />
                  </button>
                )}
                {dl.state === 'paused' && dl.canPause !== false && (
                  <button type="button" aria-label={`Resume ${dl.filename}`} onClick={() => void handleDownloadAction('resume', dl.id)} className="text-zinc-500 hover:text-zinc-100">
                    <Play className="h-3.5 w-3.5" />
                  </button>
                )}
                {(dl.state === 'progressing' || dl.state === 'paused') && (
                  <button type="button" aria-label={`Cancel ${dl.filename}`} onClick={() => void handleDownloadAction('cancel', dl.id)} className="text-zinc-500 hover:text-rose-300">
                    <XCircle className="h-3.5 w-3.5" />
                  </button>
                )}
                {dl.state === 'completed' && dl.path && (
                  <button type="button" aria-label={`Show ${dl.filename} in folder`} onClick={() => void handleDownloadAction('showInFolder', dl.id)} className="text-zinc-500 hover:text-zinc-100">
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                )}
                {dl.state !== 'progressing' && dl.state !== 'paused' && (
                  <button
                    type="button"
                    aria-label={`Remove ${dl.filename} from history`}
                    onClick={async () => {
                      await window.vyro.downloads.remove(dl.id);
                      setDownloads(await window.vyro.downloads.list());
                    }}
                    className="text-zinc-500 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
            {downloads.length === 0 && <p className="py-6 text-center text-[12px] text-zinc-500">No downloads yet.</p>}
          </div>
        )}

        {section === 'offline' && (
          <div className="flex flex-col gap-1.5">
            {offlineError && <p role="alert" className="text-[11px] text-rose-300">{offlineError}</p>}
            {offlineSnapshots
              .filter((item) => !q || item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q))
              .map((item) => (
                <div key={item.id} className="vx-panel rounded-lg px-3 py-2.5 flex items-center gap-2.5">
                  <WifiOff className="w-4 h-4 shrink-0 text-zinc-500" />
                  <button
                    type="button"
                    onClick={() => void window.vyro.offline.open(item.id).catch((error) =>
                      setOfflineError(error instanceof Error ? error.message : String(error)))}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-[12.5px] font-medium text-zinc-100 truncate">{item.title}</p>
                    <p className="vx-mono text-[10.5px] text-zinc-500 truncate">
                      {(item.sizeBytes / 1048576).toFixed(1)} MB · {new Date(item.savedAt).toLocaleDateString()}
                    </p>
                    <p className="vx-mono text-[10px] text-zinc-600 truncate">{item.url}</p>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete offline snapshot ${item.title}`}
                    onClick={() => void window.vyro.offline.remove(item.id).then(() =>
                      window.vyro.offline.list().then(setOfflineSnapshots)).catch((error) =>
                      setOfflineError(error instanceof Error ? error.message : String(error)))}
                    className="text-zinc-500 hover:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            {offlineSnapshots.length === 0 && (
              <div className="vx-panel rounded-lg p-6 text-center">
                <WifiOff className="w-6 h-6 text-zinc-500 mx-auto mb-2" />
                <p className="text-[13px] font-medium text-zinc-100">Offline Archive</p>
                <p className="text-[11.5px] text-zinc-500 mt-1">Use the browser menu to save the current page.</p>
              </div>
            )}
          </div>
        )}

        {section === 'vault' && (
          <div className="vx-panel rounded-lg p-4 flex flex-col gap-3">
            {!vaultUnlocked ? (
              <div className="flex flex-col items-center text-center gap-3 py-3">
                <div className="w-11 h-11 rounded-lg vx-panel-2 flex items-center justify-center">
                  <KeyRound className="w-5 h-5 text-[var(--vyro-accent)]" />
                </div>
                <div>
                  <h3 className="text-[14px] font-semibold text-zinc-100">
                    {vaultInit ? 'Unlock Vault' : 'Create AES-256-GCM Vault'}
                  </h3>
                  <p className="text-[11.5px] text-zinc-500 mt-0.5">Local PBKDF2 + AES-256-GCM encryption.</p>
                </div>
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder={vaultInit ? 'Passcode' : 'New passcode (4+ chars)'}
                  className="w-full max-w-xs bg-[#09090b] border border-white/15 rounded-lg px-3 py-2 text-[12.5px] text-zinc-100 text-center focus:outline-none focus:border-white/30"
                />
                {vaultError && <p className="text-[11.5px] text-rose-300">{vaultError}</p>}
                <div className="flex gap-2 w-full max-w-xs">
                  <button
                    type="button"
                    onClick={() => handleVaultSubmit(false)}
                    className="vx-btn-primary flex-1 py-2 rounded-lg text-[12.5px] font-medium"
                  >
                    {vaultInit ? 'Unlock' : 'Create'}
                  </button>
                  {vaultInit && (
                    <button
                      type="button"
                      onClick={() => handleVaultSubmit(true)}
                      aria-label="Biometric Unlock"
                      className="vx-panel-2 px-3 rounded-lg text-[var(--vyro-accent)] flex items-center justify-center"
                    >
                      <Fingerprint className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="vx-mono text-[11px] text-[var(--vyro-accent)] flex items-center gap-1.5">
                    <Unlock className="w-3.5 h-3.5" />
                    <span>UNLOCKED · AES-256-GCM</span>
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.vyro.vault.lock();
                      setVaultUnlocked(false);
                      setDecryptedMap({});
                    }}
                    className="vx-mono text-[10.5px] text-zinc-400 hover:text-zinc-100"
                  >
                    Lock
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 vx-panel-2 p-2.5 rounded-lg">
                  <input
                    type="text"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Label"
                    className="bg-[#09090b] border border-white/10 rounded-md px-2.5 py-1.5 text-[12px] text-zinc-100"
                  />
                  <input
                    type="password"
                    value={newSecret}
                    onChange={(e) => setNewSecret(e.target.value)}
                    placeholder="Secret value"
                    className="bg-[#09090b] border border-white/10 rounded-md px-2.5 py-1.5 text-[12px] text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={handleAddVaultSecret}
                    className="vx-btn-primary py-1.5 rounded-md text-[12px] font-medium flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Save Locally</span>
                  </button>
                </div>

                {vaultItems.map((item) => (
                  <div key={item.id} className="vx-panel-2 rounded-lg p-2.5 flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-medium text-zinc-100 truncate">{item.label}</p>
                      <p className="vx-mono text-[10.5px] text-zinc-500 truncate">
                        {decryptedMap[item.id] ? decryptedMap[item.id] : '••••••••••••••••'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevealSecret(item)}
                      className="vx-mono text-[10.5px] text-[var(--vyro-accent)] shrink-0"
                    >
                      {decryptedMap[item.id] ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => setVaultItems(await window.vyro.vault.deleteItem(item.id))}
                      className="text-zinc-500 hover:text-rose-300 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
