import React, { useState } from 'react';
import {
  ExternalLink,
  FolderSync,
  Globe,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Server,
  Trash2,
  Upload,
} from 'lucide-react';

import {
  loadLocalUrlDatabase,
  saveLocalUrlDatabase,
} from '../utils/drivePersistenceFirestore';

export interface UrlDatabaseItem {
  id: string;
  url: string;
  title: string;
  category: 'documentation' | 'repository' | 'peer_project' | 'api_endpoint' | 'sandbox';
  quadrant: string;
  addedAt: string;
  notes: string;
}

export interface UrlDatabaseBrowserViewProps {
  incomingUrl?: { url: string; title?: string } | null;
  onConsumeIncomingUrl?: () => void;
  onUrlsChanged?: (urls: UrlDatabaseItem[]) => void;
}

const DEFAULT_URLS: UrlDatabaseItem[] = [
  {
    id: 'url-gaia-youtube',
    url: 'https://youtube.com/@gaianexus.online?si=mI_MxnxL0iMv8Cu5',
    title: 'Gaia Nexus Online YouTube Channel (@gaianexus.online)',
    category: 'peer_project',
    quadrant: 'Q1-NorthEast',
    addedAt: '2026-09-27T00:00:00.000Z',
    notes: 'Provenance anchor linked to 2026-08-31 sent Gmail & 2026-09-27 Video Encoding Forensics report (77846.mp4, 55575.mp4, 55574.mp4, 55576.mp4).',
  },
  {
    id: 'url-sibling-dev',
    url: 'https://ais-dev-jlczffst5r43ifqwvwqggz-697850819377.us-east1.run.app',
    title: 'Sibling GAIA / NEXUS Dev Runtime (3dd50d02)',
    category: 'peer_project',
    quadrant: 'Q1-NorthEast',
    addedAt: '2026-12-14T00:00:00.000Z',
    notes: 'Sibling AI Studio dev endpoint for NEXUS V2.0 / AE.SL6 baseline (ZIP SHA-256 e0743b81c41bc1ce…).',
  },
  {
    id: 'url-chatgpt-synthesis',
    url: 'https://chatgpt.com/share/6b245be2-2444-83ea-bf55-f100cbc97993',
    title: 'Hamiltonian Test — GAIA / NEXUS / OMNI / SG-9 Synthesis',
    category: 'documentation',
    quadrant: 'Q1-NorthEast',
    addedAt: '2026-12-14T00:00:00.000Z',
    notes: 'Canonical source examination & SG-9 open-work roadmap for untitled.zip, RAVENEYE, KATs, and Coprime/ARX verification.',
  },
  {
    id: 'url-sibling-aistudio',
    url: 'https://aistudio.google.com/apps/3dd50d02-575f-48fc-a5e5-3fcc657eeb42?showPreview=true&showAssistant=true',
    title: 'AI Studio Sibling App (3dd50d02-575f-48fc-a5e5-3fcc657eeb42)',
    category: 'peer_project',
    quadrant: 'Q2-NorthWest',
    addedAt: '2026-12-14T00:00:00.000Z',
    notes: 'Observed external Viewer principal [REDACTED] audited in RAVENEYE read-only ledger.',
  },
  {
    id: 'url-01',
    url: 'https://github.com/shandar/memory-map',
    title: 'Memory Map Reference Repository',
    category: 'repository',
    quadrant: 'Q1-NorthEast',
    addedAt: '2026-12-14T00:00:00.000Z',
    notes: 'Reference repository for memory mapping and spatial graph navigation.',
  },
  {
    id: 'url-02',
    url: 'https://developer.android.com/guide/topics/connectivity/usb',
    title: 'Android WebUSB & ADB Documentation',
    category: 'documentation',
    quadrant: 'Q2-NorthWest',
    addedAt: '2026-12-14T00:00:00.000Z',
    notes: 'Official specification for WebUSB device enumeration and ADB pairing.',
  },
];

