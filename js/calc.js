/**
 * ParcelTruth India — Core Supply-Chain & Parcel Logistics Calculations
 * Pure ES module (shared between browser UI and Node unit tests).
 */

export function formatINR(amount, decimals = 0) {
  if (!Number.isFinite(amount)) return "₹0";
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  return (
    sign +
    "₹" +
    abs.toLocaleString("en-IN", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
  );
}

export function roundToSlab(weightKg, slabKg = 0.5) {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return slabKg;
  const slabs = Math.max(1, Math.ceil(weightKg / slabKg - 1e-12));
  return Number((slabs * slabKg).toFixed(2));
}

export function calcVolumetric({
  lengthCm,
  breadthCm,
  heightCm,
  deadWeightKg,
  divisor = 5000,
  slabKg = 0.5,
  ratePerSlab = 45,
}) {
  const L = Math.max(0.1, Number(lengthCm) || 0);
  const B = Math.max(0.1, Number(breadthCm) || 0);
  const H = Math.max(0.1, Number(heightCm) || 0);
  const dead = Math.max(0.01, Number(deadWeightKg) || 0);
  const parsedDivisor = Number(divisor);
  const div = Number.isFinite(parsedDivisor) && parsedDivisor > 0 ? parsedDivisor : 5000;
  const slab = Math.max(0.25, Number(slabKg) || 0.5);
  const slabRate = Math.max(0, Number(ratePerSlab) || 0);

  const volumetricKg = (L * B * H) / div;
  const chargeableKg = Math.max(dead, volumetricKg);
  const billedSlabKg = roundToSlab(chargeableKg, slab);
  const billedBy = volumetricKg > dead ? "volumetric" : "dead";

  // Simulate a +1 cm carton/polybag bulge on each axis at automated hub laser sorters
  const bulgedVolumetricKg = ((L + 1) * (B + 1) * (H + 1)) / div;
  const bulgedChargeableKg = Math.max(dead, bulgedVolumetricKg);
  const bulgedSlabKg = roundToSlab(bulgedChargeableKg, slab);
  const bulgeCausesJump = bulgedSlabKg > billedSlabKg;

  const slabsCount = Math.round(billedSlabKg / slab);
  const bulgedSlabsCount = Math.round(bulgedSlabKg / slab);
  const estFreight = slabsCount * slabRate;
  const bulgedEstFreight = bulgedSlabsCount * slabRate;
  const bulgeExtraPerOrder = Math.max(0, bulgedEstFreight - estFreight);

  // Check if trimming box height slightly drops it into the previous slab
  const prevSlabKg = Number((billedSlabKg - slab).toFixed(2));
  let trimOpportunity = null;
  if (prevSlabKg >= slab && billedBy === "volumetric" && dead <= prevSlabKg) {
    const maxVolumeForPrevSlab = prevSlabKg * div;
    const maxHeightCm = Math.floor((maxVolumeForPrevSlab / (L * B)) * 10) / 10;
    const cmToTrim = Number((H - maxHeightCm).toFixed(1));
    if (maxHeightCm >= 1 && cmToTrim > 0 && cmToTrim <= Math.max(4, H * 0.35)) {
      trimOpportunity = {
        targetSlabKg: prevSlabKg,
        targetHeightCm: maxHeightCm,
        cmToTrim,
        savingsPerOrder: slabRate,
        savingsPer1000: slabRate * 1000,
      };
    }
  }

  return {
    volumetricKg: Number(volumetricKg.toFixed(3)),
    deadWeightKg: Number(dead.toFixed(3)),
    chargeableKg: Number(chargeableKg.toFixed(3)),
    billedSlabKg,
    billedBy,
    divisor: div,
    bulgedVolumetricKg: Number(bulgedVolumetricKg.toFixed(3)),
    bulgedSlabKg,
    bulgeCausesJump,
    estFreight: Number(estFreight.toFixed(2)),
    bulgeExtraPerOrder: Number(bulgeExtraPerOrder.toFixed(2)),
    trimOpportunity,
  };
}

export function calcTrueLogistics(rawParams) {
  const orderValue = Math.max(1, Number(rawParams.orderValue) || 0);
  const productCogs = Math.max(0, Number(rawParams.productCogs) || 0);
  const adCostPerOrder = Math.max(0, Number(rawParams.adCostPerOrder) || 0);
  const forwardFreight = Math.max(0, Number(rawParams.forwardFreight) || 0);
  const gstOnFreightPct = Math.max(0, Number(rawParams.gstOnFreightPct ?? 18));
  const codSharePct = Math.min(100, Math.max(0, Number(rawParams.codSharePct) || 0));
  const codFeeFlat = Math.max(0, Number(rawParams.codFeeFlat) || 0);
  const codFeePct = Math.max(0, Number(rawParams.codFeePct) || 0);
  const codRtoPct = Math.min(95, Math.max(0, Number(rawParams.codRtoPct) || 0));
  const prepaidRtoPct = Math.min(95, Math.max(0, Number(rawParams.prepaidRtoPct) || 0));
  const rtoMultiplier = Math.max(0, Number(rawParams.rtoMultiplier ?? 1.0));
  const weightDisputeRatePct = Math.min(100, Math.max(0, Number(rawParams.weightDisputeRatePct) || 0));
  const avgWeightDisputePenalty = Math.max(0, Number(rawParams.avgWeightDisputePenalty) || 0);
  const monthlyOrders = Math.max(1, Math.round(Number(rawParams.monthlyOrders) || 500));

  const codFrac = codSharePct / 100;
  const prepaidFrac = 1 - codFrac;
  const blendedRtoRate = codFrac * (codRtoPct / 100) + prepaidFrac * (prepaidRtoPct / 100);
  const deliveredRate = Math.max(0.01, 1 - blendedRtoRate);

  const gstFactor = 1 + gstOnFreightPct / 100;
  const forwardInclGst = forwardFreight * gstFactor;
  const rtoReverseInclGst = forwardFreight * rtoMultiplier * gstFactor;

  // COD handling fee applies to delivered COD orders (greater of flat floor or % of AOV, + GST)
  const codBaseFee = Math.max(codFeeFlat, (orderValue * codFeePct) / 100);
  const codFeeInclGst = codBaseFee * gstFactor;

  // Expected costs per 1 placed/shipped order
  const expDeliveredCodFrac = codFrac * (1 - codRtoPct / 100);
  const expCodFeePerPlaced = expDeliveredCodFrac * codFeeInclGst;
  const expWeightDisputePerPlaced = (weightDisputeRatePct / 100) * avgWeightDisputePenalty * gstFactor;

  // Allocate all logistics overhead across DELIVERED orders (the only orders generating revenue)
  const forwardOnDelivered = forwardInclGst;
  const rtoBurnPerDelivered =
    (blendedRtoRate * (forwardInclGst + rtoReverseInclGst)) / deliveredRate;
  const codFeePerDelivered = expCodFeePerPlaced / deliveredRate;
  const weightDisputePerDelivered = expWeightDisputePerPlaced / deliveredRate;

  const trueLogisticsPerDelivered =
    forwardOnDelivered +
    rtoBurnPerDelivered +
    codFeePerDelivered +
    weightDisputePerDelivered;

  const logisticsPctOfRevenue = (trueLogisticsPerDelivered / orderValue) * 100;
  const multiplierVsHeadline =
    forwardFreight > 0 ? trueLogisticsPerDelivered / forwardFreight : 0;

  const adCostPerDelivered = adCostPerOrder / deliveredRate;
  const netProfitPerDelivered =
    orderValue - productCogs - adCostPerDelivered - trueLogisticsPerDelivered;

  const deliveredOrdersPerMonth = monthlyOrders * deliveredRate;
  const rtoOrdersPerMonth = monthlyOrders * blendedRtoRate;
  const monthlyNetProfit = netProfitPerDelivered * deliveredOrdersPerMonth;
  const monthlyRtoBurn = rtoBurnPerDelivered * deliveredOrdersPerMonth;
  const monthlyTotalLogistics = trueLogisticsPerDelivered * deliveredOrdersPerMonth;

  // Solve break-even COD RTO % analytically over r in [0, 1] using linear profit per dispatched order
  let breakEvenCodRtoPct = null;
  let breakEvenCodRtoStatus = "no_cod";
  if (codFrac > 0) {
    const eps = 1e-9;
    const prepaidRtoRate = prepaidRtoPct / 100;
    const profitAt0 =
      (1 - prepaidFrac * prepaidRtoRate) * (orderValue - productCogs) -
      forwardInclGst -
      prepaidFrac * prepaidRtoRate * rtoReverseInclGst -
      codFrac * codFeeInclGst -
      expWeightDisputePerPlaced -
      adCostPerOrder;
    const slopePerCodRto =
      codFrac * (codFeeInclGst - (orderValue - productCogs) - rtoReverseInclGst);
    const profitAt100 = profitAt0 + slopePerCodRto;

    if (Math.abs(slopePerCodRto) <= eps) {
      if (profitAt0 > eps) {
        breakEvenCodRtoPct = null;
        breakEvenCodRtoStatus = "always_profitable";
      } else if (profitAt0 < -eps) {
        breakEvenCodRtoPct = null;
        breakEvenCodRtoStatus = "always_loss";
      } else {
        breakEvenCodRtoPct = 0;
        breakEvenCodRtoStatus = "always_breakeven";
      }
    } else if (profitAt0 > eps && profitAt100 > eps) {
      breakEvenCodRtoPct = null;
      breakEvenCodRtoStatus = "always_profitable";
    } else if (profitAt0 < -eps && profitAt100 < -eps) {
      breakEvenCodRtoPct = null;
      breakEvenCodRtoStatus = "always_loss";
    } else {
      const clampedPct = Math.min(100, Math.max(0, (-profitAt0 / slopePerCodRto) * 100));
      const roundedPct = Number(clampedPct.toFixed(1));
      breakEvenCodRtoPct = roundedPct === 0 ? 0 : roundedPct;
      breakEvenCodRtoStatus = slopePerCodRto < 0 ? "max_profitable" : "min_profitable";
    }
  }

  return {
    blendedRtoPct: Number((blendedRtoRate * 100).toFixed(1)),
    deliveredPct: Number((deliveredRate * 100).toFixed(1)),
    headlineFreightExclGst: Number(forwardFreight.toFixed(2)),
    forwardInclGst: Number(forwardInclGst.toFixed(2)),
    rtoBurnPerDelivered: Number(rtoBurnPerDelivered.toFixed(2)),
    codFeePerDelivered: Number(codFeePerDelivered.toFixed(2)),
    weightDisputePerDelivered: Number(weightDisputePerDelivered.toFixed(2)),
    trueLogisticsPerDelivered: Number(trueLogisticsPerDelivered.toFixed(2)),
    logisticsPctOfRevenue: Number(logisticsPctOfRevenue.toFixed(1)),
    multiplierVsHeadline: Number(multiplierVsHeadline.toFixed(2)),
    adCostPerDelivered: Number(adCostPerDelivered.toFixed(2)),
    netProfitPerDelivered: Number(netProfitPerDelivered.toFixed(2)),
    deliveredOrdersPerMonth: Math.round(deliveredOrdersPerMonth),
    rtoOrdersPerMonth: Math.round(rtoOrdersPerMonth),
    monthlyNetProfit: Math.round(monthlyNetProfit),
    monthlyRtoBurn: Math.round(monthlyRtoBurn),
    monthlyTotalLogistics: Math.round(monthlyTotalLogistics),
    breakEvenCodRtoPct,
    breakEvenCodRtoStatus,
  };
}

export function calcWhatIfSavings(params) {
  const base = calcTrueLogistics({ ...params, monthlyOrders: 1000 });

  const reducedRto = calcTrueLogistics({
    ...params,
    monthlyOrders: 1000,
    codRtoPct: Math.max(0, Number(params.codRtoPct) - 5),
  });

  const shiftedPrepaid = calcTrueLogistics({
    ...params,
    monthlyOrders: 1000,
    codSharePct: Math.max(0, Number(params.codSharePct) - 15),
  });

  return {
    rtoMinus5GainPer1000: Math.max(0, reducedRto.monthlyNetProfit - base.monthlyNetProfit),
    prepaidPlus15GainPer1000: Math.max(0, shiftedPrepaid.monthlyNetProfit - base.monthlyNetProfit),
  };
}

export function generateDisputeTicket({
  provider,
  awb,
  orderId,
  declaredWeightKg,
  chargedWeightKg,
  lengthCm,
  breadthCm,
  heightCm,
  divisor = 5000,
  slabKg = 0.5,
}) {
  const vol = calcVolumetric({
    lengthCm,
    breadthCm,
    heightCm,
    deadWeightKg: declaredWeightKg,
    divisor,
    slabKg,
  });

  const cleanAwb = (awb || "[AWB_NUMBER]").trim();
  const cleanOrder = (orderId || "[ORDER_ID]").trim();
  const cleanProvider = (provider || "Shipping Partner").trim();
  const charged = Number(chargedWeightKg) || 0;

  return [
    `Subject: Weight Discrepancy Dispute — AWB ${cleanAwb} (Order ${cleanOrder})`,
    ``,
    `Hello ${cleanProvider} Weight Reconciliation Team,`,
    ``,
    `I am raising a formal weight discrepancy dispute for AWB ${cleanAwb} (Order ID: ${cleanOrder}).`,
    ``,
    `1. Measured Package Specifications:`,
    `   - Actual Dead Weight (sealed with label): ${vol.deadWeightKg} kg`,
    `   - Outer Dimensions (L x B x H): ${lengthCm} cm x ${breadthCm} cm x ${heightCm} cm`,
    `   - Volumetric Weight (${lengthCm} x ${breadthCm} x ${heightCm} / ${vol.divisor}): ${vol.volumetricKg} kg`,
    `   - Correct Chargeable Weight: ${vol.chargeableKg} kg (Billing Slab: ${vol.billedSlabKg} kg)`,
    ``,
    `2. Discrepancy Summary:`,
    `   - Billed / Charged by Courier: ${charged} kg`,
    `   - Correct Slab Based on Proof: ${vol.billedSlabKg} kg`,
    ``,
    `3. Attached Supporting Evidence:`,
    `   - Single-frame photo of sealed shipment on calibrated digital scale with AWB ${cleanAwb} clearly visible`,
    `   - Measuring-tape photos showing Length, Breadth, and Height of the sealed box`,
    `   - Tax invoice / SKU catalog weight reference`,
    ``,
    `Please review the attached proof and reverse the excess weight deduction back to our wallet within the standard resolution window.`,
    ``,
    `Regards,`,
    `[Your Brand / Warehouse Name]`,
  ].join("\n");
}
