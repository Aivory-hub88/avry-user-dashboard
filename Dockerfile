FROM node:22-alpine AS base

# Install dependencies only when needed
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

# Install dependencies based on the preferred package manager
COPY package.json package-lock.json* ./
RUN npm ci --legacy-peer-deps

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Public build-time configuration. NEXT_PUBLIC_* values are inlined into the
# client bundle during `next build`, so they must be provided as build args.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_BACKEND_URL
ARG NEXT_PUBLIC_DIAGNOSTICS_URL
ARG NEXT_PUBLIC_BLUEPRINT_URL
ARG NEXT_PUBLIC_WORKFLOWS_URL
ARG NEXT_PUBLIC_PAYMENTS_URL
ARG NEXT_PUBLIC_ROADMAP_URL
ARG NEXT_PUBLIC_SLACK_APP_ID
# off (default) | shadow | v1, see lib/processEngineMode.ts
ARG NEXT_PUBLIC_DIAGNOSTIC_PROCESS_ENGINE
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL \
    NEXT_PUBLIC_BACKEND_URL=$NEXT_PUBLIC_BACKEND_URL \
    NEXT_PUBLIC_DIAGNOSTICS_URL=$NEXT_PUBLIC_DIAGNOSTICS_URL \
    NEXT_PUBLIC_BLUEPRINT_URL=$NEXT_PUBLIC_BLUEPRINT_URL \
    NEXT_PUBLIC_WORKFLOWS_URL=$NEXT_PUBLIC_WORKFLOWS_URL \
    NEXT_PUBLIC_PAYMENTS_URL=$NEXT_PUBLIC_PAYMENTS_URL \
    NEXT_PUBLIC_ROADMAP_URL=$NEXT_PUBLIC_ROADMAP_URL \
    NEXT_PUBLIC_SLACK_APP_ID=$NEXT_PUBLIC_SLACK_APP_ID \
    NEXT_PUBLIC_DIAGNOSTIC_PROCESS_ENGINE=$NEXT_PUBLIC_DIAGNOSTIC_PROCESS_ENGINE

ENV NEXT_TELEMETRY_DISABLED=1
# Force Node to prefer IPv4 — Next.js font loader (undici) defaults to IPv6,
# which is not routable in the Docker build network and causes font fetch to fail.
ENV NODE_OPTIONS=--dns-result-order=ipv4first

ENV TURBOPACK=0
ENV TURBOPACK=0
RUN npm run build

# Production image, copy all the files and run next
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public

# Set the correct permission for prerender cache
RUN mkdir .next
RUN chown nextjs:nodejs .next

# Runtime data dir (workflows.json, canvas_states.json). Created here, owned by
# the app user, so a named volume mounted at /app/.data inherits writable
# ownership. Without a volume every redeploy wipes it — which is how deleted
# workflows came back after each deploy.
RUN mkdir -p .data && chown nextjs:nodejs .data

# Automatically leverage output traces to reduce image size
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 9001

ENV PORT=9001
ENV HOSTNAME="0.0.0.0"

CMD ["node", "server.js"]
