import {appendFileSync,readFileSync} from 'node:fs';
const {sources,quality,activities}=JSON.parse(readFileSync(new URL('../data/activities.json',import.meta.url)));
const report=[
  '### Family calendar',
  '| Source | Status | Input | Filtered out | Eligible or retained | After merging | Distinct titles |',
  '|---|---|---:|---:|---:|---:|---:|',
  ...sources.map(s=>`| ${s.name} | ${s.status} | ${s.raw ?? '—'} | ${s.rejected ?? '—'} | ${s.count} | ${s.primary} | ${s.uniqueTitles} |`),
  '', JSON.stringify(quality), ''
].join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
for (const warning of quality.warnings) console.log('::warning::'+warning);
if (!activities.length || sources.some(s=>s.status!=='ok')) process.exitCode=1;
