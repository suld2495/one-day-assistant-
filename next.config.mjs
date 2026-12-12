export default {
  devIndicators: false,
  poweredByHeader: false,
  ...(process.env.HARUFLOW_STANDALONE === "1" ? { output: "standalone" } : {}),
  experimental: { cpus: 2 },
};
