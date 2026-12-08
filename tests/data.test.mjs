import assert from 'node:assert/strict';
import test from 'node:test';
import * as data from '../js/data.js';

const { AGGREGATORS, BOX_PRESETS, CARRIERS, CATEGORY_PRESETS, GLOSSARY, LAST_VERIFIED, SURVIVAL_CHECKLIST } = data;

const officialDomains = {
  shiprocket: ['shiprocket.in'],
  'delhivery-one': ['delhivery.com'],
  nimbuspost: ['nimbuspost.com'],
  shipmozo: ['shipmozo.com'],
  delhivery: ['delhivery.com'],
  bluedart: ['bluedart.com'],
  xpressbees: ['xpressbees.com'],
  dtdc: ['dtdc.com'],
  indiapost: ['indiapost.gov.in'],
};

function nonemptyFields(record, fields) {
  for (const key of fields) {
    assert.equal(typeof record[key], 'string', `${key} must be text`);
    assert.ok(record[key].trim().length > 0, `${key} must contain text`);
  }
}

function uniqueField(records, key) {
  const values = records.map((record) => record[key].trim().toLowerCase());
  assert.equal(new Set(values).size, records.length, `${key} must be unique`);
}

function officialUrl(value, allowedDomains, field) {
  const domains = Array.isArray(allowedDomains) ? allowedDomains : [allowedDomains];
  assert.ok(domains.length > 0, `${field} must declare at least one allow-listed domain`);
  assert.match(value, /^https:\/\/\S+$/, field);
  const url = new URL(value);
  assert.equal(url.protocol, 'https:', field);
  assert.equal(url.username + url.password + url.port, '', field);
  const host = url.hostname.toLowerCase();
  assert.ok(
    domains.some((domain) => host === domain || host.endsWith(`.${domain}`)),
    `${field} host ${host} must match allow-listed domain(s): ${domains.join(', ')}`,
  );
  const referral = /^(?:aff(?:iliate)?(?:[_-]?id)?|ref(?:er(?:ral)?)?(?:[_-]?(?:id|code))?|partner(?:[_-]?id)?|utm_.+|gclid|fbclid)$/i;
  for (const key of url.searchParams.keys()) assert.doesNotMatch(key, referral, field);
  assert.doesNotMatch(decodeURIComponent(url.pathname + url.hash), /(?:^|[\/#?&=])(?:affiliate|affiliates|referral|refer-and-earn)(?:[\/#?&=]|$)/i, field);
}

function verifyProviders(records, fields) {
  uniqueField(records, 'id');
  uniqueField(records, 'name');
  for (const provider of records) {
    nonemptyFields(provider, ['id', 'name', 'sourceUrl', 'sourceLabel', 'reviewedOn', ...fields]);
    assert.match(provider.id, /^[a-z][a-z0-9-]*$/);
    const domains = officialDomains[provider.id];
    assert.ok(domains, `Declare the official source domain(s) for ${provider.name}`);
    officialUrl(provider.sourceUrl, domains, `${provider.name}.sourceUrl`);
    assert.match(provider.reviewedOn, /^\d{4}-\d{2}-\d{2}$/);
    const date = new Date(`${provider.reviewedOn}T00:00:00Z`);
    assert.equal(date.toISOString().slice(0, 10), provider.reviewedOn);
    if (provider.policySources !== undefined) {
      assert.equal(Object.getPrototypeOf(provider.policySources), Object.prototype);
      const entries = Object.entries(provider.policySources);
      assert.ok(entries.length > 0);
      for (const [key, url] of entries) {
        assert.match(key, /^[a-z][a-zA-Z]*$/);
        officialUrl(url, domains, `${provider.name}.policySources.${key}`);
      }
    }
  }
}

test('data.js keeps seven populated exports and a consistent verification date', () => {
  assert.deepEqual(Object.keys(data).sort(), [
    'AGGREGATORS', 'BOX_PRESETS', 'CARRIERS', 'CATEGORY_PRESETS', 'GLOSSARY', 'LAST_VERIFIED', 'SURVIVAL_CHECKLIST',
  ]);
  for (const [key, records] of Object.entries(data)) {
    if (key === 'LAST_VERIFIED') continue;
    assert.ok(Array.isArray(records) && records.length > 0, key);
  }
  assert.match(LAST_VERIFIED, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  const mostRecent = [...AGGREGATORS, ...CARRIERS].map(({ reviewedOn }) => reviewedOn).sort().at(-1);
  const formatter = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  assert.equal(LAST_VERIFIED, formatter.format(new Date(`${mostRecent}T00:00:00Z`)));
});

test('all four category benchmarks are illustrative and match the calculator input schema', () => {
  const percentFields = ['gstOnFreightPct', 'codSharePct', 'codFeePct', 'weightDisputeRatePct'];
  const rtoFields = ['codRtoPct', 'prepaidRtoPct'];
  const moneyFields = ['orderValue', 'productCogs', 'adCostPerOrder', 'forwardFreight', 'codFeeFlat', 'avgWeightDisputePenalty'];
  const fields = [...percentFields, ...rtoFields, ...moneyFields, 'rtoMultiplier', 'monthlyOrders'].sort();
  assert.deepEqual(CATEGORY_PRESETS.map(({ id }) => id), ['fashion', 'beauty', 'electronics', 'home']);
  uniqueField(CATEGORY_PRESETS, 'label');
  for (const preset of CATEGORY_PRESETS) {
    nonemptyFields(preset, ['id', 'label', 'badge', 'note']);
    assert.match(preset.note, /\billustrative benchmark\b/i);
    assert.deepEqual(Object.keys(preset.params).sort(), fields);
    for (const [key, value] of Object.entries(preset.params)) {
      assert.ok(Number.isFinite(value) && value >= 0, `${preset.id}.${key}`);
    }
    for (const key of percentFields) assert.ok(preset.params[key] <= 100, `${preset.id}.${key}`);
    for (const key of rtoFields) assert.ok(preset.params[key] <= 95, `${preset.id}.${key}`);
    assert.ok(preset.params.orderValue >= 1);
    assert.ok(preset.params.rtoMultiplier <= 20);
    assert.ok(Number.isSafeInteger(preset.params.monthlyOrders) && preset.params.monthlyOrders >= 1);
  }
});

test('box presets are uniquely named illustrative measurements within the input bounds', () => {
  assert.equal(BOX_PRESETS.length, 4);
  uniqueField(BOX_PRESETS, 'name');
  for (const preset of BOX_PRESETS) {
    nonemptyFields(preset, ['name', 'note']);
    assert.match(preset.note, /\billustrative\b/i);
    for (const key of ['l', 'b', 'h']) {
      assert.ok(Number.isFinite(preset[key]) && preset[key] >= 0.1 && preset[key] <= 500, `${preset.name}.${key}`);
    }
    assert.ok(Number.isFinite(preset.dead) && preset.dead >= 0.01 && preset.dead <= 1000);
  }
});

test('aggregator policy fields, filter flags and all source links meet the schema', () => {
  verifyProviders(AGGREGATORS, [
    'type', 'subscription', 'codFee', 'codRemittance', 'rtoRule', 'weightDisputeWindow', 'liabilityCap', 'bestFor',
  ]);
  for (const provider of AGGREGATORS) {
    for (const flag of ['noSubscription', 'directNetwork', 'weightFreeze', 'fastCod']) {
      assert.equal(typeof provider[flag], 'boolean', `${provider.name}.${flag}`);
    }
    assert.ok(Array.isArray(provider.watchOuts) && provider.watchOuts.length > 0);
    for (const text of provider.watchOuts) assert.ok(typeof text === 'string' && text.trim());
  }
});

test('carrier service fields and all source links meet the schema, including India Post', () => {
  verifyProviders(CARRIERS, ['coreStrength', 'bestCargo', 'volumetricDivisor', 'directAccount', 'frictionPoints']);
  uniqueField([...AGGREGATORS, ...CARRIERS], 'id');
  assert.deepEqual(CARRIERS.map(({ id }) => id), ['delhivery', 'bluedart', 'xpressbees', 'dtdc', 'indiapost']);
});

test('all URLs in the data belong to allow-listed provider citations on direct HTTPS domains with zero contact links', () => {
  const cited = [...AGGREGATORS, ...CARRIERS].flatMap((p) => [p.sourceUrl, ...Object.values(p.policySources ?? {})]);
  const embedded = JSON.stringify(data).match(/https?:\/\/[^"\\\s]+/gi) ?? [];
  assert.deepEqual(embedded.sort(), cited.sort());
  assert.doesNotMatch(JSON.stringify(data), /(?:mailto:|tel:)/i);
});

test('officialUrl enforces strict allow-listed domains, HTTPS and zero affiliate/tracking links', () => {
  assert.doesNotThrow(() => officialUrl('https://www.indiapost.gov.in/calculate-postage', ['indiapost.gov.in'], 'indiapost'));
  assert.throws(() => officialUrl('https://other.gov.in/page', ['indiapost.gov.in'], 'unallowlisted gov'));
  assert.throws(() => officialUrl('https://evil-indiapost.gov.in/page', ['indiapost.gov.in'], 'lookalike host'));
  assert.throws(() => officialUrl('http://www.indiapost.gov.in/calculate-postage', ['indiapost.gov.in'], 'non-https'));
  assert.throws(() => officialUrl('https://www.indiapost.gov.in/calculate-postage?utm_source=promo', ['indiapost.gov.in'], 'tracking param'));
  assert.throws(() => officialUrl('https://www.shiprocket.in/pricing/?ref=partner1', ['shiprocket.in'], 'referral param'));
  assert.throws(() => officialUrl('https://www.shiprocket.in/affiliate/join', ['shiprocket.in'], 'affiliate path'));
  assert.throws(() => officialUrl('https://user@www.indiapost.gov.in/calculate-postage', ['indiapost.gov.in'], 'credentials'));
});

test('checklist items have stable unique IDs and populated group, title and detail', () => {
  uniqueField(SURVIVAL_CHECKLIST, 'id');
  uniqueField(SURVIVAL_CHECKLIST, 'title');
  for (const item of SURVIVAL_CHECKLIST) {
    nonemptyFields(item, ['id', 'group', 'title', 'detail']);
    assert.match(item.id, /^[a-z][a-z0-9-]*$/);
  }
});

test('glossary entries have unique, populated terms and definitions', () => {
  uniqueField(GLOSSARY, 'term');
  for (const entry of GLOSSARY) nonemptyFields(entry, ['term', 'short', 'detail']);
});
