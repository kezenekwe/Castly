# Castly — Project Notes

## What It Is
An AI podcast generator. Users input a topic and choose a length; two AI hosts (Alex and Jordan) have a realistic, educational conversation about it. Output is audio playback (eventually an MP3 download).

## Current State (`ai-podcast-generator.jsx`)
A React prototype with:
- Topic input + duration selection (10, 15, 30, 60 min)
- Claude API call to generate a structured back-and-forth script
- Browser Web Speech API for TTS playback with distinct voices per host
- Script viewer with live line highlighting, progress bar, resume-from-line

### Known Issues in Prototype
- API call goes directly to `api.anthropic.com` from the browser — blocked by CORS, no API key configured
- Browser TTS is robotic; not production quality
- No MP3 export
- `AudioWave` component defined but never rendered
- Model name `claude-sonnet-4-20250514` is outdated (use `claude-sonnet-4-6`)

---

## MVP (Smallest Usable Version)
Three screens, three requirements:
1. **API key entry** — one-time setup, saved to localStorage
2. **Topic + duration input** → Generate button
3. **Playback** — audio + a simple "now speaking" indicator

Everything else is polish.

### Required for MVP
- API key input (wired to Claude call)
- Script generation via Claude
- Audio playback (browser TTS acceptable for MVP)
- Basic error handling

### Nice-to-Have (Post-MVP)
- Real TTS voices (ElevenLabs, OpenAI TTS)
- MP3 export / download
- Script viewer with line highlighting
- Podcast history / collapsible sidebar
- Resume-from-line, progress bar
- Streaming generation

---

## Production Vision
A web app (mobile-responsive) with multiple subscription tiers. No app store. Mobile app deferred to post-MVP.

### Decided Stack (Web-first + Supabase for Everything)
| Layer | Tool | Notes |
|-------|------|-------|
| Frontend | Next.js | Deployed to Vercel; responsive for mobile browsers |
| Auth | Supabase Auth | Built-in; JWTs pair with RLS |
| Database | Supabase Postgres | Relational model fits users → subscriptions → podcasts |
| Backend logic | Supabase Edge Functions | Deno runtime (not Node.js); handles Claude + ElevenLabs calls |
| File storage | Supabase Storage | Audio files; swap to Cloudflare R2 when egress costs grow |
| Payments | Stripe | Add post-MVP |

### Watch-outs With This Stack
- Edge Functions run on **Deno**, not Node.js — verify Anthropic and ElevenLabs SDK Deno compatibility before starting
- Supabase Storage has **egress costs at scale** — R2 swap is easy when needed
- Supabase free tier **pauses after 1 week of inactivity** — upgrade to Pro before real user testing

### Migration Path (When Ready to Scale)
- Swap Edge Functions → Next.js API routes (when Node.js ecosystem is needed)
- Swap Supabase Storage → Cloudflare R2 (when egress costs become real)
- Add Expo mobile app pointing at same backend (no backend changes needed)
- Auth and Postgres stay put throughout

### Previously Considered (Ruled Out)
- Expo (React Native) — deferred; no app store for MVP
- Vercel for backend — swapped for Supabase Edge Functions
- Cloudflare R2 — deferred; Supabase Storage sufficient for MVP
| TTS | ElevenLabs | Best realistic voice quality; only option that hits "authentic" |
| Audio Storage | Cloudflare R2 | S3-compatible; zero egress fees — critical for audio files at scale |
| Script Gen | Anthropic (Claude) | Already integrated in prototype |

### Subscription Tiers (Proposed)
| Tier | Limits | TTS |
|------|--------|-----|
| Free | 2 episodes/month, 10 min max | Browser TTS |
| Pro | 20 episodes/month, up to 1 hr | ElevenLabs |
| Unlimited | Unlimited | ElevenLabs + MP3 downloads |

