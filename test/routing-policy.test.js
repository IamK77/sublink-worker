import { describe, it, expect } from 'vitest';
import yaml from 'js-yaml';
import { createApp } from '../src/app/createApp.jsx';
import { applyRoutingPolicy } from '../src/builders/routingPolicy.js';

const policy = { version: 1, exit: 'Exit', transit: 'Route', bulk: ['Route', 'Backup'] };
const params = () => new URLSearchParams({ config: ['Route', 'Backup', 'Exit'].map(n =>
    `ss://YWVzLTI1Ni1nY206dGVzdA@${n.toLowerCase()}.example:443#${n}`).join('\n'), selectedRules: 'comprehensive' });

describe('fixed account exit and independent bulk failover', () => {
    it('v5 reuses landing and main for finance and drops the fixed alias without changing v4', async () => {
        const app = createApp({ logger: { error() {} } });
        const input = yaml.load(await (await app.request('http://test/clash?' + params())).text());
        const v4 = { ...policy, version: 4, ai_choices: ['Exit', 'Backup', '🔓 链式落地', '🚀 节点选择'] };
        const expected = applyRoutingPolicy(input, v4);
        const finance = expected['proxy-groups'].find(g => g.name === '💰 金融服务');
        expect(finance.proxies).toEqual(['Exit-fixed', 'Exit']);
        finance.proxies = ['🔓 链式落地', 'Exit', '🚀 节点选择'];
        expected.proxies = expected.proxies.filter(p => p.name !== 'Exit-fixed');
        const ai_choices = ['Exit', '🔓 链式落地', '🚀 节点选择'];
        expected['proxy-groups'].find(g => g.name === '💬 AI 服务').proxies = ai_choices;
        const v5 = { ...v4, version: 5, ai_choices };
        expect(applyRoutingPolicy(input, v5)).toEqual(expected);
        input['proxy-groups'].find(g => g.name === '🚀 节点选择').proxies.push('💰 金融服务');
        expect(() => applyRoutingPolicy(input, v5)).toThrow();
    });
    it('pins AI to a real transit node, without any automatic or mutable group dependency', async () => {
        const app = createApp({ logger: { error() {} } });
        const query = params();
        const legacyResponse = await app.request('http://test/clash?' + query);
        const legacy = yaml.load(await legacyResponse.text());
        query.set('routing_policy', JSON.stringify(policy));
        const response = await app.request('http://test/clash?' + query);
        expect(response.status).toBe(200);
        const actual = yaml.load(await response.text());
        const groups = new Map(actual['proxy-groups'].map(g => [g.name, g]));
        expect(groups.get('💬 AI 服务')).toMatchObject({ type: 'select', proxies: ['Exit-fixed', 'Exit'] });
        expect(groups.get('💰 金融服务')).toMatchObject({ type: 'select', proxies: ['Exit-fixed', 'Exit'] });
        expect(actual.proxies.find(p => p.name === 'Exit-fixed')).toEqual({
            ...legacy.proxies.find(p => p.name === 'Exit'), name: 'Exit-fixed', 'dialer-proxy': 'Route'
        });
        expect(groups.get('🛟 线路容灾')).toMatchObject({ type: 'fallback', proxies: ['Route', 'Backup'] });
        expect(groups.get('⚡ 自动选择').proxies).toEqual(['Route', 'Backup']);
        expect(groups.get('🛑 广告拦截').proxies[0]).toBe('REJECT');
        expect(groups.get('📺 哔哩哔哩').proxies[0]).toBe('DIRECT');
        expect(actual.proxies.slice(0, -1)).toEqual(legacy.proxies);
        expect(actual['rule-providers']).toEqual(legacy['rule-providers']);
        expect([...actual.rules].sort()).toEqual([...legacy.rules].sort());
        expect(actual.rules[0]).toBe('RULE-SET,private-ip,🏠 私有网络,no-resolve');
        expect(applyRoutingPolicy(legacy, undefined)).toEqual(legacy);
    });
    it('rejects invalid policy atomically and returns 400 for malformed JSON', async () => {
        const app = createApp({ logger: { error() {} } });
        const query = params();
        const before = yaml.load(await (await app.request('http://test/clash?' + query)).text());
        for (const change of [{ transit: '🚀 节点选择' }, { bulk: ['Route', 'Exit'] }, { exit: 'Route' }, { bulk: ['Route', 'Route'] }, { version: 2 }, { extra: true }]) {
            const original = structuredClone(before);
            expect(() => applyRoutingPolicy(before, { ...policy, ...change })).toThrow();
            expect(before).toEqual(original);
        }
        query.set('routing_policy', '{broken');
        expect((await app.request('http://test/clash?' + query)).status).toBe(400);
    });
    it('version 4 pins auxiliary DNS and STUN to AI while preserving other configuration', async () => {
        const app = createApp({ logger: { error() {} } });
        const legacy = yaml.load(await (await app.request('http://test/clash?' + params())).text());
        const v3 = { ...policy, version: 3, ai_choices: ['Exit', 'Backup', '🔓 链式落地', '🚀 节点选择'] };
        const old = applyRoutingPolicy(legacy, v3);
        const query = params();
        query.set('routing_policy', JSON.stringify({ ...v3, version: 4 }));
        const response = await app.request('http://test/clash?' + query);
        expect(response.status).toBe(200);
        const actual = yaml.load(await response.text());
        expect(actual.proxies).toEqual(old.proxies);
        expect(actual['proxy-groups']).toEqual(old['proxy-groups']);
        expect(actual['rule-providers']).toEqual(old['rule-providers']);
        expect([actual.rules[0], ...actual.rules.slice(3)]).toEqual(old.rules);
        expect(actual.rules[2]).toBe('AND,((NETWORK,UDP),(DST-PORT,3478/5349/19302-19309)),💬 AI 服务');
        expect(actual.dns.nameserver).toEqual(['https://1.1.1.1/dns-query#💬 AI 服务', 'https://8.8.8.8/dns-query#💬 AI 服务']);
        expect(actual.dns.fallback).toEqual([]);
        expect(actual.dns['nameserver-policy']['geosite:cn,private']).toEqual(old.dns['nameserver-policy']['geosite:cn,private']);
        expect(actual.dns['proxy-server-nameserver']).toEqual(old.dns['proxy-server-nameserver']);
        expect(actual.dns.ipv6).toEqual(old.dns.ipv6);
    });
    it('version 3 reuses landing and main groups with scoped automatic inheritance', async () => {
        const app = createApp({ logger: { error() {} } });
        const query = params();
        const legacy = yaml.load(await (await app.request('http://test/clash?' + query)).text());
        const v3 = { ...policy, version: 3, ai_choices: ['Exit', 'Backup', '🔓 链式落地', '🚀 节点选择'] };
        query.set('routing_policy', JSON.stringify(v3));
        const response = await app.request('http://test/clash?' + query);
        expect(response.status).toBe(200);
        const actual = yaml.load(await response.text());
        const groups = new Map(actual['proxy-groups'].map(g => [g.name, g]));
        expect(groups.get('💬 AI 服务').proxies).toEqual(v3.ai_choices);
        expect(groups.has('👆 手动节点选择')).toBe(false);
        const previous = applyRoutingPolicy(legacy, policy);
        expect(actual.proxies).toEqual(previous.proxies);
        expect(actual.rules).toEqual(previous.rules);
        expect(actual['proxy-groups'].filter(g => g.name !== '💬 AI 服务')).toEqual(previous['proxy-groups'].filter(g => g.name !== '💬 AI 服务'));
        for (const name of ['🚀 节点选择', '🔗 中转站']) {
            const bad = structuredClone(legacy);
            bad['proxy-groups'].find(g => g.name === name).proxies.push('💬 AI 服务');
            expect(() => applyRoutingPolicy(bad, v3)).toThrow();
        }
        const bad = structuredClone(legacy);
        bad['proxy-groups'].find(g => g.name === '🔗 中转站').proxies.push('⚡ 自动选择');
        expect(() => applyRoutingPolicy(bad, v3)).toThrow();
        expect(() => applyRoutingPolicy(legacy, { ...v3, ai_choices: ['Exit', 'Exit', '🔓 链式落地', '🚀 节点选择'] })).toThrow();
    });
    it('version 2 allows every endpoint and chain through manual-only selectors', async () => {
        const app = createApp({ logger: { error() {} } });
        const query = params();
        const legacy = yaml.load(await (await app.request('http://test/clash?' + query)).text());
        const v2 = { ...policy, version: 2, manual: ['Exit', 'Route', 'Backup'] };
        query.set('routing_policy', JSON.stringify(v2));
        const response = await app.request('http://test/clash?' + query);
        expect(response.status).toBe(200);
        const actual = yaml.load(await response.text());
        const groups = new Map(actual['proxy-groups'].map(g => [g.name, g]));
        const members = ['Exit', 'Route', 'Backup', 'Exit-chain', 'Route-chain', 'Backup-chain'];
        expect(groups.get('👆 手动节点选择')).toEqual({ name: '👆 手动节点选择', type: 'select', proxies: members });
        expect(groups.get('💬 AI 服务').proxies).toEqual(['Exit-fixed', '👆 手动节点选择', ...members]);
        expect(groups.get('💰 金融服务').proxies).toEqual(['Exit-fixed', 'Exit']);
        const indirect = structuredClone(legacy);
        indirect['proxy-groups'].find(g => g.name === '🔗 中转站').proxies.push('⚡ 自动选择');
        expect(() => applyRoutingPolicy(indirect, v2)).toThrow();
        expect(() => applyRoutingPolicy(legacy, { ...v2, manual: ['Exit'] })).toThrow();
        expect(actual.proxies.slice(0, -1)).toEqual(legacy.proxies);
        expect(actual.rules).toEqual(applyRoutingPolicy(legacy, policy).rules);
    });
});
