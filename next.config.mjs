const previewHost = (() => {
  const origin = process.env.SSIV_V0_PREVIEW_ORIGIN
  if (!origin) return undefined

  try {
    const url = new URL(origin)
    const normalizedOrigin = origin.endsWith('/') ? origin.slice(0, -1) : origin
    return url.protocol === 'https:' && url.origin === normalizedOrigin ? url.host : undefined
  } catch {
    return undefined
  }
})()

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.NODE_ENV === 'development' && previewHost && {
    experimental: {
      serverActions: {
        allowedOrigins: [previewHost],
      },
    },
  }),
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "default-src 'self'; connect-src 'self' https://api.v0.app https://*.neon.tech; script-src 'self' 'unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; frame-src 'self';",
          },
        ],
      },
    ]
  },
}

export default nextConfig
