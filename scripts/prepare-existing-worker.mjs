import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The deployed binding is authoritative: namespace names and checked-in example IDs can drift.
export function preserveExistingBinding(config, subdomain, settings, expectedSubdomain) {
    if (subdomain.subdomain !== expectedSubdomain) throw new Error('Cloudflare account subdomain does not match the deployment target');
    const bindings = settings.bindings || [];
    const kv = bindings.filter(b => b.name === 'SUBLINK_KV' && b.type === 'kv_namespace');
    if (kv.length !== 1 || !/^[a-f0-9]{32}$/i.test(kv[0].namespace_id)) throw new Error('Existing SUBLINK_KV binding is missing or ambiguous');
    if (bindings.some(b => !(b.name === 'SUBLINK_KV' && b.type === 'kv_namespace') && !(b.name === 'ASSETS' && b.type === 'assets'))) {
        throw new Error('Additional live bindings require review before deployment');
    }
    const pattern = /(binding\s*=\s*"SUBLINK_KV"\s*,\s*id\s*=\s*")[^"]+("\s*})/g;
    if ([...config.matchAll(pattern)].length !== 1) throw new Error('Expected exactly one SUBLINK_KV entry in wrangler.toml');
    return config.replace(pattern, (_, prefix, suffix) => prefix + kv[0].namespace_id + suffix);
}

async function main() {
    const token = process.env.CLOUDFLARE_API_TOKEN;
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const expected = process.env.EXPECTED_WORKERS_SUBDOMAIN;
    if (!token || !/^[a-f0-9]{32}$/i.test(account || '') || !expected) throw new Error('Deployment credentials or expected subdomain are missing');
    const config = readFileSync('wrangler.toml', 'utf8');
    const worker = config.match(/^name\s*=\s*"([a-z0-9-]+)"/m)?.[1];
    if (worker !== 'sublink-worker') throw new Error('Unexpected Worker name');
    const get = async path => {
        const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/${path}`, {
            headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(30000)
        });
        if (!response.ok) throw new Error(`Cloudflare identity/binding check failed (HTTP ${response.status})`);
        const data = await response.json();
        if (!data.success) throw new Error('Cloudflare identity/binding check was rejected');
        return data.result;
    };
    const subdomain = await get('subdomain');
    const settings = await get(`scripts/${worker}/settings`);
    writeFileSync('wrangler.toml', preserveExistingBinding(config, subdomain, settings, expected));
    console.log(`Verified existing ${worker}.${expected}.workers.dev; preserving its live KV namespace. No namespace created.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
