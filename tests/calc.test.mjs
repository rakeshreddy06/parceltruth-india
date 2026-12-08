import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calcTrueLogistics, calcVolumetric, calcWhatIfSavings, formatINR,
  generateDisputeTicket, roundToSlab,
} from '../js/calc.js';
import { BOX_PRESETS, CATEGORY_PRESETS } from '../js/data.js';

const zeroReturns = {
  orderValue: 100, productCogs: 20, adCostPerOrder: 20, forwardFreight: 10,
  gstOnFreightPct: 0, codSharePct: 100, codFeeFlat: 10, codFeePct: 0,
  codRtoPct: 0, prepaidRtoPct: 0, rtoMultiplier: 1,
  weightDisputeRatePct: 0, avgWeightDisputePenalty: 0, monthlyOrders: 100,
};
const parcel = { lengthCm: 20, breadthCm: 15, heightCm: 8, deadWeightKg: 0.35 };

function assertRounded(actual, expected, decimals, field) {
  const tolerance = 0.5 * 10 ** -decimals + 1e-9;
  assert.ok(Math.abs(actual - expected) <= tolerance, `${field}: ${actual} should round from ${expected}`);
}

// A dispatched cohort ledger tallies four outcomes before dividing by deliveries.
function cohortLedger(p, codRtoPct = p.codRtoPct, codSharePct = p.codSharePct, count = p.monthlyOrders) {
  const cod = count * codSharePct / 100;
  const prepaid = count - cod;
  const codBack = cod * codRtoPct / 100;
  const prepaidBack = prepaid * p.prepaidRtoPct / 100;
  const codDelivered = cod - codBack;
  const prepaidDelivered = prepaid - prepaidBack;
  const delivered = codDelivered + prepaidDelivered;
  const returned = codBack + prepaidBack;
  const gst = 1 + p.gstOnFreightPct / 100;
  const forward = p.forwardFreight * gst;
  const reverse = p.rtoMultiplier * forward;
  const codFees = codDelivered * Math.max(p.codFeeFlat, p.orderValue * p.codFeePct / 100) * gst;
  const disputes = count * p.weightDisputeRatePct / 100 * p.avgWeightDisputePenalty * gst;
  const freight = count * forward + returned * reverse;
  const rtoBurn = returned * (forward + reverse);
  const logistics = freight + codFees + disputes;
  const ads = count * p.adCostPerOrder;
  const profit = delivered * (p.orderValue - p.productCogs) - ads - logistics;
  return { delivered, returned, forward, codFees, disputes, rtoBurn, logistics, ads, profit };
}

test('formatINR uses lakh/crore groupings, rounding, decimals and a leading minus', () => {
  assert.equal(formatINR(12345678.6), '₹1,23,45,679');
  assert.equal(formatINR(-1234567.895, 2), '-₹12,34,567.90');
  assert.equal(formatINR(12, 2), '₹12.00');
  assert.equal(formatINR(0), '₹0');
  assert.equal(formatINR(NaN), '₹0');
  assert.equal(formatINR(Infinity), '₹0');
});

test('roundToSlab handles exact half and whole kg, tiny positive weights, upward rounding and float noise', () => {
  assert.equal(roundToSlab(1e-15), 0.5);
  assert.equal(roundToSlab(1e-13, 1), 1);
  assert.equal(roundToSlab(0.49999999999999994), 0.5);
  assert.equal(roundToSlab(0.5), 0.5);
  assert.equal(roundToSlab(0.5 + Number.EPSILON), 0.5);
  assert.equal(roundToSlab(0.5 + 1e-11), 1);
  assert.equal(roundToSlab(0.5000002), 1);
  assert.equal(roundToSlab(0.500001), 1);
  assert.equal(roundToSlab(1.000001, 1), 2);
  assert.equal(roundToSlab(0.51, 0.25), 0.75);
  assert.equal(roundToSlab(0), 0.5);
  assert.equal(roundToSlab(-0.2), 0.5);
  assert.equal(roundToSlab(NaN, 1), 1);
});

