import {
  AGGREGATORS, BOX_PRESETS, CARRIERS, CATEGORY_PRESETS,
  GLOSSARY, LAST_VERIFIED, SURVIVAL_CHECKLIST,
} from "./data.js";
import {
  calcTrueLogistics, calcVolumetric, calcWhatIfSavings,
  formatINR, generateDisputeTicket,
} from "./calc.js";

const byId = (id) => document.getElementById(id);
const put = (id, value) => { byId(id).textContent = value; };
const money = (value) => formatINR(value, 2);
const numberFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
const number = (value) => numberFormat.format(value);
const kg = (value) => `${number(value)} kg`;
const pct = (value) => `${number(value)}%`;

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.append(content);
  if (className) node.className = className;
  return node;
}

function choice(label) {
  const button = element("button", label, "choice");
  button.type = "button";
  button.setAttribute("aria-pressed", "false");
  return button;
}

function selectChoice(group, selected) {
  for (const button of group.children) {
    button.setAttribute("aria-pressed", String(button === selected));
  }
}

function loadInputs(form, values) {
  for (const [key, value] of Object.entries(values)) {
    form.elements.namedItem(key).value = value;
  }
}

function bindForm(form, onUpdate) {
  form.addEventListener("input", onUpdate);
  form.addEventListener("submit", (event) => event.preventDefault());
}

function numericParams(form) {
  return Object.fromEntries(
    [...form.querySelectorAll("input[type=number], select")]
      .map((field) => [field.name, Number(field.value)]),
  );
}

function validateFields(form, { markEmpty = true } = {}) {
  let firstProblem = "";
  for (const field of form.querySelectorAll("input[type=number]")) {
    const visibleError = !field.validity.valid &&
      (markEmpty || field.value !== "" || field.validity.badInput);
    if (visibleError) field.setAttribute("aria-invalid", "true");
    else field.removeAttribute("aria-invalid");

    if (!firstProblem && visibleError) {
      const label = field.labels[0].textContent.trim();
      if (field.validity.valueMissing || field.validity.badInput) {
        firstProblem = `Enter a number for ${label}.`;
      } else if (field.validity.rangeUnderflow || field.validity.rangeOverflow) {
        firstProblem = `Enter a value from ${field.min} to ${field.max} for ${label}.`;
      } else {
        firstProblem = `Use steps of ${field.step} for ${label}.`;
      }
    }
  }
  return firstProblem;
}

function showResults(prefix, form) {
  const error = validateFields(form);
  put(`${prefix}-error`, error);
  byId(`${prefix}-error`).hidden = !error;
  byId(`${prefix}-results`).hidden = Boolean(error);
  return !error;
}

function renderBreakEven(result) {
  let value;
  let note;
  let warning = false;
  switch (result.breakEvenCodRtoStatus) {
    case "no_cod":
      value = "No COD orders";
      note = "A COD break-even rate applies only when some orders are paid on delivery.";
      break;
    case "always_profitable":
      value = "Always profitable";
      note = "Net profit stays positive across the full 0%–100% COD RTO range under these inputs.";
      break;
    case "always_loss":
      value = "Loss at all COD RTO rates";
      note = "Net profit stays negative across the entire 0%–100% COD RTO range.";
      warning = true;
      break;
    case "always_breakeven":
      value = "Break-even at all rates";
      note = "Net profit stays at ₹0 across the 0%–100% COD RTO range under these inputs.";
      break;
    case "min_profitable":
      value = `${pct(result.breakEvenCodRtoPct)} (min COD RTO)`;
      note = "Delivered COD orders lose money here because COD fees exceed order margin. Net profit turns positive only above this COD RTO rate.";
      warning = true;
      break;
    case "max_profitable":
    default:
      value = pct(result.breakEvenCodRtoPct);
      note = "Estimated COD return rate where net profit per delivery reaches zero.";
      break;
  }
  put("break-even-value", value);
  put("break-even-note", note);
  byId("break-even").classList.toggle("warning", warning);
}

