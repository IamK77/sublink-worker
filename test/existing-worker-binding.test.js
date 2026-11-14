import { describe, it, expect } from 'vitest';
import { preserveExistingBinding } from '../scripts/prepare-existing-worker.mjs';

const config = 'name = "sublink-worker"\nkv_namespaces = [{ binding = "SUBLINK_KV", id = "obsolete" }]\n';
const subdomain = { subdomain: 'expected' };
const settings = { bindings: [{ name: 'SUBLINK_KV', type: 'kv_namespace', namespace_id: 'a'.repeat(32) }] };

describe('existing Worker binding preservation', () => {
    it('uses the deployed namespace ID without changing other configuration', () => {
        expect(preserveExistingBinding(config, subdomain, settings, 'expected')).toBe(config.replace('obsolete', 'a'.repeat(32)));
    });
    it('rejects the wrong account, missing or duplicate bindings', () => {
        expect(() => preserveExistingBinding(config, subdomain, settings, 'other')).toThrow();
        expect(() => preserveExistingBinding(config, subdomain, { bindings: [] }, 'expected')).toThrow();
        expect(() => preserveExistingBinding(config, subdomain, { bindings: [...settings.bindings, ...settings.bindings] }, 'expected')).toThrow();
    });
    it('refuses to silently drop unrelated deployed bindings', () => {
        expect(() => preserveExistingBinding(config, subdomain, { bindings: [...settings.bindings, { name: 'OTHER', type: 'secret_text' }] }, 'expected')).toThrow();
    });
});
