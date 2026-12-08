# ParcelTruth India

Free, zero-login, ad-free browser calculators and policy reference for Indian domestic parcel shipping across private couriers, shipping aggregators, and India Post.

**Live site (GitHub Pages):** https://rakeshreddy06.github.io/parceltruth-india/

Provider policies in `js/data.js` were last verified on **5 December 2026**.

## What Is Included

1. **True Landed Logistics & RTO Margin Simulator**
   - Estimates total logistics cost per delivered order across forward freight, return-to-origin (RTO) burn, cash-on-delivery (COD) collection fees, GST, and weight-dispute penalties.
   - Calculates monthly net profit, break-even COD RTO percentage, and what-if savings per 1,000 dispatched orders.
   - Includes four illustrative category benchmark presets (replace inputs with your own numbers).
2. **Volumetric Weight & Box-Bulge Trap Finder**
   - Compares dead weight against volumetric weight across `5,000`, `4,750`, and `4,000` cm³/kg divisors and `0.5 kg` / `1.0 kg` billing slabs.
   - Models a `+1 cm` outer bulge across each dimension and checks for box-trim savings that drop one billed slab.
   - Includes four illustrative box presets.
3. **Neutral Aggregator & Carrier Fine-Print Matrix**
   - Filterable policy matrix for shipping platforms (`Shiprocket`, `Delhivery One`, `NimbusPost`, `Shipmozo`).
   - Direct carrier reference cards (`Delhivery`, `Blue Dart`, `Xpressbees`, `DTDC`, `India Post`) linking to published documentation.
4. **Weight-Dispute Ticket Generator & Survival Checklist**
   - Builds a plain-text dispute draft from measured dead weight, carrier-billed weight, dimensions, divisor, and slab increment, with copy and print views.
   - Tracks packing, dispatch, and RTO-reduction checks locally in the browser.
5. **Plain-English Logistics Glossary**
   - Searchable definitions for common Indian parcel shipping terms.

## Privacy & Browser Security

- Runs 100% client-side with zero external network requests on load, zero cookies, and zero analytics or affiliate links.
- Enforces a strict Content Security Policy (`default-src 'self'; connect-src 'none'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'`).
- Uses browser `localStorage` only to remember checklist ticks (clearable with the **Reset checklist** button).

## Local Preview

Because the app uses native ES modules (`<script type="module" src="js/app.js">`), serve the directory over HTTP rather than opening `index.html` via `file://`:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080/`.

## Running Tests

Requires Node.js with the built-in `node:test` runner:

```bash
node --test tests/*.test.mjs
```

The test suite runs 30 checks covering calculator math, rounding, analytical break-even regimes, presets, dispute ticket formatting, schema integrity, and source-URL validation.

## Disclaimer

Free, independent informational reference for Indian parcel shipping across private couriers, aggregators, and India Post. Not affiliated with or endorsed by any courier, shipping platform, or government agency. Verify current tariffs, divisors, and claim deadlines directly against your booked rate card and the linked official provider documentation.
