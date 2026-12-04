import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import dotenv from 'dotenv';

let env = {};
for (const file of ['.env', '.env.production', '.env.local', '.env.production.local']) {
  if (fs.existsSync(file)) Object.assign(env, dotenv.parse(fs.readFileSync(file)));
}
Object.assign(env, process.env);
const failures = [];
if (!env.JWT_SECRET || Buffer.byteLength(env.JWT_SECRET) < 32 || /replace|change.this|your.secret/i.test(env.JWT_SECRET)) failures.push('JWT_SECRET must be a random secret of at least 32 bytes.');
if (!env.MONGODB_URI) failures.push('MONGODB_URI is missing.');
if (env.TRUST_PROXY !== 'true') failures.push('Configure nginx to overwrite X-Real-IP and set TRUST_PROXY=true.');
if (!env.CORS_ORIGIN || env.CORS_ORIGIN.includes('*')) failures.push('Set CORS_ORIGIN to your exact HTTPS website origin.');
for (const file of ['.env', '.env.production', '.env.local', '.env.production.local']) {
  try {
    const commits = execFileSync('git', ['log', '--all', '--format=%H', '--', file], {encoding:'utf8'}).trim().split(/\s+/).filter(Boolean);
    for (const commit of commits) {
      let old;
      try { old = dotenv.parse(execFileSync('git', ['show', `${commit}:${file}`], {stdio:['ignore','pipe','ignore']})); } catch { continue; }
      for (const key of ['JWT_SECRET','MONGODB_URI','GOOGLE_MAPS_API_KEY','ADMIN_PASSWORD','FIREBASE_SERVICE_ACCOUNT_JSON']) {
        if (old[key] && old[key] === env[key]) failures.push(`${key} matches a value committed in Git history: rotate/revoke it before deployment.`);
      }
    }
  } catch { failures.push('Cannot inspect Git history; run from the full backend Git checkout.'); }
}
if (failures.length) {
  for (const failure of new Set(failures)) console.error(`FAIL: ${failure}`);
  process.exitCode = 1;
} else console.log('PASS: environment preflight. Firewall, TLS, nginx and provider key restrictions still require server-side verification.');