test('calcVolumetric compares divisors before billing and applies +1 cm on each axis', () => {
  const normal = calcVolumetric(parcel);
  assert.deepEqual(normal, {
    volumetricKg: 0.48, deadWeightKg: 0.35, chargeableKg: 0.48,
    billedSlabKg: 0.5, billedBy: 'volumetric', divisor: 5000,
    bulgedVolumetricKg: 0.605, bulgedSlabKg: 1, bulgeCausesJump: true,
    estFreight: 45, bulgeExtraPerOrder: 45, trimOpportunity: null,
  });
  const alternate = calcVolumetric({ ...parcel, divisor: 4000 });
  assert.equal(alternate.divisor, 4000);
  assert.equal(alternate.volumetricKg, 0.6);
  assert.equal(alternate.bulgedVolumetricKg, 0.756);
  assert.equal(alternate.billedSlabKg, 1);
  assert.equal(alternate.estFreight, 90);
  assert.equal(alternate.bulgeExtraPerOrder, 0);
  assert.equal(alternate.bulgeCausesJump, false);
});

test('calcVolumetric uses dead weight when heavier and cannot recommend trimming below it', () => {
  const heavy = calcVolumetric({ ...parcel, deadWeightKg: 1.1, slabKg: 1, ratePerSlab: 60 });
  assert.equal(heavy.chargeableKg, 1.1);
  assert.equal(heavy.billedBy, 'dead');
  assert.equal(heavy.billedSlabKg, 2);
  assert.equal(heavy.estFreight, 120);
  assert.equal(heavy.bulgeCausesJump, false);
  assert.equal(heavy.trimOpportunity, null);
  const volumetricButTooHeavy = calcVolumetric({ lengthCm: 30, breadthCm: 20, heightCm: 11, deadWeightKg: 1.1 });
  assert.equal(volumetricButTooHeavy.billedBy, 'volumetric');
  assert.equal(volumetricButTooHeavy.trimOpportunity, null);
});

test('calcVolumetric trim opportunity really drops one billed slab and the saving uses the selected rate', () => {
  const shoebox = { lengthCm: 30, breadthCm: 20, heightCm: 11, deadWeightKg: 0.65, ratePerSlab: 55 };
  const original = calcVolumetric(shoebox);
  assert.deepEqual(original.trimOpportunity, {
    targetSlabKg: 1, targetHeightCm: 8.3, cmToTrim: 2.7,
    savingsPerOrder: 55, savingsPer1000: 55000,
  });
  const atTarget = calcVolumetric({ ...shoebox, heightCm: 8.3 });
  assert.equal(atTarget.billedSlabKg, 1);
  assert.equal(original.estFreight - atTarget.estFreight, 55);
  assert.equal(calcVolumetric({ ...shoebox, heightCm: 8.4 }).billedSlabKg, 1.5);
  const zeroRate = calcVolumetric({ ...shoebox, ratePerSlab: 0 });
  assert.deepEqual(zeroRate.trimOpportunity, {
    targetSlabKg: 1, targetHeightCm: 8.3, cmToTrim: 2.7,
    savingsPerOrder: 0, savingsPer1000: 0,
  });
});

test('all four box presets match independent volume and upward billing fixtures', () => {
  const expected = [[0.4, 0.5], [1.32, 1.5], [0.48, 0.5], [3.456, 3.5]];
  assert.equal(BOX_PRESETS.length, expected.length);
  for (const [i, box] of BOX_PRESETS.entries()) {
    const { volumetricKg, billedSlabKg } = calcVolumetric({
      lengthCm: box.l, breadthCm: box.b, heightCm: box.h, deadWeightKg: box.dead,
    });
    assert.deepEqual([volumetricKg, billedSlabKg], expected[i], box.name);
  }
});