### Stack Tradeoffs
- **Expo**: Performance ceiling lower than full native. EAS builds cost money. Ecosystem bet — migrating off is painful.
- **Next.js as backend**: Serverless function execution limits (Vercel Pro: 300s max). Generating a 1-hour script could hit this — will need streaming responses or a background job queue (e.g. Trigger.dev) for long episodes.
- **Supabase**: Vendor lock-in; migration is hard at scale. Row-level security for subscription gating gets complex.
- **ElevenLabs**: Per-character pricing — 1-hour podcast synthesis is expensive. Margin compression at scale. Core feature depends on a third party.
- **R2 over S3**: Less ecosystem maturity, fewer off-the-shelf integrations.

### What Not to Use
- **Firebase / MongoDB** — document DBs; data model is relational (wrong fit)
- **Rolling your own auth** — weeks of work, security liability
- **AWS directly** — IAM/VPC/RDS operational burden not worth it at this stage; Vercel + Supabase + R2 covers 90% with far less complexity
- **React Native CLI without Expo** — more maintenance, only worth it after hitting Expo's ceiling
- **GraphQL** — overkill; REST + Supabase client is faster to build
- **OpenAI TTS / Google TTS** — cheaper, but won't hit "authentic voices" bar; don't cut corners on the core value prop
- **Storing audio in Postgres or on a VPS** — always use object storage for binary files

### Key Architectural Notes
- API keys (Anthropic, ElevenLabs) must live server-side — never exposed to the client
- The current JSX prototype is a throwaway; production is a ground-up rebuild
- Set up auth + Stripe before touching AI features

### Recommended Build Order
1. Decide: Expo (mobile-first) or web-first?
2. Set up Expo + Next.js backend monorepo
3. Wire up auth + Stripe
4. Integrate Claude (script generation) on the backend
5. Integrate ElevenLabs (TTS) on the backend
6. Build mobile UI

---

## Architecture

### System Diagram
```
┌─────────────────────────────────────────────────────┐
│                  Expo Mobile App                    │
│  Auth → Input → Generation → Player → History       │
└────────────────────┬────────────────────────────────┘
                     │ HTTPS (JWT in header)
┌────────────────────▼────────────────────────────────┐
│              Next.js API (Backend)                  │
│  /api/generate  /api/synthesize  /api/podcasts      │
│  /api/stripe/webhook  /api/stripe/portal            │
└──────┬──────────┬──────────┬──────────┬─────────────┘
       │          │          │          │
   Claude    ElevenLabs   Stripe   Supabase
                 │                  (Auth + Postgres)
              R2 (audio)
                 ▲
                 │ pre-signed URL
            Mobile App
            (playback)
```

### Generation Flow (Critical Path)
1. User submits topic + duration
2. App hits `/api/generate` → backend verifies JWT, checks tier limits
3. Backend streams Claude call → streams script back to app (user sees progress)
4. Script complete → backend calls ElevenLabs per speaker turn
5. Audio chunks stitched, uploaded to R2
6. Podcast record saved to Supabase (topic, script, R2 audio URL, user_id)
7. App fetches audio via pre-signed R2 URL and plays it

**For 30-min and 1-hour episodes:** use a background job (Trigger.dev) instead of a synchronous request — serverless functions will time out. App submits → gets `job_id` immediately → subscribes to Supabase Realtime → notified when job completes.

### Stripe → Supabase Sync
Stripe fires webhooks (subscription created/updated/cancelled) → Next.js webhook handler → updates `subscriptions` table → every API request reads tier from there.

### Database Schema (Core Tables)
```
users            subscriptions                podcasts
────────         ──────────────────────────   ────────────────────
id               id                           id
email            user_id (FK)                 user_id (FK)
created_at       stripe_customer_id           topic
                 stripe_subscription_id       duration_minutes
                 tier (free|pro|unlimited)    script (JSON)
                 status                       audio_url (R2)
                 current_period_end           created_at
```

### Where Business Logic Lives
| Logic | Where | Why |
|-------|-------|-----|
| Subscription tier enforcement | Backend middleware | Client-side can be manipulated |
| Usage limits (episodes/month) | Backend (query DB) | Never trust the client |
| Prompt engineering / Claude call | Backend | API key must stay server-side |
| ElevenLabs TTS + audio stitching | Backend | API key + heavy processing |
| Stripe webhook handling | Backend | Updates subscription state |
| Audio upload to R2 | Backend | Server-to-server |
| Input validation | Both | Client for UX, backend for security |
| Playback state (progress, current line) | Client | Pure UI state |
| Auth token management | Supabase SDK on client | Handles refresh automatically |

