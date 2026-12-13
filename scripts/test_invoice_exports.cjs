/* Smoke test uses the current visible controls and isolated mock authentication. */
process.env.QA_ENGINE='chromium';
process.env.QA_SMOKE='1';
require('./test_cross_platform.cjs');
