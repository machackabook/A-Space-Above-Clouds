import React, { useState } from 'react';
import {
  Cpu,
  Download,
  ExternalLink,
  FileCode,
  Lock,
  Network,
  RefreshCw,
  Router,
  Server,
  Settings,
  Shield,
  Terminal,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  TailscaleNodeConfig,
  generateNetgearOpenWrtTailscaleScript,
  generateTailscaleConf,
} from '../utils/tailscaleRouterConfig';

export const TailscaleNetgearRouterView: React.FC = () => {
  const [config, setConfig] = useState<TailscaleNodeConfig>({
    routerModel: 'Netgear R6080 (Ethernet-Only)',
    firmware: 'OpenWrt 23.05.2 (Kernel 5.15)',
    authKey: '',
    subnetRange: '192.168.10.0/24',
    enableExitNode: true,
    enableSubnetRouter: true,
    derpRelay: 'derp-us-nyc.tailscale.com',
    generatedAt: new Date().toISOString(),
  });

  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedConf, setCopiedConf] = useState(false);
  const [meshStatus, setMeshStatus] = useState<'connected' | 'syncing' | 'offline'>('connected');

  const generatedScript = useMemo(() => generateNetgearOpenWrtTailscaleScript(config), [config]);
  const generatedConf = useMemo(() => generateTailscaleConf(config), [config]);

  function useMemo(factory: () => string, deps: unknown[]): string {
    return React.useMemo(factory, deps);
  }

  const handleCopyScript = () => {
    void navigator.clipboard.writeText(generatedScript);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 2500);
  };

  const handleCopyConf = () => {
    void navigator.clipboard.writeText(generatedConf);
    setCopiedConf(true);
    setTimeout(() => setCopiedConf(false), 2500);
  };

  const handleDownloadScript = () => {
    const blob = new Blob([generatedScript], { type: 'text/x-shellscript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tailscale-netgear-bootstrap.sh';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-6 select-text overflow-y-auto">
      {/* Top Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center p-2 bg-indigo-500/10 border border-indigo-500/30 rounded-lg text-indigo-400">
              <Router className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-display font-semibold tracking-tight text-white">
              Tailscale Netgear R6080 Secure Router &amp; Mesh Gateway
            </h1>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            Configure, generate, and host secure Tailscale mesh VPN firmware configs on Netgear Ethernet-only routers for forensic lineage and IRDatabase secure enclaves.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border ${
            meshStatus === 'connected'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
          }`}>
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            <span>Tailscale Mesh: {meshStatus.toUpperCase()}</span>
          </span>
        </div>
      </div>

      {/* Main 2-Column Config & Script Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
        {/* Left Col: Router Parameters */}
        <div className="space-y-6">
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 backdrop-blur-md space-y-4">
            <h2 className="text-sm font-medium text-white flex items-center gap-2">
              <Settings className="w-4 h-4 text-indigo-400" />
              <span>Router &amp; Mesh Parameters</span>
            </h2>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Router Model / Hardware</label>
                <input
                  type="text"
                  value={config.routerModel}
                  onChange={(e) => setConfig({ ...config, routerModel: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">OpenWrt Firmware / Kernel</label>
                <input
                  type="text"
                  value={config.firmware}
                  onChange={(e) => setConfig({ ...config, firmware: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Tailscale Auth Key (tskey-auth-...)</label>
                <input
                  type="password"
                  value={config.authKey}
                  onChange={(e) => setConfig({ ...config, authKey: e.target.value })}
                  placeholder="tskey-auth-..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Advertised Subnet Range</label>
                <input
                  type="text"
                  value={config.subnetRange}
                  onChange={(e) => setConfig({ ...config, subnetRange: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
                />
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-800">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enableExitNode}
                    onChange={(e) => setConfig({ ...config, enableExitNode: e.target.checked })}
                    className="rounded bg-slate-950 border-slate-700 text-indigo-600"
                  />
                  <span className="text-slate-300">Advertise as Tailscale Exit Node</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enableSubnetRouter}
                    onChange={(e) => setConfig({ ...config, enableSubnetRouter: e.target.checked })}
                    className="rounded bg-slate-950 border-slate-700 text-indigo-600"
                  />
                  <span className="text-slate-300">Enable Subnet Router Forwarding</span>
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Right 2 Cols: Generated OpenWrt Bootstrap Script & Config */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 backdrop-blur-md space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-white flex items-center gap-2">
                <Terminal className="w-4 h-4 text-indigo-400" />
                <span>Netgear OpenWrt Bootstrap Script (`tailscale-openwrt-bootstrap.sh`)</span>
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg text-slate-300 transition-colors cursor-pointer"
                >
                  {copiedScript ? 'Copied!' : 'Copy Script'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadScript}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .sh</span>
                </button>
              </div>
            </div>

            <pre className="bg-slate-950 border border-slate-800 rounded-lg p-4 font-mono text-[11px] text-emerald-400 overflow-x-auto max-h-80">
              {generatedScript}
            </pre>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 backdrop-blur-md space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-white flex items-center gap-2">
                <FileCode className="w-4 h-4 text-indigo-400" />
                <span>Router Config File (`tailscale.conf`)</span>
              </h2>
              <button
                type="button"
                onClick={handleCopyConf}
                className="px-3 py-1.5 text-xs font-medium bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg text-slate-300 transition-colors cursor-pointer"
              >
                {copiedConf ? 'Copied!' : 'Copy Config'}
              </button>
            </div>

            <pre className="bg-slate-950 border border-slate-800 rounded-lg p-4 font-mono text-[11px] text-indigo-300 overflow-x-auto max-h-48">
              {generatedConf}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