**The rule:** if it touches money, API keys, or data integrity — it lives on the backend.

---

## MVP Definition

### Problem Statement
People want to go deep on specific topics but existing podcasts are too broad, too long, or don't cover the exact angle they care about. There's no way to get an on-demand, personalized educational podcast on precisely what you want to know, right now.

### Target User
Curious learners — people who listen to podcasts to understand things, not just to be entertained. They have a specific question and want it explored thoroughly.

### MVP User Flow
```
Open app
  → Sign up / Sign in
    → Enter topic + pick length (10 or 15 min only)
      → Wait screen (background generation)
        → Audio player (listen)
          → Basic history (last 5 episodes)
```

### MVP Feature List
| Feature | Why it's in |
|---------|-------------|
| Email auth (Supabase) | Need identity to store history and eventually gate tiers |
| Topic input + duration (10 or 15 min only) | Core input; limit lengths to control cost and generation time |
| Script generation via Claude (streamed) | The product |
| ElevenLabs TTS | Browser TTS gives false negatives — bad voice = users reject concept, not idea |
| Audio playback (streaming, no download) | Enough to validate the experience |
| Basic episode history (last 5) | Proves retention value; shows the app is worth returning to |

### What NOT to Build Yet
| Feature | Why not |
|---------|---------|
| Subscription tiers / Stripe | Validate the product before monetizing |
| 30-min and 1-hour episodes | Expensive; validate with short form first |
| MP3 download | Playback is enough to test the concept |
| Custom / selectable voices | Complexity without validated demand |
| Sharing / social features | No network yet |
| Push notifications | Premature |
| Collapsible history sidebar | A flat list works for now |
| Resume-from-line | Nice UX, not blocking |
| Web version | Validate on mobile first |
| Background job queue (Trigger.dev) | Only needed for 30+ min episodes |

### MVP Cost Control
With ElevenLabs in the MVP there are real per-character costs. Hard cap: **5 free episodes per user** — enough to experience the product and decide if it's worth paying for.

### The Question This MVP Answers
"Do people find a personalized AI podcast valuable enough to come back for more?" Not "can this scale?" — that's v2.

---

## Infrastructure Decisions

### Frontend: Expo (React Native)
- **Why:** Existing React knowledge; one codebase for iOS + Android; EAS handles builds, signing, OTA updates
- **Risks:** Performance ceiling lower than native; Apple review adds latency; EAS build minutes limited on free tier
- **Simpler alternative:** Mobile-responsive Next.js web app — no app store, instant deploy, but no native experience

### Backend: Next.js API Routes on Vercel
- **Why:** Same language as frontend; zero-config deploy; native streaming support for Claude progress; secrets stay server-side
- **Risks:** 30s default / 300s Pro function timeout — Claude + ElevenLabs must be streamed in parallel, not sequentially
- **Simpler alternative:** Railway + Express.js — persistent server, no cold starts, no timeout cliffs, flat pricing

### Database: Supabase (Postgres)
- **Why:** Relational model fits users → podcasts; auth + DB + RLS in one dashboard; free tier sufficient for MVP
- **Risks:** Free tier pauses after 1 week of inactivity (upgrade to Pro before real user testing); vendor lock-in across DB + auth
- **Simpler alternative:** Neon (Postgres) + Clerk (auth) — more vendors, cleaner separation, less lock-in

### Auth: Supabase Auth
- **Why:** Included with Supabase; JWTs pair with RLS; supports email/password, magic link, Apple/Google login
- **Risks:** Coupled to Supabase — migrating DB means migrating auth too; Apple Sign-In required if any social login offered
- **Simpler alternative:** Clerk — better DX and edge case handling; costs ~$25/mo at low scale

