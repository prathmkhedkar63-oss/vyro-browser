import React, { useState } from 'react';
import { Bot, Check, Copy, FileText, Pause, Play, Terminal, X, Zap } from 'lucide-react';
import { runCommand } from '../../engine/controlApi';

interface AgentStatusLite {
  enabled: boolean;
  paused: boolean;
  recentCount: number;
  lastActionLabel: string;
}

interface AgentDrawerProps {
  open: boolean;
  agentStatus: AgentStatusLite;
  currentUrl: string;
  onTogglePause: () => Promise<void>;
  onExportMarkdown: () => Promise<void>;
  onClose: () => void;
}

const MCP_SNIPPET = JSON.stringify(
  { mcpServers: { 'vyro-browser': { command: 'node', args: ['scripts/vyro-mcp.mjs'] } } },
  null,
  2,
);

/**
 * Precision Obsidian Agent & Fast-Lane Drawer:
 * live MCP status, kill switch, 1-tap Export Markdown, Copy MCP Config, and >command shell.
 */
export const AgentDrawer: React.FC<AgentDrawerProps> = ({
  open,
  agentStatus,
  currentUrl,
  onTogglePause,
  onExportMarkdown,
  onClose,
}) => {
  const [cmdInput, setCmdInput] = useState('');
  const [cmdOut, setCmdOut] = useState<string>('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const isElectron = window.vyro?.system.getPlatform() === 'electron';
  const stateLabel = !agentStatus.enabled ? 'OFFLINE' : agentStatus.paused ? 'PAUSED' : 'READY';
  const stateColor = !agentStatus.enabled
    ? 'text-zinc-400 border-white/10'
    : agentStatus.paused
      ? 'text-amber-300 border-amber-400/30'
      : 'text-[#3ee6c1] border-[#3ee6c1]/35';

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = cmdInput.trim();
    if (!raw) return;
    try {
      const msg = await runCommand(raw.startsWith('>') ? raw : `>${raw}`);
      setCmdOut(msg);
    } catch (err) {
      setCmdOut(String((err as Error)?.message || err));
    }
    setCmdInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-end justify-center px-3 pb-3"
      role="dialog"
      aria-label="VYRO-X Agent & Fast-Lane Drawer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#0e1014] border border-white/15 p-4 flex flex-col gap-3 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-[#3ee6c1]" />
            <span className="vx-mono text-[12px] font-semibold tracking-wider text-white uppercase">
              VYRO-X Agent Plane
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`vx-mono px-2 py-0.5 rounded-full border text-[10px] font-semibold ${stateColor}`}>
              {stateLabel}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Agent Drawer"
              className="w-7 h-7 rounded-full border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Engine & Ops Row */}
        <div className="grid grid-cols-2 gap-2 text-[11px] vx-mono">
          <div className="rounded-xl bg-[#14171d] border border-white/[0.07] p-2.5">
            <span className="text-zinc-500 block text-[10px]">ENGINE</span>
            <span className="text-white font-semibold flex items-center gap-1 mt-0.5">
              <Zap className="w-3 h-3 text-[#3ee6c1]" />
              {isElectron ? 'CHROMIUM + FAST' : 'WEBVIEW'}
            </span>
          </div>
          <div className="rounded-xl bg-[#14171d] border border-white/[0.07] p-2.5">
            <span className="text-zinc-500 block text-[10px]">AGENT OPS</span>
            <span className="text-white font-semibold block mt-0.5 truncate">
              {agentStatus.recentCount} · {agentStatus.lastActionLabel || 'idle'}
            </span>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onTogglePause}
            className="rounded-xl bg-[#14171d] border border-white/10 py-2 px-2 text-[11px] font-medium text-white flex items-center justify-center gap-1.5 hover:border-white/25"
          >
            {agentStatus.paused ? <Play className="w-3.5 h-3.5 text-[#3ee6c1]" /> : <Pause className="w-3.5 h-3.5 text-amber-300" />}
            <span>{agentStatus.paused ? 'Resume' : 'Pause'}</span>
          </button>
          <button
            type="button"
            onClick={onExportMarkdown}
            className="rounded-xl bg-[#14171d] border border-white/10 py-2 px-2 text-[11px] font-medium text-white flex items-center justify-center gap-1.5 hover:border-white/25"
          >
            <FileText className="w-3.5 h-3.5 text-cyan-200" />
            <span>Copy MD</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard?.writeText(MCP_SNIPPET).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
            className="rounded-xl bg-[#14171d] border border-white/10 py-2 px-2 text-[11px] font-medium text-white flex items-center justify-center gap-1.5 hover:border-white/25"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#3ee6c1]" /> : <Copy className="w-3.5 h-3.5 text-zinc-300" />}
            <span>{copied ? 'Copied' : 'MCP JSON'}</span>
          </button>
        </div>

        {/* One-line Command Shell */}
        <form onSubmit={handleRun} className="flex items-center gap-2 rounded-xl bg-[#08090b] border border-white/12 px-3 py-2">
          <Terminal className="w-3.5 h-3.5 text-[#3ee6c1] shrink-0" />
          <input
            type="text"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            placeholder=">media 144p | >privacy on | >agent status"
            className="flex-1 bg-transparent vx-mono text-[11.5px] text-white placeholder-zinc-500 focus:outline-none"
          />
          <button type="submit" className="vx-mono text-[10.5px] font-semibold text-[#3ee6c1]">
            RUN
          </button>
        </form>
        <div className="flex items-center justify-between text-[10px] vx-mono text-zinc-500 px-0.5">
          <span className="truncate">{cmdOut || currentUrl}</span>
          <span className="shrink-0 ml-2">3-tool MCP</span>
        </div>
      </div>
    </div>
  );
};
