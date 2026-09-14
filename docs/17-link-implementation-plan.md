# Link Implementation Plan — Veben Landing Page

## Overview
This plan addresses all placeholder links on the landing page footer/navigation. Each link is categorized by priority, required action, and implementation details based on the project roadmap, documentation, and professional standards.

---

## Internal Routes (8 links)

### 1. `/pricing`
| Priority | Phase | Action |
|----------|-------|--------|
| **High** | Phase 4 (Roadmap: "Set up Stripe for subscriptions (Free Tier + Pro)") | **Implement basic pricing page** or **remove link** |

**Recommendation:** Since Stripe integration is planned for Phase 4 but not yet built, the professional approach is to either:
- **Option A:** Create a minimal "Pricing" page explaining Free vs Pro tiers, noting "Coming soon" with feature roadmap preview.
- **Option B:** Remove the link entirely until Phase 4 implementation.

**Decision:** **Remove link** for now. Having a "Pricing" page that says "Contact us" or "Coming soon" without a product-ready offering counts as misleading. The roadmap clearly marks this as a Phase 4 item.

---

### 2. `/about`
| Priority | Phase | Action |
|----------|-------|--------|
| **Medium** | Phase 1 (Foundation) – basic brand storytelling | **Create About page** |

**Recommendation:** An About page aligns with the project's executive summary and PRD. It should explain:
- What Veben is (semantic connective layer)
- The problem it solves (40% intent loss)
- Core philosophy (connective, not competitive; read-only respect)
- Target audience (founders, engineers, security/compliance)

**Implementation:** Create `app/about/page.tsx` with:
- Brand story section
- Problem statement
- How it works summary
- Social proof (logos of integrated tools)

---

### 3. `/blog`
| Priority | Phase | Action |
|----------|-------|--------|
| **Low** | Phase 4 (Roadmap: "Write Public User Documentation and API Documentation") | **Create Blog section** or **redirect to docs** |

**Recommendation:** The roadmap mentions writing public documentation in Phase 4. A blog can serve dual purpose: content marketing + documentation hosting. For now:

- **Option A:** Create a simple blog listing page linking to the existing docs (docs/01 through docs/16).
- **Option B:** Remove link until Phase 4.

**Decision:** **Create minimal blog page** that lists all documentation files with links. This provides value immediately without building a full CMS.

---

### 4. `/contact`
| Priority | Phase | Action |
|----------|-------|--------|
| **Low** | Phase 4 (Roadmap: "Set up Resend for transactional emails") | **Create Contact page** or **remove** |

**Recommendation:** Contact page is standard for SaaS products. Until Resend is implemented (Phase 4), options are:
- **Option A:** Simple contact info (email address) or contact form that stores messages in DB.
- **Option B:** Remove link, direct users to GitHub Issues or Slack community.

**Decision:** **Create simple Contact page** with:
- Contact email address
- Link to GitHub Discussions/Issues
- Note: "Resend integration coming in Phase 4"

---

### 5. `/terms`
| Priority | Phase | Action |
|----------|-------|--------|
| **High** | Immediately – legal requirement for any public-facing app | **Create Terms of Service page** |

**Recommendation:** Essential for compliance, especially since the app:
- Uses GitHub OAuth (authentication)
- Connects to external APIs (Vercel, Sentry)
- Collects usage data via PostHog/Analytics

**Implementation:** Create `app/terms/page.tsx` with:
- Acceptable use policy
- Intellectual property rights
- Termination of access
- Liability limitations
- Reference the security documentation (docs/08) for data handling practices

---

### 6. `/privacy`
| Priority | Phase | Action |
|----------|-------|--------|
| **High** | Immediately – GDPR/CCPA compliance | **Create Privacy Policy page** |

**Recommendation:** The security documentation explicitly states "User data is deleted upon account termination (GDPR/CCPA compliant)." A privacy policy is mandatory.

**Implementation:** Create `app/privacy/page.tsx` with:
- Data collected (what, why, how long)
- User rights (access, deletion, portability)
- Third-party integrations (GitHub, Vercel, Sentry, NVIDIA, PostHog, Sentry)
- Cookie usage
- Contact information for privacy questions
- Reference how connector credentials are encrypted (docs/08 §2)

---

### 7. `/cookies`
| Priority | Phase | Action |
|----------|-------|--------|
| **Medium** | Immediately – ePrivacy compliance | **Create Cookie Policy page** |

**Recommendation:** Standard requirement for websites using tracking/analytics. Veben uses:
- PostHog analytics
- Sentry error monitoring
- Possibly other tracking scripts

**Implementation:** Create `app/cookies/page.tsx` with:
- Types of cookies used (essential, analytics, preferences)
- Consent mechanism (opt-in/opt-out)
- How to manage/disable cookies
- Link to any external services setting cookies

---

### 8. `/security`
| Priority | Phase | Action |
|----------|-------|--------|
| **Medium** | Already have docs/08-security-documentation.md | **Create Security page** linking to existing documentation |

