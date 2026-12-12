#!/usr/bin/env node
// v0.1 compatibility shim: the script moved to skills/usage-report/scripts/usage-report.mjs.
import { pathToFileURL } from 'node:url';
import { main } from '../skills/usage-report/scripts/usage-report.mjs';

export * from '../skills/usage-report/scripts/usage-report.mjs';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
