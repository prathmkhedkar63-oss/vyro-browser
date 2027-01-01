import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Download,
  Fingerprint,
  History,
  KeyRound,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  Unlock,
  WifiOff,
  X,
} from 'lucide-react';
import type { BookmarkItem, ClosedTabEntry, DownloadItem, HistoryEntry, VaultItem } from '../../shared/types';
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
  const [section, setSection] = useState(initialSection);
  const [query, setQuery] = useState('');
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);

  // Biometric Vault state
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
    window.vyro.vault.isInitialized().then(setVaultInit).catch(() => {});
    window.vyro.vault.isUnlocked().then((unlocked) => {
      setVaultUnlocked(unlocked);
      if (unlocked) window.vyro.vault.listItems().then(setVaultItems).catch(() => {});
    });
  }, [open]);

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
      className="fixed inset-0 z-40 bg-[#000000]/96 backdrop-blur-3xl overflow-y-auto no-scrollbar px-4 pt-4 pb-8"
      role="region"
      aria-label="Library Hub and Biometric Vault"
    >
      <div className="max-w-lg mx-auto flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="font-display text-[17px] font-bold tracking-[0.2em] text-white">LIBRARY & VAULT</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Library"
            className="st-action-3d chrome-glass w-9 h-9 rounded-full flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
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
              className={`st-action-3d px-3 py-1.5 rounded-full text-[12px] font-medium flex items-center gap-1.5 shrink-0 ${
                section === id ? 'chrome-pill-button font-semibold' : 'chrome-glass text-zinc-300'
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
            className="chrome-glass rounded-full px-4 py-2.5 text-[13px] text-white placeholder-[#8E8E93] focus:outline-none"
          />
        )}

        {lastClosed && section === 'history' && (
          <button
            type="button"
            onClick={onRestoreClosed}
            className="st-action-3d chrome-glass chrome-glass-prism rounded-xl px-4 py-2.5 flex items-center justify-between text-[12px]"
          >
            <span className="text-zinc-200 truncate">Recently Closed: {lastClosed.tab.title}</span>
            <span className="text-cyan-200 font-semibold flex items-center gap-1 shrink-0">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore</span>
            </span>
          </button>
        )}

        {section === 'bookmarks' && (
          <div className="flex flex-col gap-2">
            {bookmarks
              .filter((b) => !q || b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q))
              .map((bm) => (
                <div key={bm.id} className="chrome-glass rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                  <SiteFavicon url={bm.url} title={bm.title} size={28} />
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate(bm.url);
                      onClose();
                    }}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-[13px] font-medium text-white truncate">{bm.title}</p>
                    <p className="text-[11px] text-[#8E8E93] truncate">{bm.url}</p>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.vyro.bookmarks.remove(bm.id);
                      setBookmarks(await window.vyro.bookmarks.list());
                    }}
                    aria-label={`Delete ${bm.title}`}
                    className="text-zinc-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
          </div>
        )}

        {section === 'history' && (
          <div className="flex flex-col gap-2">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={async () => {
                  await window.vyro.history.clear(true);
                  setHistory(await window.vyro.history.list());
                }}
                className="text-[11px] text-rose-300"
              >
                Clear History (Preserve YouTube)
              </button>
            </div>
            {history
              .filter((h) => !q || h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q))
              .map((entry) => (
                <div key={entry.id} className="chrome-glass rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                  <SiteFavicon url={entry.url} title={entry.title} size={28} />
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate(entry.url);
                      onClose();
                    }}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-[13px] font-medium text-white truncate">{entry.title}</p>
                    <p className="text-[11px] text-[#8E8E93] truncate">{entry.url}</p>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.vyro.history.remove(entry.id);
                      setHistory(await window.vyro.history.list());
                    }}
                    className="text-zinc-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
          </div>
        )}

        {section === 'downloads' && (
          <div className="flex flex-col gap-2">
            {downloads.map((dl) => (
              <div key={dl.id} className="chrome-glass rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-white truncate">{dl.filename}</p>
                  <p className="text-[11px] text-[#8E8E93] tabular-nums">
                    {(dl.sizeBytes / 1024).toFixed(0)} KB · {dl.state}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await window.vyro.downloads.remove(dl.id);
                    setDownloads(await window.vyro.downloads.list());
                  }}
                  className="text-zinc-400 hover:text-rose-300"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {section === 'offline' && (
          <div className="chrome-glass rounded-2xl p-6 text-center">
            <WifiOff className="w-7 h-7 text-zinc-400 mx-auto mb-2" />
            <p className="text-[13px] font-medium text-white">Offline Reading Archive</p>
            <p className="text-[12px] text-[#8E8E93] mt-1">
              Pages saved with Offline Archive or PDF Studio appear here automatically.
            </p>
          </div>
        )}

        {section === 'vault' && (
          <div className="chrome-glass chrome-glass-prism rounded-[22px] p-4 flex flex-col gap-4">
            {!vaultUnlocked ? (
              <div className="flex flex-col items-center text-center gap-3 py-4">
                <div className="w-14 h-14 rounded-full chrome-glass flex items-center justify-center">
                  <KeyRound className="w-6 h-6 text-cyan-200" />
                </div>
                <div>
                  <h3 className="font-display text-[17px] font-semibold text-white">
                    {vaultInit ? 'Unlock Zero-Knowledge Vault' : 'Initialize AES-256-GCM Vault'}
                  </h3>
                  <p className="text-[12px] text-[#8E8E93] mt-1">
                    Encrypted locally with PBKDF2 + AES-256-GCM. Keys never leave your device.
                  </p>
                </div>
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder={vaultInit ? 'Enter Vault passcode' : 'Create Vault passcode (4+ chars)'}
                  className="w-full max-w-xs bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-[13px] text-white text-center focus:outline-none"
                />
                {vaultError && <p className="text-[12px] text-rose-300">{vaultError}</p>}
                <div className="flex gap-2 w-full max-w-xs">
                  <button
                    type="button"
                    onClick={() => handleVaultSubmit(false)}
                    className="st-action-3d chrome-pill-button flex-1 py-2.5 rounded-full text-[13px] font-semibold"
                  >
                    {vaultInit ? 'Unlock' : 'Create Vault'}
                  </button>
                  {vaultInit && (
                    <button
                      type="button"
                      onClick={() => handleVaultSubmit(true)}
                      aria-label="Biometric Unlock"
                      className="st-action-3d chrome-glass px-4 rounded-full text-cyan-200 flex items-center justify-center"
                    >
                      <Fingerprint className="w-5 h-5" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-emerald-300 font-semibold flex items-center gap-1.5">
                    <Unlock className="w-4 h-4" />
                    <span>Vault Unlocked · AES-256-GCM</span>
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.vyro.vault.lock();
                      setVaultUnlocked(false);
                      setDecryptedMap({});
                    }}
                    className="text-[11px] text-zinc-400 underline"
                  >
                    Lock Vault
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 bg-black/30 p-3 rounded-xl border border-white/10">
                  <input
                    type="text"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Secret title (e.g. Recovery Phrase)"
                    className="bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-[12px] text-white"
                  />
                  <input
                    type="password"
                    value={newSecret}
                    onChange={(e) => setNewSecret(e.target.value)}
                    placeholder="Encrypted secret value"
                    className="bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-[12px] text-white"
                  />
                  <button
                    type="button"
                    onClick={handleAddVaultSecret}
                    className="st-action-3d chrome-pill-button py-2 rounded-lg text-[12px] font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Encrypt & Store Locally</span>
                  </button>
                </div>

                {vaultItems.map((item) => (
                  <div key={item.id} className="bg-white/[0.04] rounded-xl p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-white truncate">{item.label}</p>
                      <p className="text-[11px] text-[#8E8E93] truncate">
                        {decryptedMap[item.id] ? decryptedMap[item.id] : '••••••••••••••••••••'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevealSecret(item)}
                      className="text-[11px] text-cyan-200 shrink-0"
                    >
                      {decryptedMap[item.id] ? 'Hide' : 'Decrypt'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => setVaultItems(await window.vyro.vault.deleteItem(item.id))}
                      className="text-zinc-400 hover:text-rose-300 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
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
