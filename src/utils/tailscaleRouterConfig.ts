/**
 * Tailscale Netgear R6080 & OpenWrt Router Configuration Generator
 * Generates secure mesh VPN setup scripts, subnet advertisement configs,
 * and Tailscale node status models for forensic lineage isolation.
 */

export interface TailscaleNodeConfig {
  routerModel: string;
  firmware: string;
  authKey: string;
  subnetRange: string;
  enableExitNode: boolean;
  enableSubnetRouter: boolean;
  derpRelay: string;
  generatedAt: string;
}

export function generateNetgearOpenWrtTailscaleScript(config: TailscaleNodeConfig): string {
  return `#!/bin/sh
# ==============================================================================
# Netgear R6080 / OpenWrt Tailscale Mesh VPN Bootstrap for Nexus Forensic Studio
# Router Model: ${config.routerModel} (${config.firmware})
# Subnet Advertised: ${config.subnetRange}
# Generated At: ${config.generatedAt}
# ==============================================================================

echo "[*] Initializing Tailscale secure mesh secure client on ${config.routerModel}..."

# 1. Update package lists and install tailscale / iptables-mod-nat
opkg update
opkg install tailscale iptables-mod-nat ip-full kmod-tun

# 2. Enable and start Tailscale daemon
/etc/init.d/tailscale enable
/etc/init.d/tailscale start

# 3. Authenticate with Tailscale mesh network
echo "[*] Authenticating with Tailscale control plane..."
tailscale up \\
  --authkey="${config.authKey || 'tskey-auth-placeholder-replace-me'}" \\
  --advertise-routes="${config.subnetRange}" \\
  ${config.enableExitNode ? '--advertise-exit-node' : ''} \\
  --accept-dns=true \\
  --hostname="nexus-netgear-r6080-enclave"

# 4. Configure firewall forwarding rules for secure forensic IRdatabase isolation
uci add firewall forward
uci set firewall.@forward[-1].name='TailscaleToLAN'
uci set firewall.@forward[-1].source='tailscale0'
uci set firewall.@forward[-1].destination='lan'
uci set firewall.@forward[-1].target='ACCEPT'
uci commit firewall

/etc/init.d/firewall restart

echo "[+] Tailscale secure mesh VPN successfully established on Netgear R6080!"
tailscale status
`;
}

export function generateTailscaleConf(config: TailscaleNodeConfig): string {
  return `[TailscaleMeshConfig]
RouterModel=${config.routerModel}
Firmware=${config.firmware}
Subnet=${config.subnetRange}
ExitNode=${config.enableExitNode ? 'true' : 'false'}
SubnetRouter=${config.enableSubnetRouter ? 'true' : 'false'}
DerpRelay=${config.derpRelay}
Status=SECURE_MESH_ACTIVE
AuthKey=${config.authKey ? config.authKey.slice(0, 8) + '...' : 'NONE'}
`;
}
