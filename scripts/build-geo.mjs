// Downloads the GeoLite2-City database into ./geo for visitor country/region/city lookups.
// Set GEO_DATABASE_URL or MAXMIND_LICENSE_KEY to use your own source; SKIP_BUILD_GEO to skip.
import { config as loadEnv } from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { entries } from 'tar';

loadEnv({ path: ['.env.local', '.env'], quiet: true });

if (process.env.SKIP_BUILD_GEO) {
  console.log('SKIP_BUILD_GEO is set. Skipping geo setup.');
  process.exit(0);
}

const db = 'GeoLite2-City';

// Support custom URL via environment variable
let url = process.env.GEO_DATABASE_URL;

// Fallback to default URLs if not provided
if (!url) {
  if (process.env.MAXMIND_LICENSE_KEY) {
    url =
      `https://download.maxmind.com/app/geoip_download` +
      `?edition_id=${db}&license_key=${process.env.MAXMIND_LICENSE_KEY}&suffix=tar.gz`;
  } else {
    url = `https://raw.githubusercontent.com/GitSquared/node-geolite2-redist/master/redist/${db}.tar.gz`;
  }
}

const dest = path.resolve(process.cwd(), 'geo');

if (!fs.existsSync(dest)) {
  fs.mkdirSync(dest);
}

// Check if URL points to a direct .mmdb file (already extracted)
const isDirectMmdb = url.endsWith('.mmdb');

// Download handler for compressed tar.gz files: saves every .mmdb in the archive.
// tar 8 reads web streams / async iterables (no more piping into list()).
const downloadCompressed = async url => {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);

  const tarStream = res.body.pipeThrough(new DecompressionStream('gzip'));
  for await (const entry of entries(tarStream)) {
    if (entry.type !== 'File' || !entry.path.endsWith('.mmdb')) continue;
    const filename = path.join(dest, path.basename(entry.path));
    await pipeline(Readable.fromWeb(entry.body), fs.createWriteStream(filename));
    console.log('Saved geo database:', filename);
  }
};

// Download handler for direct .mmdb files
const downloadDirect = (url, originalUrl) =>
  new Promise((resolve, reject) => {
    https.get(url, res => {
      // Follow redirects
      if (res.statusCode === 301 || res.statusCode === 302) {
        downloadDirect(res.headers.location, originalUrl || url)
          .then(resolve)
          .catch(reject);
        return;
      }

      const filename = path.join(dest, path.basename(originalUrl || url));
      const fileStream = fs.createWriteStream(filename);

      res.pipe(fileStream);

      fileStream.on('finish', () => {
        fileStream.close();
        console.log('Saved geo database:', filename);
        resolve();
      });

      fileStream.on('error', e => {
        reject(e);
      });
    });
  });

// Execute download based on file type
if (isDirectMmdb) {
  downloadDirect(url).catch(e => {
    console.error('Failed to download geo database:', e);
    process.exit(1);
  });
} else {
  downloadCompressed(url)
    .catch(e => {
      console.error('Failed to download geo database:', e);
      process.exit(1);
    });
}