function setupLogistics() {
  const form = byId("logistics-form");
  const presets = byId("category-presets");
  const barSegments = [...byId("cost-bar").children];

  function render() {
    if (!showResults("logistics", form)) return;
    const params = numericParams(form);
    const result = calcTrueLogistics(params);
    const savings = calcWhatIfSavings(params);
    const costs = [
      ["forward-cost", result.forwardInclGst],
      ["rto-cost", result.rtoBurnPerDelivered],
      ["cod-cost", result.codFeePerDelivered],
      ["weight-cost", result.weightDisputePerDelivered],
    ];

    put("true-logistics", money(result.trueLogisticsPerDelivered));
    put("logistics-revenue", `${pct(result.logisticsPctOfRevenue)} of delivered revenue`);
    put("headline-multiple", params.forwardFreight > 0
      ? `${number(result.multiplierVsHeadline)}× headline freight (${money(result.headlineFreightExclGst)})`
      : "Headline freight is ₹0");
    const total = costs.reduce((sum, [, amount]) => sum + amount, 0);
    costs.forEach(([id, amount], index) => {
      put(id, money(amount));
      barSegments[index].style.flexGrow = total > 0 ? 100 * amount / total : 0;
    });

    put("profit-order", money(result.netProfitPerDelivered));
    put("monthly-profit", formatINR(result.monthlyNetProfit));
    byId("profit-order").classList.toggle("loss", result.netProfitPerDelivered < 0);
    byId("monthly-profit").classList.toggle("loss", result.monthlyNetProfit < 0);
    put("monthly-rto", formatINR(result.monthlyRtoBurn));
    put("monthly-deliveries", number(result.deliveredOrdersPerMonth));
    put("monthly-logistics", formatINR(result.monthlyTotalLogistics));
    put("delivered-ad-cost", money(result.adCostPerDelivered));
    put("delivery-mix", `${pct(result.deliveredPct)} delivered · ${pct(result.blendedRtoPct)} sent back (${number(result.rtoOrdersPerMonth)} per month)`);
    put("gain-rto", formatINR(savings.rtoMinus5GainPer1000));
    put("gain-prepaid", formatINR(savings.prepaidPlus15GainPer1000));
    renderBreakEven(result);
  }

  CATEGORY_PRESETS.forEach((preset) => {
    const button = choice(preset.label);
    button.append(element("small", preset.badge));
    button.addEventListener("click", () => {
      loadInputs(form, preset.params);
      selectChoice(presets, button);
      put("category-note", preset.note);
      render();
    });
    presets.append(button);
  });

  bindForm(form, () => {
    selectChoice(presets);
    put("category-note", "Custom scenario. Estimates use the figures you enter.");
    render();
  });
  presets.firstElementChild.click();
}

function setupBox() {
  const form = byId("box-form");
  const presets = byId("box-presets");
  const measurementNames = new Set(["lengthCm", "breadthCm", "heightCm", "deadWeightKg"]);

  function render() {
    if (!showResults("box", form)) return;
    const result = calcVolumetric(numericParams(form));
    put("billed-slab", kg(result.billedSlabKg));
    put("billing-basis", result.billedBy === "volumetric" ? "Volumetric billing" : "Dead weight billing");
    put("estimated-freight", `${money(result.estFreight)} estimated freight`);
    put("dead-weight", kg(result.deadWeightKg));
    put("volumetric-weight", kg(result.volumetricKg));
    put("chargeable-weight", kg(result.chargeableKg));

    byId("bulge-card").classList.toggle("warning", result.bulgeCausesJump);
    put("bulge-result", result.bulgeCausesJump ? `${money(result.bulgeExtraPerOrder)} extra per order` : "Same billed slab");
    put("bulge-note", `Adding 1 cm to each outer dimension gives ${kg(result.bulgedVolumetricKg)} volumetric weight and a ${kg(result.bulgedSlabKg)} billed slab.`);

    const trim = result.trimOpportunity;
    byId("trim-card").hidden = !trim;
    if (trim) {
      if (trim.savingsPerOrder === 0) {
        put("trim-result", `Drop to ${kg(trim.targetSlabKg)} slab`);
        put("trim-note", `If the contents can be packed safely, trim ${number(trim.cmToTrim)} cm from the height to ${number(trim.targetHeightCm)} cm or less to move down to the ${kg(trim.targetSlabKg)} slab. Enter a rate per slab above ₹0 to estimate rupee savings.`);
      } else {
        put("trim-result", `Save ${money(trim.savingsPerOrder)} per order`);
        put("trim-note", `If the contents can be packed safely, trim ${number(trim.cmToTrim)} cm from the height to ${number(trim.targetHeightCm)} cm or less. The ${kg(trim.targetSlabKg)} slab would save ${money(trim.savingsPer1000)} per 1,000 parcels.`);
      }
    }
  }

  BOX_PRESETS.forEach((preset) => {
    const button = choice(preset.name);
    button.addEventListener("click", () => {
      loadInputs(form, {
        lengthCm: preset.l,
        breadthCm: preset.b,
        heightCm: preset.h,
        deadWeightKg: preset.dead,
      });
      selectChoice(presets, button);
      put("box-note", preset.note);
      render();
    });
    presets.append(button);
  });

  bindForm(form, (event) => {
    if (measurementNames.has(event.target.name)) {
      selectChoice(presets);
      put("box-note", "Custom dimensions. Measure the sealed parcel at its outermost points.");
    }
    render();
  });
  presets.children[2].click();
}

