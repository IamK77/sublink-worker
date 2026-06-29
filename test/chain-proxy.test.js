import { describe, it, expect } from 'vitest';
import yaml from 'js-yaml';
import { ClashConfigBuilder } from '../src/builders/ClashConfigBuilder.js';
import { SingboxConfigBuilder } from '../src/builders/SingboxConfigBuilder.js';

// Two real nodes; the relay-chain feature should derive a "-chain" landing
// duplicate of each and expose the Relay (中转站) / Chain Landing (链式落地) groups.
const input = [
    'ss://YWVzLTI1Ni1nY206dGVzdA==@hk.example.com:8388#HK',
    'ss://YWVzLTI1Ni1nY206dGVzdA==@jp.example.com:8388#JP'
].join('\n');

const RELAY = '🔗 中转站';
const LANDING = '🔓 链式落地';

describe('Relay-chain proxy feature', () => {
    describe('Clash (dialer-proxy)', () => {
        it('adds a dialer-proxy landing duplicate per node and the two chain groups', async () => {
            const builder = new ClashConfigBuilder(input, 'minimal', [], null, 'zh-CN', 'test-agent');
            const built = yaml.load(await builder.build());

            const real = built.proxies.filter(p => !p.name.endsWith('-chain'));
            const chain = built.proxies.filter(p => p.name.endsWith('-chain'));
            expect(real.map(p => p.name).sort()).toEqual(['HK', 'JP']);
            expect(chain.map(p => p.name).sort()).toEqual(['HK-chain', 'JP-chain']);

            // Every landing duplicate dials out through the Relay group.
            chain.forEach(p => expect(p['dialer-proxy']).toBe(RELAY));

            const groups = built['proxy-groups'];
            const landingGroup = groups.find(g => g.name === LANDING);
            const relayGroup = groups.find(g => g.name === RELAY);
            expect(landingGroup.proxies.sort()).toEqual(['HK-chain', 'JP-chain']);
            expect(relayGroup.proxies.sort()).toEqual(['HK', 'JP']);

            // Chain Landing is offered as a target inside routing selectors.
            const nodeSelect = groups.find(g => g.name === '🚀 节点选择');
            expect(nodeSelect.proxies).toContain(LANDING);
        });
    });

    describe('Sing-box (detour)', () => {
        it('adds a detour landing duplicate per node and the two chain groups', async () => {
            const builder = new SingboxConfigBuilder(input, 'minimal', [], null, 'zh-CN', 'test-agent');
            const built = await builder.build();
            const outbounds = built.outbounds;

            const real = outbounds.filter(o => o.server && !o.tag.endsWith('-chain'));
            const chain = outbounds.filter(o => o.server && o.tag.endsWith('-chain'));
            expect(real.map(o => o.tag).sort()).toEqual(['HK', 'JP']);
            expect(chain.map(o => o.tag).sort()).toEqual(['HK-chain', 'JP-chain']);

            // Every landing duplicate routes through the Relay selector via detour.
            chain.forEach(o => expect(o.detour).toBe(RELAY));

            const landingGroup = outbounds.find(o => o.tag === LANDING);
            const relayGroup = outbounds.find(o => o.tag === RELAY);
            expect(landingGroup.type).toBe('selector');
            expect(landingGroup.outbounds.sort()).toEqual(['HK-chain', 'JP-chain']);
            expect(relayGroup.outbounds.sort()).toEqual(['HK', 'JP']);

            const nodeSelect = outbounds.find(o => o.tag === '🚀 节点选择');
            expect(nodeSelect.outbounds).toContain(LANDING);
        });
    });
});
