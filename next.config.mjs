import { readFileSync } from 'node:fs'
import { QA_DATABASE_URL, matchesQaRole, selectQaServiceKey } from './lib/qa-db-credentials.mjs'

const packageVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version ?? ''
const commitSha = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '').slice(0, 7)

// Only the exact audit preview branch may use these QA-only integrations.
const auditQA = process.env.VERCEL_ENV === 'preview'
  && process.env.VERCEL_GIT_COMMIT_REF === 'fix/audit-hardening-preview-dec20'

if (!auditQA && process.env.NEXT_PUBLIC_SUPABASE_URL === QA_DATABASE_URL) {
  throw new Error('QA database must never be deployed outside its audit branch.')
}
if (auditQA) {
  const issues = []
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== QA_DATABASE_URL) {
    issues.push('NEXT_PUBLIC_SUPABASE_URL must equal the QA database URL')
  }
  if (!matchesQaRole(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'anon')) {
    issues.push('NEXT_PUBLIC_SUPABASE_ANON_KEY is missing or is not the QA legacy anon key')
  }
  if (!selectQaServiceKey(process.env.EQHO_QA_SUPABASE_SERVICE_ROLE_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    issues.push('EQHO_QA_SUPABASE_SERVICE_ROLE_KEY (or the branch-specific SUPABASE_SERVICE_ROLE_KEY) is missing or is not the QA legacy service_role key')
  }
  if (issues.length) throw new Error('Audit preview blocked: ' + issues.join('; '))
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Non-secret build identifiers shown in Settings > Help > Diagnostics.
  env: {
    NEXT_PUBLIC_EQHO_AUDIT_QA: auditQA ? '1' : '0',
    NEXT_PUBLIC_APP_VERSION: packageVersion,
    NEXT_PUBLIC_BUILD_NUMBER: process.env.BUILD_NUMBER || process.env.GITHUB_RUN_NUMBER || '',
    NEXT_PUBLIC_WEB_BUNDLE_VERSION: commitSha || `local-${new Date().toISOString().slice(0, 10)}`,
  },
  // TEMP (diagnose-only): route the local prod probe build to a separate dist
  // dir so it never clobbers the running dev server's .next. Removed after diagnosis.
  ...(process.env.BUILD_PROBE === '1' && { distDir: '.next-probe' }),
  images: {
    unoptimized: process.env.NEXT_PUBLIC_BUILD_TARGET === 'mobile',
  },
  // Canonical-domain redirect: send the bare apex to www, preserving the FULL
  // path and query string (`:path*` + automatic query passthrough). This keeps
  // auth parameters (?code / ?token_hash / ?next) intact instead of dropping the
  // user on the homepage, and guarantees one canonical origin for everything.
  // `redirects()` is unsupported by `output: export`, so it is only defined for
  // the web build (the mobile app never touches these public domains).
  ...(process.env.NEXT_PUBLIC_BUILD_TARGET !== 'mobile' && {
    async redirects() {
      return [
        {
          source: '/:path*',
          has: [{ type: 'host', value: 'eqho-player.com' }],
          destination: 'https://www.eqho-player.com/:path*',
          permanent: true,
        },
      ]
    },
  }),
  // Static export for Capacitor mobile builds
  // Set NEXT_PUBLIC_BUILD_TARGET=mobile to enable static export
  ...(process.env.NEXT_PUBLIC_BUILD_TARGET === 'mobile' && {
    output: 'export',
    distDir: 'out',
    // REQUIRED for Capacitor routing. Without it, `output: export` writes each
    // route as a bare file (out/forgot-password.html). Inside the WebView, when
    // the App Router client-nav falls back to a hard navigation to "/forgot-password",
    // Capacitor's static server can't map that path to the .html file and serves the
    // index.html fallback instead — which reboots the app at "/" and, since the user
    // is logged out, shows the login page again ("clicking Forgot password just
    // reloads login"). With trailingSlash, routes export as out/forgot-password/index.html,
    // so both soft and hard navigation resolve correctly. Only affects the mobile build.
    trailingSlash: true,
  }),
}

export default nextConfig