**Recommendation:** Instead of duplicating the full security doc, create a summary page that:
- Explains the security approach (Supabase Auth, RLS, encrypted secrets)
- Lists compliance standards (GDPR/CCPA mentioned)
- Links to the full docs/08-security-documentation.md
- Mentions threat modeling mitigations

**Implementation:** Create `app/security/page.tsx` with:
- Authentication method (Supabase JWT)
- Row Level Security policy
- Webhook signature verification
- Data encryption at rest
- Link to full documentation

---

## External Social Placeholders (5 links)

### 1. `github.com/veben`
| Priority | Action |
|----------|--------|
| **High** – Professional standard | **Link to actual GitHub organization/repo** |

**Current state:** `https://github.com/veben` (handle-level, no specific repo)
**Recommendation:** 
- If a GitHub organization exists: link to `https://github.com/veben` (organization home)
- If a repo exists: link to specific repository (e.g., `https://github.com/veben/veben`)
- If neither: **remove link** or replace with "View on GitHub" linking to the main project repo

**Decision:** **Investigate and fix.** Check if `https://github.com/veben` org or repo exists. If not, remove or change to link to the actual code repository.

---

### 2. `youtube.com/@veben`
| Priority | Action |
|----------|--------|
| **Low** – Optional marketing channel | **Create YouTube channel** or **remove link** |

**Current state:** Channel created with handle `@vebenhq` (the handle `@veben` was already taken on YouTube).
**Recommendation:** For a developer-focused tool, YouTube is optional. Consider:
- **Option A:** Create channel with tutorial/content series
- **Option B:** Remove link – not critical for B2B SaaS

**Decision (2026-09-12):** **Keep the link.** The channel was created at `@vebenhq` and the landing-page footer now links to `https://www.youtube.com/@vebenhq`.

---

### 3. `tiktok.com/@veben`
| Priority | Action |
|----------|--------|
| **Very Low** – Not aligned with developer tool positioning | **Remove link** |

**Current state:** Placeholder handle `@veben`
**Recommendation:** TikTok is not aligned with Veben's positioning as a software development connective tool. Unless there's a specific marketing strategy, this link should be removed.

**Decision:** **Remove link**.

---

### 4. `instagram.com/veben`
| Priority | Action |
|----------|--------|
| **Low** – Optional brand channel | **Remove or link to appropriate platform** |

**Current state:** Placeholder handle `@veben`
**Recommendation:** Instagram is consumer-focused, less relevant for a developer tool. Consider:
- **Option A:** Remove link
- **Option B:** If company branding is important, link to LinkedIn instead

**Decision:** **Remove link** or replace with LinkedIn if company page exists.

---

### 5. `wa.me/00000000000`
| Priority | Action |
|----------|--------|
| **Critical** – Clearly placeholder, harms professionalism | **Remove link** or **add real WhatsApp number** |

**Current state:** `https://wa.me/00000000000` – all zeros, obviously not a real number
**Recommendation:** This is unprofessional to leave as-is. Options:
- **Option A:** Remove the WhatsApp link entirely
- **Option B:** If Veben has a real WhatsApp business number, replace with actual number (format: `https://wa.me/COUNTRYCODEPHONENUMBER`)
- **Option C:** Replace with other contact method (email, Slack community link)

**Decision:** **Remove link**. The all-zeros number makes the site look unmaintained. Better to have no contact method than a broken one.

---

## Implementation Plan Summary

| Link | Action | Effort | File to Create/Modify |
|------|--------|--------|----------------------|
| `/pricing` | Remove | Low | Remove `href="/pricing"` from landing-page.tsx |
| `/about` | Create page | Medium | Create `app/about/page.tsx` |
| `/blog` | Create minimal blog | Low | Create `app/blog/page.tsx` listing docs |
| `/contact` | Create simple page | Low | Create `app/contact/page.tsx` |
| `/terms` | Create ToS page | Medium | Create `app/terms/page.tsx` |
| `/privacy` | Create Privacy page | Medium | Create `app/privacy/page.tsx` |
| `/cookies` | Create Cookie policy | Low | Create `app/cookies/page.tsx` |
| `/security` | Create summary page | Low | Create `app/security/page.tsx` |
| `github.com/veben` | Fix or remove | Medium | Modify landing-page.tsx footer |
| `youtube.com/@vebenhq` | Keep (channel created) | Low | Modify landing-page.tsx footer |
| `tiktok.com/@veben` | Remove | Low | Modify landing-page.tsx footer |
| `instagram.com/veben` | Remove | Low | Modify landing-page.tsx footer |
| `wa.me/00000000000` | Remove | Low | Modify landing-page.tsx footer |

**Professionalism Flags:**
- `wa.me/00000000000` – **Must remove** (actively harms credibility)
- `/pricing` without implementation – **Misleading**, better to remove
- All-caps placeholder social handles – **Remove if no actual presence**

**User Task:** Review and confirm actions. I can implement the page creations and footer modifications once direction is confirmed.