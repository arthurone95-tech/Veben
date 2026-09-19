# User Documentation — Veben

## 1. Getting Started
1.  **Sign Up:** Use email/password (confirm your email) or sign in with GitHub.
2.  **Create a Workspace:** Give your workspace and first project a name.
3.  **Connect Your Tools:** Link GitHub to see commits, Vercel to see deployments, and Sentry to see error groups. GitHub uses OAuth; Vercel and Sentry use an API token you paste into Settings.

## 2. The Core Workflow

### Step 1: Write your Blueprint
- Navigate to the "Blueprint" tab.
- Write your product vision in plain English.
  *Example: "EzyDrive must work offline for drivers in Ghana. It should sync GPS routes when signal is available."*
- Optionally add Foundation rules (non-negotiable constraints that alert on violations).
- Click **"Lock Blueprint"**. This is your True North.

### Step 2: Watch the Trend
- Once a project is connected, Veben captures commits, deployments, and errors on a schedule (a daily check plus webhook triggers), then scores each against your Blueprint.
- The **Drift Dashboard** shows a "Deviation Score" (0–100%).
- Green = On Track. Amber = Minor Drift. Red = Major Drift.

### Step 3: Understand the "As-Built"
- The **As-Built** view shows what is actually running in production: the latest commits, deployments, recent runtime errors, and captured snapshots.
- Compare it with your Blueprint to see where the system has drifted.

### Step 4: Inspect a Deviation
- If you see a Red Deviation, click **"Inspect"**.
- Veben shows the causal chain: the Blueprint intent, the commit that deviated, the reason for the change, the deployment, and the runtime error (if any) that resulted.
- Prompt/AI evidence is included only when reasoning was attached; otherwise it shows "No prompt evidence captured".
- This lets you debug *intent*, not just code.

### Step 5: Formally Revise the Plan
- If you decide to change direction, click **"Create Revision"**.
- Write a reason: *"Pivoting from offline-first to real-time due to customer feedback."*
- The old Blueprint is archived, and the new one becomes the True North.

### Billing
- The **Pricing** page shows the Free and Pro plans. Pro is available through Stripe (Checkout + a "Manage billing" dashboard page) once billing is enabled with test keys; customer support is via the Contact page.

## 3. Glossary of Terms (Quick Reference)
- **Blueprint:** Your locked intent.
- **Deviation:** The gap between your plan and your deployed code.
- **Inspect:** The tool to trace a bug back to its original reasoning.
- **Foundation:** A critical rule that cannot be broken (alerts on violation).