# Technical Documentation — Veben

## 1. Core Stack (Approved for V1)
| Layer | Technology |
| :--- | :--- |
| **Frontend Framework** | Next.js 15 (App Router) |
| **Language** | TypeScript (Strict mode) |
| **Styling** | Tailwind CSS |
| **UI Components** | shadcn/ui (Radix primitives) |
| **Animations** | Framer Motion |
| **Icons** | Lucide React |
| **Charts** | Recharts |
| **Backend Logic** | Next.js Server Actions + Route Handlers |
| **Validation** | Zod (Enforced at the connector boundary) |
| **Database** | PostgreSQL (Supabase) |
| **ORM / Query Builder** | Drizzle ORM |
| **Authentication** | Supabase Auth (Email, Google, GitHub OAuth) |
| **AI / LLM** | NVIDIA API (revision suggestions, P3 M4) + NVIDIA embeddings NIM (Deviation, P3 M5) |
| **Background Jobs** | Inngest |
| **Hosting** | Vercel (Frontend/API) + Supabase (DB/Auth) |
| **Monitoring (App)** | Sentry |
| **Analytics (Product)** | PostHog |
| **Payments** | Stripe (Future phase) |
| **Email** | Resend (Future phase) |
| **Testing Unit** | Vitest + React Testing Library |
| **Testing E2E** | Playwright |
| **CI/CD** | GitHub Actions |
| **Package Manager** | pnpm |

## 2. Folder Structure (V1)
veben/
├── app/
│ ├── (auth)/ # Authentication routes
│ ├── (dashboard)/ # Protected app routes
│ │ ├── projects/
│ │ ├── blueprint/
│ │ └── inspect/
│ ├── api/
│ │ └── webhooks/ # GitHub/Inngest webhooks
│ └── layout.tsx
├── components/
│ ├── ui/ # shadcn/ui components
│ └── shared/ # Custom components
├── lib/
│ ├── db/ # Drizzle schemas & migrations
│ ├── connectors/ # GitHub, Vercel, Sentry, OpenAI
│ ├── ai/ # Prompt templates & SDK wrapper
│ └── utils/ # Zod schemas, helpers
├── jobs/ # Inngest function definitions
├── tests/
│ ├── unit/
│ └── e2e/
├── config/
│ └── constants.ts # APP_NAME, thresholds, etc.
└── .env.local # Environment variables

## 3. Critical Environment Variables
Supabase
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

GitHub OAuth (for user login + API access)
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=

External APIs
NVIDIA_EMBEDDING_API_KEY= (Deviation embeddings, P3 M5 — implemented; gated by DEVIATION_EMBEDDINGS_ENABLED + NVIDIA_EMBEDDING_* config)
NVIDIA_REVISION_API_KEY= (revision suggestions, P3 M4)
VERCEL_API_TOKEN=
SENTRY_AUTH_TOKEN=

Inngest
INNGEST_EVENT_KEY=
INNGEST_SIGNING_KEY=

Optional (Phases 2+)
STRIPE_SECRET_KEY=
RESEND_API_KEY=