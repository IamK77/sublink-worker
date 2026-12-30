import { InvalidPayloadError } from '../services/errors.js';

export const ROUTING = { fallback: '🛟 线路容灾', ai: '💬 AI 服务', finance: '💰 金融服务', main: '🚀 节点选择', manual: '👆 手动节点选择' };

// Keep automatic switching outside account selections while preserving manual paths.
export function applyRoutingPolicy(config, policy) {
    if (policy === undefined) return config;
    const fail = () => { throw new InvalidPayloadError('Invalid routing_policy; expected fixed exit/transit and two direct bulk candidates'); };
    if (!policy || ![1, 2, 3, 4, 5].includes(policy.version) || Object.keys(policy).sort().join(',') !==
        (policy.version === 2 ? 'bulk,exit,manual,transit,version' : [3, 4, 5].includes(policy.version) ? 'ai_choices,bulk,exit,transit,version' : 'bulk,exit,transit,version') ||
        !Array.isArray(policy.bulk) || policy.bulk.length !== 2 || new Set(policy.bulk).size !== 2) fail();
    const direct = new Map((config.proxies || []).filter(p => !p['dialer-proxy']).map(p => [p.name, p]));
    if (![policy.exit, policy.transit, ...policy.bulk].every(n => typeof n === 'string' && direct.has(n)) ||
        policy.exit === policy.transit || policy.bulk.includes(policy.exit)) fail();
    if (policy.version === 2 && (!Array.isArray(policy.manual) || policy.manual.length !== direct.size ||
        new Set(policy.manual).size !== direct.size || policy.manual.some(n => !direct.has(n)))) fail();
    if (policy.version >= 3) {
        const choices = policy.ai_choices;
        const count = policy.version === 5 ? 3 : 4;
        if (!Array.isArray(choices) || choices.length !== count || new Set(choices).size !== count ||
            choices.at(-2) !== '🔓 链式落地' || choices.at(-1) !== ROUTING.main ||
            choices.slice(0, -2).some(n => !direct.has(n)) || (policy.version === 5 && choices[0] !== policy.exit)) fail();
    }
    const result = structuredClone(config);
    const fixed = `${policy.exit}-fixed`;
    if (result.proxies.some(p => p.name === fixed) || result['proxy-groups'].some(g => g.name === ROUTING.fallback)) fail();
    if (policy.version !== 5) result.proxies.push({ ...structuredClone(direct.get(policy.exit)), name: fixed, 'dialer-proxy': policy.transit });
    const groups = new Map(result['proxy-groups'].map(g => [g.name, g]));
    for (const name of [ROUTING.ai, ROUTING.finance, ROUTING.main, '🛑 广告拦截', '📺 哔哩哔哩', '🏠 私有网络', '🔒 国内服务', '⚡ 自动选择', '📹 油管视频', '🎬 流媒体', '🎮 游戏平台']) {
        if (!groups.has(name)) fail();
    }
    groups.get('⚡ 自动选择').proxies = [...policy.bulk];
    for (const name of [ROUTING.ai, ROUTING.finance]) {
        Object.assign(groups.get(name), { type: 'select', proxies: [fixed, policy.exit] });
    }
    if (policy.version === 5) {
        groups.get(ROUTING.finance).proxies = ['🔓 链式落地', policy.exit, ROUTING.main];
    }
    if (policy.version === 2) {
        if (groups.has(ROUTING.manual)) fail();
        const choices = [...policy.manual, ...policy.manual.map(n => `${n}-chain`)];
        result['proxy-groups'].push({ name: ROUTING.manual, type: 'select', proxies: choices });
        groups.get(ROUTING.ai).proxies = [fixed, ROUTING.manual, ...choices];
        const proxies = new Map(result.proxies.map(p => [p.name, p]));
        const allGroups = new Map(result['proxy-groups'].map(g => [g.name, g]));
        const visit = (name, ancestors = []) => {
            if (ancestors.includes(name)) fail();
            const group = allGroups.get(name);
            const proxy = proxies.get(name);
            if (group) {
                if (group.type !== 'select' || !group.proxies?.length) fail();
                for (const member of group.proxies) visit(member, [...ancestors, name]);
            } else if (proxy) {
                if (proxy['dialer-proxy']) visit(proxy['dialer-proxy'], [...ancestors, name]);
            } else fail();
        };
        visit(ROUTING.ai);
    }
    if ([3, 4, 5].includes(policy.version)) {
        if (groups.has(ROUTING.manual) || !groups.has('🔓 链式落地')) fail();
        groups.get(ROUTING.ai).proxies = [...policy.ai_choices];
    }
    const first = (name, target) => {
        const group = groups.get(name);
        if (group.type !== 'select') fail();
        group.proxies = [target, ...group.proxies.filter(n => n !== target)];
    };
    first(ROUTING.main, ROUTING.fallback);
    for (const name of ['📹 油管视频', '🎬 流媒体', '🎮 游戏平台']) first(name, ROUTING.fallback);
    for (const name of ['📺 哔哩哔哩', '🏠 私有网络', '🔒 国内服务']) first(name, 'DIRECT');
    first('🛑 广告拦截', 'REJECT');
    result['proxy-groups'].push({ name: ROUTING.fallback, type: 'fallback', proxies: [...policy.bulk],
        url: 'https://www.gstatic.com/generate_204', interval: 300, lazy: false });
    const privateRule = 'RULE-SET,private-ip,🏠 私有网络,no-resolve';
    if (result.rules.filter(r => r === privateRule).length !== 1) fail();
    result.rules = [privateRule, ...result.rules.filter(r => r !== privateRule)];
    if ([3, 4, 5].includes(policy.version)) {
        const proxies = new Map(result.proxies.map(p => [p.name, p]));
        const allGroups = new Map(result['proxy-groups'].map(g => [g.name, g]));
        const visit = (name, ancestors = [], allowAutomatic = false) => {
            if (ancestors.includes(name)) fail();
            const group = allGroups.get(name);
            const proxy = proxies.get(name);
            if (group) {
                if (!(allowAutomatic ? ['select', 'fallback', 'url-test', 'load-balance'] : ['select']).includes(group.type) || !group.proxies?.length) fail();
                for (const member of group.proxies) visit(member, [...ancestors, name], allowAutomatic || ((name === ROUTING.ai || (policy.version === 5 && name === ROUTING.finance)) && member === ROUTING.main));
            } else if (proxy) {
                if (proxy['dialer-proxy']) visit(proxy['dialer-proxy'], [...ancestors, name], allowAutomatic);
            } else if (!(allowAutomatic && ['DIRECT', 'REJECT'].includes(name))) fail();
        };
        visit(ROUTING.ai);
        if (policy.version === 5) {
            const infrastructure = new Set([ROUTING.main, '🔗 中转站', '🔓 链式落地']);
            for (const group of allGroups.values()) {
                if (group.type === 'select' && !infrastructure.has(group.name) &&
                    group.proxies.filter(n => n === ROUTING.main).length !== 1) fail();
            }
            visit(ROUTING.finance);
        }
    }
    if (policy.version >= 4) {
        const dns = ['https://1.1.1.1/dns-query#' + ROUTING.ai, 'https://8.8.8.8/dns-query#' + ROUTING.ai];
        if (!result.dns?.['nameserver-policy']) fail();
        Object.assign(result.dns, { nameserver: [...dns], fallback: [], 'prefer-h3': false });
        result.dns['nameserver-policy']['geosite:geolocation-!cn'] = [...dns];
        result.dns['nameserver-policy']['rule-set:category-ai-!cn'] = [...dns];
        result.rules.splice(1, 0,
            'DOMAIN-REGEX,(^|\\.)(stun|turn)[0-9a-z-]*\\.,' + ROUTING.ai,
            'AND,((NETWORK,UDP),(DST-PORT,3478/5349/19302-19309)),' + ROUTING.ai);
    }
    return result;
}