### Hosting & Deployment
| Layer | Tool | Notes |
|-------|------|-------|
| Backend API | Vercel | Zero-config Next.js; watch timeout limits |
| Mobile | Expo EAS | iOS/Android builds, signing, OTA updates |
| Audio files | Cloudflare R2 | Zero egress fees; pre-signed URLs for playback |
| Database | Supabase | Covered above |

### Fastest Path to MVP (If Validating Quickly)
All-in-one Supabase approach: auth + DB + edge functions + storage in one vendor. Swap to the full recommended stack once validated.

---

## System Architecture

### Component Diagram
```
┌─────────────────────────────────────────────────────────────┐
│                     Browser (Next.js)                       │
│                                                             │
│  /auth          /generate          /player/[id]  /history  │
│  Sign in/up  →  Topic + Duration → Audio Player   Episode  │
│                                                    List     │
│  ┌──────────────────────────────────────────────────────┐  │
│  │              Supabase JS Client (SDK)                │  │
│  │  auth session │ DB reads │ Storage URLs              │  │
│  └────────────────────────┬─────────────────────────────┘  │
└───────────────────────────┼─────────────────────────────────┘
                            │ HTTPS + JWT
            ┌───────────────▼────────────────┐
            │        Supabase Platform        │
            │  ┌─────────────────────────┐   │
            │  │     Edge Functions      │   │──► Anthropic Claude
            │  │  generate-script        │   │──► ElevenLabs
            │  │  synthesize-audio       │   │
            │  └────────────┬────────────┘   │
            │  ┌────────────▼────────────┐   │
            │  │    Postgres + Auth      │   │
            │  │  users · episodes       │   │
            │  └─────────────────────────┘   │
            │  ┌─────────────────────────┐   │
            │  │    Storage (/audio)     │   │
            │  └─────────────────────────┘   │
            └────────────────────────────────┘
```

### Data Flow (Happy Path)
1. User submits topic + duration
2. Client queries episode count — reject if >= 5 (usage limit)
3. Client calls `generate-script` Edge Function with JWT
4. Edge Function verifies JWT, streams Claude → streams tokens back as SSE
5. Client renders script in real-time as tokens arrive
6. Script complete → client calls `synthesize-audio` with script JSON
7. Edge Function calls ElevenLabs per speaker turn, stitches audio, uploads to Storage
8. Edge Function writes episode record to Postgres, returns episode_id + audio_url
9. Client navigates to /player/[episode_id], fetches signed URL, plays audio

### API Boundaries
```
Client  →  Supabase Auth         login, logout, session refresh
Client  →  Supabase DB (SDK)     read episodes, check usage count
Client  →  Edge Function         generate-script, synthesize-audio
Client  →  Supabase Storage      fetch signed URL for audio playback

Edge Function  →  Anthropic      script generation (streaming)
Edge Function  →  ElevenLabs     audio synthesis
Edge Function  →  Supabase DB    write episode record
Edge Function  →  Supabase Storage  upload MP3
```
API keys (Anthropic, ElevenLabs) never leave Edge Functions.

### Where State Lives
| State | Where |
|-------|-------|
| Auth session + JWT | Supabase Auth SDK (auto-refreshes) |
| Episode history | Supabase Postgres (source of truth) |
| Audio files | Supabase Storage |
| Streaming script tokens | React local state (ephemeral) |
| Audio playback (play/pause/seek) | React local state |
| Usage count | Supabase Postgres (checked server-side before generation) |

No Redux or complex state library needed — React state + Supabase SDK covers everything at MVP scale.

### Database Schema
```sql
episodes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users not null,
  topic       text not null,
  duration    int not null,
  script      jsonb not null,        -- [{speaker, text}]
  audio_url   text not null,         -- Supabase Storage path
  created_at  timestamptz default now()
)

alter table episodes enable row level security;
create policy "own episodes" on episodes
  using (auth.uid() = user_id);
```