test('calcTrueLogistics satisfies the exact cost identity in a 100-order ledger', () => {
  const p = {
    ...zeroReturns, orderValue: 200, productCogs: 60, adCostPerOrder: 20,
    forwardFreight: 20, gstOnFreightPct: 25, codSharePct: 50,
    codFeeFlat: 10, codFeePct: 10, codRtoPct: 40, prepaidRtoPct: 10,
    rtoMultiplier: 2, weightDisputeRatePct: 20, avgWeightDisputePenalty: 30,
  };
  const r = calcTrueLogistics(p);
  // 75 deliveries, 25 returns, and 30 delivered COD orders.
  // ₹2500 outward + ₹1250 reverse + ₹750 collection + ₹750 disputed weight.
  assert.equal(r.deliveredOrdersPerMonth, 75);
  assert.equal(r.rtoOrdersPerMonth, 25);
  assert.equal(r.trueLogisticsPerDelivered, 70);
  assert.equal(r.monthlyTotalLogistics, 5250);
  assert.equal(r.monthlyTotalLogistics, 75 * (r.forwardInclGst + r.rtoBurnPerDelivered + r.codFeePerDelivered + r.weightDisputePerDelivered));
  assert.equal(r.monthlyRtoBurn, 1875);
  assert.equal(r.monthlyNetProfit, 75 * (200 - 60) - 2000 - 5250);
  assert.equal(r.netProfitPerDelivered, 43.33);
});

test('calcTrueLogistics handles zero COD and zero RTO independently', () => {
  const noCod = calcTrueLogistics({ ...zeroReturns, codSharePct: 0, codRtoPct: 90, prepaidRtoPct: 20 });
  assert.equal(noCod.blendedRtoPct, 20);
  assert.equal(noCod.codFeePerDelivered, 0);
  assert.equal(noCod.trueLogisticsPerDelivered, 15);
  assert.equal(noCod.netProfitPerDelivered, 40);
  assert.equal(noCod.breakEvenCodRtoPct, null);
  assert.equal(noCod.breakEvenCodRtoStatus, 'no_cod');
  const noReturns = calcTrueLogistics(zeroReturns);
  assert.equal(noReturns.deliveredPct, 100);
  assert.equal(noReturns.rtoBurnPerDelivered, 0);
  assert.equal(noReturns.codFeePerDelivered, 10);
  assert.equal(noReturns.netProfitPerDelivered, 40);
  const neither = calcTrueLogistics({ ...zeroReturns, codSharePct: 0, forwardFreight: 0 });
  assert.equal(neither.trueLogisticsPerDelivered, 0);
  assert.equal(neither.multiplierVsHeadline, 0);
  assert.equal(neither.netProfitPerDelivered, 60);
});

test('break-even COD RTO is 50% for a hand-solved case and does not depend on current RTO', () => {
  // Profit per dispatch is ₹40 − ₹80 × the COD return fraction.
  const base = calcTrueLogistics(zeroReturns);
  assert.equal(base.breakEvenCodRtoPct, 50);
  assert.equal(base.breakEvenCodRtoStatus, 'max_profitable');
  const before = calcTrueLogistics({ ...zeroReturns, codRtoPct: 49.9 });
  const at = calcTrueLogistics({ ...zeroReturns, codRtoPct: 50 });
  const after = calcTrueLogistics({ ...zeroReturns, codRtoPct: 50.1 });
  assert.ok(before.netProfitPerDelivered > 0);
  assert.equal(at.netProfitPerDelivered, 0);
  assert.ok(after.netProfitPerDelivered < 0);
  assert.equal(after.breakEvenCodRtoPct, 50);
  assert.equal(after.breakEvenCodRtoStatus, 'max_profitable');
});

