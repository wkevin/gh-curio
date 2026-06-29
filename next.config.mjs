/** @type {import('next').NextConfig} */
const nextConfig = {
  // Server Actions are enabled by default in Next 15; reserved block for future tuning.
  experimental: {},
  // Trace .md content + taxonomy.yml into the server bundle.
  outputFileTracingIncludes: {
    '/': ['./content/**/*', './data/**/*'],
  },
  // Expose whether the LLM is configured to client bundles so the UI can
  // decide whether to show the "Suggest with AI" affordances. The actual
  // API key is NEVER exposed to the client.
  env: {
    NEXT_PUBLIC_LLM_ENABLED: process.env.ANTHROPIC_API_KEY ? 'true' : 'false',
  },
};

export default nextConfig;