### Folder Structure
```
/app
  /auth/page.tsx              ← sign in / sign up
  /generate/page.tsx          ← topic input + live generation
  /player/[id]/page.tsx       ← audio player + script view
  /history/page.tsx           ← episode list
  layout.tsx
  page.tsx                    ← redirect based on auth state

/components
  TopicInput.tsx
  DurationPicker.tsx
  GenerationProgress.tsx
  AudioPlayer.tsx
  EpisodeCard.tsx

/lib
  supabase.ts                 ← client init only
  episodes.ts                 ← all episode DB calls
  auth.ts                     ← auth helpers

/supabase
  /functions
    /generate-script/index.ts
    /synthesize-audio/index.ts
  /migrations
    001_create_episodes.sql
```

### Scaling (When It Becomes Real)
| Concern | Trigger | Fix |
|---------|---------|-----|
| ElevenLabs cost | User growth | Add paid tiers; pass cost through |
| Edge Function timeouts | 30+ min episodes | Split into async job + Supabase Realtime notify |
| Storage egress cost | High playback traffic | Swap Supabase Storage → Cloudflare R2 |
| DB query load | Thousands of users | Index on (user_id, created_at) |

---

## Build Plan (Step-by-Step)

### Step 1: Project Scaffold
**Goal:** Next.js app running locally, Supabase client connected.
**Files:** `.env.local`, `/lib/supabase.ts` (browser + server clients via `@supabase/ssr`), `/middleware.ts`, `/app/layout.tsx`
**Done when:** `npm run dev` works, Supabase client initializes without console errors.
**Mistakes:**
- Use `@supabase/ssr` not `@supabase/supabase-js` directly — App Router needs separate browser/server clients
- Middleware is not optional — without it, session cookies don't refresh and users get silently logged out
- Use `.env.local` not `.env` — Next.js gitignores `.local` files; `.env` gets committed

### Step 2: Auth
**Goal:** Sign up, sign in, sign out working. Protected routes redirect to `/auth`.
**Files:** `/app/auth/page.tsx`, `/app/auth/callback/route.ts`, `/middleware.ts`, `/lib/auth.ts`
**Done when:** Email signup → confirmation → login flow works. `/generate` redirects when logged out. Session survives page refresh.
**Mistakes:**
- Use `getUser()` not `getSession()` for auth checks — `getSession()` reads the cookie without server validation and can be spoofed
- Build `/auth/callback/route.ts` — without it, email confirmation links land on a broken page
- Pass `?next=/original-path` through the login flow so users land where they intended, not always on `/generate`
- Don't disable email confirmation in production — only for local dev

### Step 3: Database Migration
**Goal:** `episodes` table exists with RLS enabled.
**Files:** `/supabase/migrations/001_create_episodes.sql`
**Done when:** Authenticated user can insert/select own rows. Different user's query returns zero rows.
**Mistakes:**
- Include `with check` on the policy, not just `using` — `using` controls reads, `with check` controls writes
- Test RLS with two separate accounts before moving on — don't assume it works
- Never store audio binary in Postgres — store the Storage path as text

### Step 4: `generate-script` Edge Function
**Goal:** Verifies JWT, calls Claude with streaming, returns SSE stream of script tokens.
**Files:** `/supabase/functions/generate-script/index.ts`, `/supabase/functions/_shared/cors.ts`
**Done when:** `curl` with valid JWT returns a streaming script. Function logs show successful Claude call.
**Mistakes:**
- Handle `OPTIONS` preflight — without it, every browser request fails with a CORS error before it even fires
- Add CORS headers to ALL responses including errors — a 401 without CORS headers shows as "Network Error"
- Set secrets via `supabase secrets set` — hardcoded keys or env files don't exist in the deployed environment
- Import Anthropic SDK with `npm:` specifier: `import Anthropic from 'npm:@anthropic-ai/sdk'`
- System prompt must demand raw JSON only — without it, Claude returns markdown and JSON.parse throws

