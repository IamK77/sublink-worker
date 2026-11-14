import { InvalidPayloadError } from '../services/errors.js';

// Opt-in ordering preserves all manual choices; only automatic eligibility narrows.
export function applyChainPolicy(config, policy, names) {
    if (policy === undefined) return config;
    const fail = () => { throw new InvalidPayloadError('Invalid chain_policy; expected complete selector orders and a nonempty automatic subset'); };
    if (!policy || policy.version !== 1 || Object.keys(policy).some(k => !['version', 'transit', 'landing', 'auto'].includes(k))) fail();
    const groups = config['proxy-groups'] || [];
    const updates = [];
    for (const [field, groupName, type, subset] of [
        ['transit', names.transit, 'select', false],
        ['landing', names.landing, 'select', false],
        ['auto', names.auto, 'url-test', true]
    ]) {
        const group = groups.find(g => g.name === groupName);
        const values = policy[field];
        if (!group || group.type !== type || !Array.isArray(values) || values.length === 0 ||
            values.some(v => typeof v !== 'string' || !group.proxies.includes(v)) ||
            new Set(values).size !== values.length || (!subset && values.length !== group.proxies.length)) fail();
        updates.push([group, values]);
    }
    for (const [group, values] of updates) group.proxies = [...values];
    return config;
}