test('breakEvenCodRtoStatus covers all six analytical regimes and exact 0%/100% crossings', () => {
  // no_cod
  const noCod = calcTrueLogistics({ ...zeroReturns, codSharePct: 0 });
  assert.deepEqual([noCod.breakEvenCodRtoPct, noCod.breakEvenCodRtoStatus], [null, 'no_cod']);

  // always_profitable (zero slope and positive profit across 0%–100%)
  const flatProfit = calcTrueLogistics({
    ...zeroReturns, productCogs: 80, adCostPerOrder: 0, forwardFreight: 0,
    codSharePct: 50, codFeeFlat: 20,
  });
  assert.deepEqual([flatProfit.breakEvenCodRtoPct, flatProfit.breakEvenCodRtoStatus], [null, 'always_profitable']);

  // always_loss (negative slope, zero slope, and positive slope that stays negative at 100%)
  const negSlopeLoss = calcTrueLogistics({
    ...zeroReturns, productCogs: 90, adCostPerOrder: 20, forwardFreight: 10, codFeeFlat: 0,
  });
  assert.deepEqual([negSlopeLoss.breakEvenCodRtoPct, negSlopeLoss.breakEvenCodRtoStatus], [null, 'always_loss']);
  const flatLoss = calcTrueLogistics({
    ...zeroReturns, productCogs: 80, adCostPerOrder: 20, forwardFreight: 0,
    codSharePct: 50, codFeeFlat: 20,
  });
  assert.deepEqual([flatLoss.breakEvenCodRtoPct, flatLoss.breakEvenCodRtoStatus], [null, 'always_loss']);
  const posSlopeLoss = calcTrueLogistics({
    ...zeroReturns, productCogs: 80, adCostPerOrder: 20, forwardFreight: 0,
    codSharePct: 50, codFeeFlat: 50,
  });
  assert.deepEqual([posSlopeLoss.breakEvenCodRtoPct, posSlopeLoss.breakEvenCodRtoStatus], [null, 'always_loss']);

  // always_breakeven (zero slope and zero profit at every COD RTO rate)
  const alwaysZero = calcTrueLogistics({
    ...zeroReturns, productCogs: 80, adCostPerOrder: 10, forwardFreight: 0,
    codSharePct: 50, codFeeFlat: 20,
  });
  assert.ok(Object.is(alwaysZero.breakEvenCodRtoPct, 0));
  assert.equal(alwaysZero.breakEvenCodRtoStatus, 'always_breakeven');

  // Exact 0% and 100% crossings with negative slope (max_profitable)
  const maxAt0 = calcTrueLogistics({
    ...zeroReturns, productCogs: 60, adCostPerOrder: 20, forwardFreight: 10, codFeeFlat: 10,
  });
  assert.ok(Object.is(maxAt0.breakEvenCodRtoPct, 0));
  assert.equal(maxAt0.breakEvenCodRtoStatus, 'max_profitable');
  const maxAt100 = calcTrueLogistics({
    ...zeroReturns, productCogs: 20, adCostPerOrder: 0, forwardFreight: 20,
    codSharePct: 50, codFeeFlat: 0, rtoMultiplier: 2,
  });
  assert.deepEqual([maxAt100.breakEvenCodRtoPct, maxAt100.breakEvenCodRtoStatus], [100, 'max_profitable']);

  // Exact 0% and 100% crossings with positive slope (min_profitable)
  const minAt0 = calcTrueLogistics({
    ...zeroReturns, productCogs: 80, adCostPerOrder: 0, forwardFreight: 0,
    codSharePct: 50, codFeeFlat: 40,
  });
  assert.ok(Object.is(minAt0.breakEvenCodRtoPct, 0));
  assert.equal(minAt0.breakEvenCodRtoStatus, 'min_profitable');
  const minAt100 = calcTrueLogistics({
    ...zeroReturns, productCogs: 80, adCostPerOrder: 10, forwardFreight: 0,
    codSharePct: 50, codFeeFlat: 40,
  });
  assert.deepEqual([minAt100.breakEvenCodRtoPct, minAt100.breakEvenCodRtoStatus], [100, 'min_profitable']);
});