### Step 5: Generate Page UI
**Goal:** Topic input → duration picker → Generate → script streams in, displayed when complete.
**Files:** `/app/generate/page.tsx`, `/components/TopicInput.tsx`, `/components/DurationPicker.tsx`, `/components/GenerationProgress.tsx`
**Done when:** Full script generation works in the browser. Button disabled during generation. Errors surface clearly.
**Mistakes:**
- Attach JWT to every Edge Function call: `Authorization: Bearer ${session.access_token}`
- Buffer the full stream before parsing JSON — `JSON.parse` on partial content throws
- Disable the Generate button during generation — double-clicks fire two concurrent Claude calls
- Show meaningful progress messages ("Researching...", "Writing...") — a blank spinner for 20s causes abandonment

### Step 6: `synthesize-audio` Edge Function
**Goal:** Takes script array, calls ElevenLabs per speaker turn, stitches audio, uploads to Storage, writes episode row, returns episode ID.
**Files:** `/supabase/functions/synthesize-audio/index.ts`
**Done when:** Episode row in Postgres. MP3 in Supabase Storage. End-to-end under 90s for 10-min episode.
**Mistakes:**
- Loop over speaker turns with correct voice IDs — don't send the full script to one voice
- Use service role key for Storage uploads — anon key can't write to restricted buckets
- Upload with `audio/mpeg` not `audio/mp3` MIME type — wrong type breaks playback in some browsers
- Save the script JSON to the episode row now — don't regenerate it later
- Add a simple retry (2 attempts, 1s delay) around ElevenLabs calls — it rate-limits under load

### Step 7: Audio Player Page
**Goal:** `/player/[id]` fetches episode, plays audio, shows script.
**Files:** `/app/player/[id]/page.tsx`, `/components/AudioPlayer.tsx`
**Done when:** Direct URL loads episode. Audio plays on user press. Script visible below player.
**Mistakes:**
- Use a signed URL for playback: `supabase.storage.from('audio').createSignedUrl(path, 3600)` — private buckets block direct paths
- Never use `autoplay` — browsers block it without a user gesture; audio fails silently
- Handle missing/unauthorized episodes — if RLS filters the row to null, redirect to `/history` with an error

### Step 8: Episode History Page
**Goal:** Last 5 episodes listed in reverse chronological order. Click navigates to player.
**Files:** `/app/history/page.tsx`, `/components/EpisodeCard.tsx`
**Done when:** Episodes listed correctly. Empty state handled. Each card links to `/player/[id]`.
**Mistakes:**
- Always add `.order('created_at', { ascending: false }).limit(5)` — without it you get all rows in undefined order
- Build the empty state — new users see a blank page without it
- Show only topic, duration, date in the card — not raw audio URLs or script JSON

### Step 9: Usage Limit Enforcement
**Goal:** Hard cap of 5 free episodes per user. Enforced client-side (UX) and server-side (security).
**Files:** `/app/generate/page.tsx` (disable button), `/supabase/functions/generate-script/index.ts` (reject with 429)
**Done when:** 6th generation attempt is blocked in the UI. Calling the Edge Function directly also returns 429.
**Mistakes:**
- Never enforce only on the client — it takes 10 seconds to bypass
- Never enforce only on the server — user clicks, waits, gets an error; check first on load
- Return a clear error: `{ error: 'limit_reached' }` with status 429, not a generic 500
- Include a CTA to upgrade even if payments aren't built yet — "limit reached" is a dead end otherwise

### Step 10: Deploy
**Goal:** App live on production Vercel URL. Full flow works against production Supabase.
**Done when:** A fresh user can sign up, generate an episode, and listen to it on the production URL.
**Mistakes:**
- Set all env vars in Vercel dashboard — `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` must point to production, not localhost
- Set Site URL in Supabase Auth → URL Configuration — without it, confirmation emails link to localhost in production
- Run `supabase db push --linked` to apply migrations to the production database
- Run `supabase secrets set` targeting production for all Edge Function secrets
- Test the full flow yourself on the production URL before sharing — assume something is broken

---

## Planned Features (Post-MVP)
- Collapsible sidebar with full podcast history (Postgres)
- 30-min and 1-hour episode support (requires background job queue)
- Subscription tiers + Stripe billing
- MP3 download
- Resume-from-line playback
- Custom voice selection
