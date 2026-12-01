import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const config = {
  agentRules: false,
  devIndicators: false,
  turbopack: { root: fileURLToPath(new URL('../../', import.meta.url)) },
};

export default config;