test('calcWhatIfSavings changes one input at a time and reports each result per 1,000 dispatches', () => {
  const scenario = { ...zeroReturns, codRtoPct: 20, monthlyOrders: 43 };
  assert.deepEqual(calcWhatIfSavings(scenario), { rtoMinus5GainPer1000: 4000, prepaidPlus15GainPer1000: 3900 });
  const lowRates = { ...scenario, codSharePct: 10, codRtoPct: 2 };
  assert.deepEqual(calcWhatIfSavings(lowRates), { rtoMinus5GainPer1000: 160, prepaidPlus15GainPer1000: 1160 });
  assert.deepEqual(calcWhatIfSavings({ ...scenario, codSharePct: 0 }), { rtoMinus5GainPer1000: 0, prepaidPlus15GainPer1000: 0 });
});

for (const { id, params } of CATEGORY_PRESETS) {
  test(`category preset ${id} matches independent dispatch ledger and what-if math`, () => {
    const p = params;
    const ledger = cohortLedger(p);
    const r = calcTrueLogistics(p);
    const d = ledger.delivered;
    const expected = {
      blendedRtoPct: [100 * ledger.returned / p.monthlyOrders, 1],
      deliveredPct: [100 * d / p.monthlyOrders, 1],
      headlineFreightExclGst: [p.forwardFreight, 2],
      forwardInclGst: [ledger.forward, 2],
      rtoBurnPerDelivered: [ledger.rtoBurn / d, 2],
      codFeePerDelivered: [ledger.codFees / d, 2],
      weightDisputePerDelivered: [ledger.disputes / d, 2],
      trueLogisticsPerDelivered: [ledger.logistics / d, 2],
      logisticsPctOfRevenue: [100 * ledger.logistics / d / p.orderValue, 1],
      multiplierVsHeadline: [ledger.logistics / d / p.forwardFreight, 2],
      adCostPerDelivered: [ledger.ads / d, 2],
      netProfitPerDelivered: [ledger.profit / d, 2],
      deliveredOrdersPerMonth: [d, 0],
      rtoOrdersPerMonth: [ledger.returned, 0],
      monthlyNetProfit: [ledger.profit, 0],
      monthlyRtoBurn: [ledger.rtoBurn, 0],
      monthlyTotalLogistics: [ledger.logistics, 0],
    };
    for (const [field, [value, precision]] of Object.entries(expected)) {
      assertRounded(r[field], value, precision, field);
    }

    const p0 = cohortLedger(p, 0).profit;
    const p100 = cohortLedger(p, 100).profit;
    if (p0 > 0 && p100 > 0) {
      assert.equal(r.breakEvenCodRtoPct, null);
      assert.equal(r.breakEvenCodRtoStatus, 'always_profitable');
    } else {
      const crossing = 100 * p0 / (p0 - p100);
      assertRounded(r.breakEvenCodRtoPct, crossing, 1, 'break-even');
      assert.equal(r.breakEvenCodRtoStatus, 'max_profitable');
    }

    const base = cohortLedger(p, p.codRtoPct, p.codSharePct, 1000).profit;
    const lessRto = cohortLedger(p, p.codRtoPct - 5, p.codSharePct, 1000).profit;
    const morePrepaid = cohortLedger(p, p.codRtoPct, p.codSharePct - 15, 1000).profit;
    assert.deepEqual(calcWhatIfSavings(p), {
      rtoMinus5GainPer1000: Math.round(lessRto) - Math.round(base),
      prepaidPlus15GainPer1000: Math.round(morePrepaid) - Math.round(base),
    });
  });
}