export const UrlDatabaseBrowserView: React.FC<UrlDatabaseBrowserViewProps> = ({
  incomingUrl,
  onConsumeIncomingUrl,
  onUrlsChanged,
}) => {
  const [urls, setUrls] = useState<UrlDatabaseItem[]>(() => {
    const saved = loadLocalUrlDatabase();
    if (!saved || saved.length === 0) return DEFAULT_URLS;
    const byUrl = new Map<string, UrlDatabaseItem>();
    for (const item of saved) byUrl.set(item.url, item);
    for (const def of DEFAULT_URLS) {
      if (!byUrl.has(def.url)) byUrl.set(def.url, def);
    }
    return Array.from(byUrl.values());
  });

  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<UrlDatabaseItem['category']>('peer_project');
  const [newQuadrant, setNewQuadrant] = useState('Q3-SouthWest');
  const [newNotes, setNewNotes] = useState('');
  const [activeFrameUrl, setActiveFrameUrl] = useState<string>(urls[0]?.url || '');
  const [searchFilter, setSearchFilter] = useState('');

  React.useEffect(() => {
    saveLocalUrlDatabase(urls);
    onUrlsChanged?.(urls);
  }, [urls, onUrlsChanged]);

  React.useEffect(() => {
    if (!incomingUrl?.url) return;
    const trimmed = incomingUrl.url.trim();
    if (!trimmed) return;
    setUrls((prev) => {
      if (prev.some((u) => u.url === trimmed)) return prev;
      return [
        {
          id: `url-${Date.now().toString(36)}`,
          url: trimmed,
          title: incomingUrl.title?.trim() || trimmed,
          category: 'sandbox',
          quadrant: 'Q1-NorthEast',
          addedAt: new Date().toISOString(),
          notes: 'Registered via Studio integration / xjterm',
        },
        ...prev,
      ];
    });
    setActiveFrameUrl(trimmed);
    onConsumeIncomingUrl?.();
  }, [incomingUrl, onConsumeIncomingUrl]);

  const handleAddUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUrl.trim()) return;
    const item: UrlDatabaseItem = {
      id: `url-${Date.now().toString(36)}`,
      url: newUrl.trim(),
      title: newTitle.trim() || newUrl.trim(),
      category: newCategory,
      quadrant: newQuadrant,
      addedAt: new Date().toISOString(),
      notes: newNotes.trim(),
    };
    setUrls((prev) => [item, ...prev]);
    setActiveFrameUrl(item.url);
    setNewUrl('');
    setNewTitle('');
    setNewNotes('');
  };

  const handleDelete = (id: string) => {
    setUrls((prev) => prev.filter((u) => u.id !== id));
  };

  const filteredUrls = urls.filter(
    (u) =>
      u.title.toLowerCase().includes(searchFilter.toLowerCase()) ||
      u.url.toLowerCase().includes(searchFilter.toLowerCase()) ||
      u.category.toLowerCase().includes(searchFilter.toLowerCase())
  );

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-6 select-text overflow-y-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div>
          <h1 className="text-xl font-display font-semibold tracking-tight text-white flex items-center gap-2">
            <Globe className="w-5 h-5 text-indigo-400" />
            <span>URL Database &amp; Live In-App Webframe Ingestor</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            Catalog peer projects, repositories, and documentation URLs. Index them into the XY Quadrant QR memory grid and view live browser-based instances directly in-app.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-mono px-3 py-1 bg-slate-900 border border-slate-800 text-indigo-300 rounded-lg">
            {urls.length} Cataloged URLs
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Add URL Form & Catalog List */}
        <div className="lg:col-span-5 space-y-5">
          <form onSubmit={handleAddUrl} className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-medium text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-400" />
              <span>Catalog New Peer URL</span>
            </h2>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Target URL</label>
              <input
                type="url"
                required
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://github.com/organization/peer-project"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Title / Label</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Peer Project Repo"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as UrlDatabaseItem['category'])}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="peer_project">Peer Project</option>
                  <option value="repository">Repository</option>
                  <option value="documentation">Documentation</option>
                  <option value="api_endpoint">API Endpoint</option>
                  <option value="sandbox">Sandbox</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Notes / Description</label>
              <textarea
                rows={2}
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Describe integration stages and peer dependencies..."
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-xs rounded-lg transition-colors cursor-pointer"
            >
              Catalog &amp; Index URL
            </button>
          </form>

          {/* List */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-white">Cataloged URL Database</h2>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Filter URLs..."
                  className="bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 w-40"
                />
              </div>
            </div>

            <div className="space-y-2 max-h-[380px] overflow-y-auto">
              {filteredUrls.map((u) => {
                const isActive = activeFrameUrl === u.url;
                return (
                  <div
                    key={u.id}
                    onClick={() => setActiveFrameUrl(u.url)}
                    className={`p-3 rounded-lg border transition-all cursor-pointer space-y-1.5 ${
                      isActive ? 'bg-indigo-950/40 border-indigo-600 shadow' : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-white truncate">{u.title}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-indigo-300">
                        {u.category}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">{u.url}</div>
                    <div className="flex items-center justify-between pt-1 text-[10px] text-slate-500">
                      <span>{u.quadrant}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(u.id);
                        }}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Live In-App Browser Frame */}
        <div className="lg:col-span-7 bg-slate-900/80 border border-slate-800 rounded-xl p-5 flex flex-col h-[650px]">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-2 min-w-0 font-mono text-xs text-slate-300 truncate">
              <Globe className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="truncate">{activeFrameUrl}</span>
            </div>
            <a
              href={activeFrameUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition-colors cursor-pointer shrink-0"
            >
              <span>Open in New Tab</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="flex-1 mt-4 bg-slate-950 rounded-xl border border-slate-800 overflow-hidden relative">
            <iframe
              src={activeFrameUrl}
              title="Live In-App URL Ingestor"
              className="w-full h-full border-0 bg-white"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