const platformFields = [
  ["Subscription", "subscription"], ["COD fee", "codFee"],
  ["COD remittance", "codRemittance"], ["RTO rule", "rtoRule"],
  ["Weight-dispute window", "weightDisputeWindow"], ["Liability cap", "liabilityCap"],
  ["Best for", "bestFor"],
];

const carrierFields = [
  ["Core strength", "coreStrength"], ["Best cargo", "bestCargo"],
  ["Volumetric divisor", "volumetricDivisor"], ["Direct account", "directAccount"],
  ["Billing and service details", "frictionPoints"],
];

const policyLabels = {
  billing: "Domestic billing and rates",
  bnpl: "Business services & BNPL credit",
  claims: "Claims process",
  codFee: "COD fees",
  codRemittance: "COD remittance",
  contractualParcel: "India Post Parcel (Contractual)",
  directAccount: "Direct booking and accounts",
  freightCharges: "Freight and COD charges",
  liabilityCap: "Coverage and claim limits",
  plans: "Published plans",
  plansAndRemittance: "Plans and remittance FAQ",
  postageCalculator: "Calculate Postage & weight guidelines",
  rateComparison: "Rate chart guide",
  regulations: "Post Office Regulations, 2024 (PDF)",
  retailParcel: "India Post Parcel (Retail)",
  rtoRule: "Return-to-origin charges",
  selfServicePortal: "Online Self Service Portal",
  service: "Service guide",
  subscription: "Account setup",
  weightDisputeWindow: "Weight dispute process",
  weightFreeze: "Weight freeze",
};

