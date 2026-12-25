// Generates a SideStore/AltStore source (apps.json) for the release.
// Usage: REPO=owner/name TAG=v1.0.0 VERSION=1.0.0 BUILD=7 MINOS=16.0 node scripts/make-source.js out/Mesedoboz.ipa
const fs = require('fs');

const ipa = process.argv[2];
const repo = process.env.REPO || 'nbrt-t/mesedoboz';
const tag = process.env.TAG || `v${process.env.VERSION}`;
const app = require('../app.json').expo;

const source = {
  name: 'Mesedoboz',
  identifier: 'hu.nbrt.mesedoboz.source',
  subtitle: 'Családi mesés app',
  website: `https://github.com/${repo}`,
  apps: [
    {
      name: 'Mesedoboz',
      bundleIdentifier: app.ios.bundleIdentifier,
      developerName: 'nbrt-t',
      subtitle: 'Mesék és rádiójátékok gyerekeknek',
      localizedDescription:
        'Előre kiválasztott mesék, rádiójátékok és videók a gyerekeknek. A tartalomlista a repó catalog.json fájljából frissül.',
      iconURL: `https://raw.githubusercontent.com/${repo}/main/assets/icon.png`,
      tintColor: '6C5CE7',
      category: 'entertainment',
      versions: [
        {
          version: process.env.VERSION || app.version,
          buildVersion: String(process.env.BUILD || app.ios.buildNumber || '1'),
          date: new Date().toISOString(),
          size: fs.statSync(ipa).size,
          downloadURL: `https://github.com/${repo}/releases/download/${tag}/Mesedoboz.ipa`,
          minOSVersion: process.env.MINOS || '16.0',
        },
      ],
      appPermissions: { entitlements: [], privacy: {} },
    },
  ],
  news: [],
};

process.stdout.write(JSON.stringify(source, null, 2) + '\n');
