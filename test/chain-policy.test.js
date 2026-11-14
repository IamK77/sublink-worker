import { describe, it, expect } from 'vitest';
import yaml from 'js-yaml';
import { createApp } from '../src/app/createApp.jsx';
import { applyChainPolicy } from '../src/builders/chainPolicy.js';

const names = { transit: 'transit', landing: 'landing', auto: 'auto' };
const fixture = () => ({ proxies: [{ name: 'A', password: 'unchanged' }], rules: ['MATCH,landing'], 'proxy-groups': [
    { name: 'transit', type: 'select', proxies: ['A', 'B'] },
    { name: 'landing', type: 'select', proxies: ['A-chain', 'B-chain'] },
    { name: 'auto', type: 'url-test', proxies: ['A', 'B'], interval: 300 }
] });
const policy = { version: 1, transit: ['B', 'A'], landing: ['A-chain', 'B-chain'], auto: ['B'] };

describe('opt-in chain policy', () => {
    it('preserves legacy output and changes only permitted member lists', () => {
        const config = fixture();
        expect(applyChainPolicy(config, undefined, names)).toEqual(fixture());
        applyChainPolicy(config, policy, names);
        const expected = fixture();
        expected['proxy-groups'][0].proxies = ['B', 'A'];
        expected['proxy-groups'][2].proxies = ['B'];
        expect(config).toEqual(expected);
    });
    it('rejects missing manual choices, duplicates, unknown targets and empty auto pools atomically', () => {
        for (const bad of [{ transit: ['B'] }, { transit: ['B', 'B'] }, { auto: ['UNKNOWN'] }, { auto: [] }, { version: 2 }]) {
            const config = fixture();
            expect(() => applyChainPolicy(config, { ...policy, ...bad }, names)).toThrow();
            expect(config).toEqual(fixture());
        }
    });
    it('applies policy through /clash and leaves unrelated config identical', async () => {
        const app = createApp({ logger: { error() {} } });
        const params = new URLSearchParams({ config: 'ss://YWVzLTI1Ni1nY206dGVzdA@a.example:443#A\nss://YWVzLTI1Ni1nY206dGVzdA@b.example:443#B', selectedRules: 'minimal' });
        const legacy = yaml.load(await (await app.request('http://test/clash?' + params)).text());
        params.set('chain_policy', JSON.stringify(policy));
        const response = await app.request('http://test/clash?' + params);
        expect(response.status).toBe(200);
        const actual = yaml.load(await response.text());
        legacy['proxy-groups'].find(g => g.name === '🔗 中转站').proxies = ['B', 'A'];
        legacy['proxy-groups'].find(g => g.name === '⚡ 自动选择').proxies = ['B'];
        expect(actual).toEqual(legacy);
        params.set('chain_policy', '{broken');
        expect((await app.request('http://test/clash?' + params)).status).toBe(400);
    });
});
