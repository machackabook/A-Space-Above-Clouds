const fs = require('fs');
const path = require('path');

const entitlementsFile = fs.existsSync(path.join(__dirname, 'build', 'entitlements.mac.plist'))
  ? 'build/entitlements.mac.plist'
  : undefined;

module.exports = {
  appId: 'io.nexusstudio.forensic.app',
  productName: 'Nexus Forensic Studio',
  copyright: 'Copyright © Nexus Forensic Studio',
  // Electron 32.3.3 is the final LTS series supporting macOS 10.15 (Catalina).
  electronVersion: '32.3.3',
  asar: true,
  directories: {
    output: 'release/macos-catalina',
    buildResources: 'build',
  },
  files: [
    'dist/**/*',
    'electron/main.cjs',
    'electron/preload.cjs',
    'package.json',
  ],
  extraMetadata: {
    main: 'electron/main.cjs',
  },
  mac: {
    category: 'public.app-category.developer-tools',
    minimumSystemVersion: '10.15.0',
    hardenedRuntime: Boolean(entitlementsFile),
    gatekeeperAssess: false,
    entitlements: entitlementsFile,
    entitlementsInherit: entitlementsFile,
    icon: 'public/pwa-512x512.png',
    target: [
      {
        target: 'dmg',
        arch: ['x64', 'arm64'],
      },
      {
        target: 'zip',
        arch: ['x64', 'arm64'],
      },
    ],
    extendInfo: {
      LSMinimumSystemVersion: '10.15',
      NSMicrophoneUsageDescription:
        'Nexus Forensic Studio uses your microphone for voice match verification and live voice assistant mode.',
      NSHighResolutionCapable: true,
    },
  },
  dmg: {
    title: 'Nexus Forensic Studio (macOS 10.15+)',
    // UDZO (zlib-compressed HFS+) ensures 100% mount compatibility on macOS Catalina 10.15
    format: 'UDZO',
    window: {
      width: 540,
      height: 360,
    },
    contents: [
      {
        x: 140,
        y: 180,
      },
      {
        x: 400,
        y: 180,
        type: 'link',
        path: '/Applications',
      },
    ],
  },
};
