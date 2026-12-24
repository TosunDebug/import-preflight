# Contributing

Start with a concrete user scenario or reproducible defect. Discuss broad new formats or policy changes before implementation. Keep data synthetic and the CSV-only contract explicit.

Run `npm ci --ignore-scripts`, `npm run check`, `npm run test:package` and `npm run test:browser` after installing the matching Chromium runtime. Record environment, exact commands and genuine results. Mark checks that were not run; do not turn missing evidence into a pass.

For a defect, add a test that fails for the actual behavior, then apply the smallest fix and run the unchanged test. Do not weaken expectations, skip a required test or loosen limits merely to pass.

AI-assisted contributions are welcome with clear disclosure of the assistance, actual validation and review limits. AI or automated review is not human review. Do not invent authorship, personal experience, test results or source provenance.

Include English and Turkish summaries describing the same behavior, evidence and limitations. Preserve license notices. Never submit credentials, private application source, personal/customer data or local operational records. Security reports follow SECURITY.md.