test('generateDisputeTicket identifies the shipment and derives chargeable weight and slab', () => {
  const draft = generateDisputeTicket({
    ...parcel, declaredWeightKg: 0.35, chargedWeightKg: 1.5,
    provider: ' Example Carrier ', awb: ' QA-ONLY-104 ', orderId: ' TEST-ORDER-9 ',
    divisor: 4000, slabKg: 0.5,
  });
  assert.match(draft, /^Subject: Weight Discrepancy Dispute — AWB QA-ONLY-104 \(Order TEST-ORDER-9\)\n/);
  assert.match(draft, /Hello Example Carrier Weight Reconciliation Team,/);
  assert.match(draft, /Actual Dead Weight \(sealed with label\): 0\.35 kg/);
  assert.match(draft, /Outer Dimensions \(L x B x H\): 20 cm x 15 cm x 8 cm/);
  assert.match(draft, /Volumetric Weight \(20 x 15 x 8 \/ 4000\): 0\.6 kg/);
  assert.match(draft, /Correct Chargeable Weight: 0\.6 kg \(Billing Slab: 1 kg\)/);
  assert.match(draft, /Billed \/ Charged by Courier: 1\.5 kg/);
  assert.match(draft, /Single-frame photo.*AWB QA-ONLY-104/);
  assert.match(draft, /Measuring-tape photos/);
});

test('generateDisputeTicket provides placeholders for omitted shipment identifiers', () => {
  const draft = generateDisputeTicket({ ...parcel, declaredWeightKg: 0.35, chargedWeightKg: 1 });
  assert.match(draft, /AWB \[AWB_NUMBER\] \(Order \[ORDER_ID\]\)/);
  assert.match(draft, /Hello Shipping Partner Weight Reconciliation Team,/);
  assert.match(draft, /Billing Slab: 0\.5 kg/);
});

// Verified regression cases for previously reported calculator defects.
test('true excess above a slab is not erased by float noise handling', () => {
  const result = calcVolumetric({ lengthCm: 8.9, breadthCm: 24.1, heightCm: 104.9, deadWeightKg: 0.35 });
  assert.equal(result.billedSlabKg, 5);
  assert.equal(result.estFreight, 450);
});

test('break-even is solved across the full accepted COD RTO range', () => {
  const p = { ...zeroReturns, productCogs: 0, adCostPerOrder: 0, forwardFreight: 4, codFeeFlat: 0, codRtoPct: 95 };
  // 100 × (1 − r) − 4 − 4r = 0 at r = 96/104.
  const result = calcTrueLogistics(p);
  assert.equal(result.breakEvenCodRtoPct, 92.3);
  assert.equal(result.breakEvenCodRtoStatus, 'max_profitable');
});

test('break-even detects a positive profit slope when COD fees exceed delivered margin', () => {
  const p = { ...zeroReturns, productCogs: 80, adCostPerOrder: 0, forwardFreight: 0, codSharePct: 50, codFeeFlat: 50 };
  // Profit per dispatch is −₹5 + ₹15 × the COD return fraction.
  const at50 = calcTrueLogistics({ ...p, codRtoPct: 50 });
  assert.equal(at50.netProfitPerDelivered, 3.33);
  assert.equal(at50.breakEvenCodRtoPct, 33.3);
  assert.equal(at50.breakEvenCodRtoStatus, 'min_profitable');
  const at0 = calcTrueLogistics(p);
  assert.equal(at0.breakEvenCodRtoPct, 33.3);
  assert.equal(at0.breakEvenCodRtoStatus, 'min_profitable');
});

test('the DTDC Surface rate-card divisor affects calculation and billing and invalid divisors default to 5000', () => {
  const result = calcVolumetric({ ...parcel, divisor: 4750 });
  assert.deepEqual([result.divisor, result.volumetricKg, result.billedSlabKg], [4750, 0.505, 1]);
  for (const invalid of [0, -4000, NaN, Infinity, '']) {
    assert.equal(calcVolumetric({ ...parcel, divisor: invalid }).divisor, 5000);
  }
});
