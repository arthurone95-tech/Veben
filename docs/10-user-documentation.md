# User Documentation — Veben

## 1. Getting Started
1.  **Sign Up:** Use Email, Google, or GitHub.
2.  **Create a Workspace:** Name your company/project.
3.  **Connect Your Tools:** Link GitHub (to see commits), Vercel (to see deploys), and Sentry (to see errors).

## 2. The Core Workflow

### Step 1: Write your Blueprint
- Navigate to the "Blueprint" tab.
- Write your product vision in plain English.
  *Example: "EzyDrive must work offline for drivers in Ghana. It should sync GPS routes when signal is available."*
- Click **"Lock Blueprint"**. This is your True North.

### Step 2: Watch the Trend
- Every time your team pushes code, Veben automatically checks the commit messages and changed files against your Blueprint if the user approves it.
- The **Drift Dashboard** shows a "Deviation Score" (0-100%).
- Green = On Track. Amber = Minor Drift. Red = Major Drift.

### Step 3: Understand the "As-Built"
- The **As-Built** view shows exactly what is running in production right now.
- Compare it side-by-side with your Blueprint.

### Step 4: Inspect a Deviation
- If you see a Red Deviation, click **"Inspect"**.
- Veben will show you:
  1.  The original line of your Blueprint.
  2.  The specific AI prompt or human conversation that led to the code change.
  3.  The exact code that was written.
  4.  The runtime error (if any) that resulted.
- This allows you to debug *intent*, not just code.

### Step 5: Formally Revise the Plan
- If you decide to change direction, click **"Create Revision"**.
- Write a reason: *"Pivoting from offline-first to real-time due to customer feedback."*
- The old Blueprint is archived, and the new one becomes the True North.

## 3. Glossary of Terms (Quick Reference)
- **Blueprint:** Your locked intent.
- **Deviation:** The gap between your plan and your deployed code.
- **Inspect:** The tool to trace a bug back to its original reasoning.
- **Foundation:** A critical rule that cannot be broken (alerts on violation).