function officialLink(url, label) {
  const href = new URL(url);
  if (href.protocol !== "https:") throw new Error("Official source must use HTTPS.");
  const link = element("a", label);
  link.href = href.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function providerCard(provider, fields) {
  const card = element("article", undefined, "panel provider-card");
  const heading = element("header", element("h4", provider.name));
  if (provider.type) heading.append(element("p", provider.type, "hint"));
  const policies = element("dl", undefined, "policy-list");
  for (const [label, key] of fields) {
    const row = element("div", element("dt", label));
    row.append(element("dd", provider[key]));
    policies.append(row);
  }
  card.append(heading, policies);

  if (provider.watchOuts) {
    const watch = element("div", element("h4", "Watch-outs"));
    const list = element("ul", undefined, "watch-outs");
    for (const item of provider.watchOuts) list.append(element("li", item));
    watch.append(list);
    card.append(watch);
  }

  const sources = element("div", officialLink(provider.sourceUrl, provider.sourceLabel), "source-area");
  if (provider.policySources) {
    const details = element("details", element("summary", "More official sources"));
    const links = element("ul");
    for (const [key, url] of Object.entries(provider.policySources)) {
      links.append(element("li", officialLink(url, policyLabels[key] ?? "Policy reference")));
    }
    details.append(links);
    sources.append(details);
  }
  card.append(sources);
  return card;
}

function setupProviders() {
  const filters = byId("provider-filters");
  const platforms = byId("providers");
  const cards = AGGREGATORS.map((provider) => providerCard(provider, platformFields));
  platforms.append(...cards);
  byId("carriers").append(...CARRIERS.map((carrier) => providerCard(carrier, carrierFields)));
  const options = [
    ["All", null], ["Zero Subscription", "noSubscription"],
    ["Direct Network", "directNetwork"], ["SKU Weight Freeze", "weightFreeze"],
    ["Fast COD Cycle", "fastCod"],
  ];

  for (const [label, flag] of options) {
    const button = choice(label);
    button.addEventListener("click", () => {
      selectChoice(filters, button);
      cards.forEach((card, index) => { card.hidden = flag !== null && !AGGREGATORS[index][flag]; });
      const count = cards.filter((card) => !card.hidden).length;
      put("provider-count", `${count} of ${cards.length} platforms shown`);
    });
    filters.append(button);
  }
  filters.firstElementChild.click();
}

function setupTicket() {
  const form = byId("ticket-form");
  const preview = byId("ticket-text");
  const copy = byId("copy-ticket");
  const defaultHint = byId("ticket-hint").textContent;

  function render() {
    const error = validateFields(form, { markEmpty: false });
    const ready = !error && form.checkValidity();
    let ticket = "";
    let hint = error || defaultHint;
    let canCopy = false;
    if (ready) {
      const nums = numericParams(form);
      const vol = calcVolumetric({
        lengthCm: nums.lengthCm,
        breadthCm: nums.breadthCm,
        heightCm: nums.heightCm,
        deadWeightKg: nums.declaredWeightKg,
        divisor: nums.divisor,
        slabKg: nums.slabKg,
      });
      if (nums.chargedWeightKg <= vol.billedSlabKg + 1e-9) {
        hint = `No overcharge to dispute: your measured parcel maps to a ${kg(vol.billedSlabKg)} billed slab, which is at or above the ${kg(nums.chargedWeightKg)} billed by the carrier.`;
      } else {
        const textParams = Object.fromEntries(
          [...form.querySelectorAll("input[type=text]")]
            .map((input) => [input.name, input.value.trim()]),
        );
        ticket = generateDisputeTicket({ ...nums, ...textParams });
        hint = "Draft updates as you type. Shipment details stay in this page.";
        canCopy = true;
      }
    }
    preview.value = ticket;
    put("ticket-print", ticket);
    put("ticket-hint", hint);
    put("copy-status", "");
    copy.disabled = !canCopy;
  }

  copy.addEventListener("click", async () => {
    const draft = preview.value;
    try {
      await navigator.clipboard.writeText(draft);
      put("copy-status", "Ticket copied to the clipboard.");
    } catch {
      preview.focus({ preventScroll: true });
      preview.select();
      try {
        if (document.execCommand("copy")) {
          copy.focus({ preventScroll: true });
          put("copy-status", "Ticket copied to the clipboard.");
          return;
        }
      } catch {
        // Leave the selected ticket ready to copy manually.
      }
      put("copy-status", "Ticket selected. Use your device’s copy command.");
    }
  });
  byId("print-dispute").addEventListener("click", () => window.print());
  bindForm(form, render);
  render();
}

const checklistKey = "parceltruth-india-checklist";

function setupChecklist() {
  const inputs = new Map();
  const groups = new Map();
  const progress = byId("checklist-progress");
  const storageNote = byId("storage-note");
  let storageAvailable = true;
  let saved = new Set();

  function unavailable() {
    storageAvailable = false;
    storageNote.textContent = "Browser storage is unavailable. Checklist ticks stay on this page until it reloads.";
  }

  try {
    const stored = localStorage.getItem(checklistKey);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) saved = new Set(parsed);
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) unavailable();
  }

  function updateProgress() {
    const checked = [...inputs.values()].filter((input) => input.checked).length;
    progress.value = checked;
    put("checklist-count", `${checked} of ${inputs.size} complete`);
  }

  function save() {
    if (!storageAvailable) return;
    const checked = [...inputs].flatMap(([id, input]) => input.checked ? [id] : []);
    try {
      if (checked.length) localStorage.setItem(checklistKey, JSON.stringify(checked));
      else localStorage.removeItem(checklistKey);
    } catch {
      unavailable();
    }
  }

  for (const item of SURVIVAL_CHECKLIST) {
    if (!groups.has(item.group)) {
      const group = element("fieldset", element("legend", item.group));
      groups.set(item.group, group);
      byId("checklist").append(group);
    }

    const input = element("input");
    input.type = "checkbox";
    input.id = `check-${item.id}`;
    input.checked = saved.has(item.id);
    input.setAttribute("aria-labelledby", `title-${item.id}`);
    input.setAttribute("aria-describedby", `detail-${item.id}`);
    inputs.set(item.id, input);

    const mark = element("span", undefined, "print-mark");
    mark.setAttribute("aria-hidden", "true");
    const title = element("strong", item.title);
    title.id = `title-${item.id}`;
    const detail = element("span", item.detail, "hint");
    detail.id = `detail-${item.id}`;
    const text = element("span", title);
    text.append(detail);
    const label = element("label", input, "check-item");
    label.append(mark, text);
    groups.get(item.group).append(label);
  }

  byId("checklist").addEventListener("change", () => {
    save();
    updateProgress();
  });
  byId("reset-checklist").addEventListener("click", () => {
    for (const input of inputs.values()) input.checked = false;
    save();
    updateProgress();
  });
  progress.max = inputs.size;
  updateProgress();
}

function setupGlossary() {
  const query = byId("glossary-query");
  const list = byId("glossary-list");
  const items = GLOSSARY.map(({ term, short, detail }) => {
    const row = element("div", element("dt", term), "panel glossary-item");
    const definition = element("dd", element("p", short));
    definition.append(element("p", detail));
    row.append(definition);
    list.append(row);
    return { row, searchable: `${term} ${short} ${detail}`.toLowerCase() };
  });

  function render() {
    const words = query.value.toLowerCase().trim().split(/\s+/);
    for (const { row, searchable } of items) {
      row.hidden = !words.every((word) => searchable.includes(word));
    }
    const count = items.filter(({ row }) => !row.hidden).length;
    put("glossary-count", count === 0 ? "No matching glossary terms." : `${count} of ${items.length} terms shown`);
  }

  query.addEventListener("input", render);
  render();
}

put("last-verified", LAST_VERIFIED);
setupLogistics();
setupBox();
setupProviders();
setupTicket();
setupChecklist();
setupGlossary();
