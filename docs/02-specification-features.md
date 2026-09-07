# Product / Project Specification — Veben

## 1. Terminology (The 7 Core Actions)
| Term | Domain | Definition |
| :--- | :--- | :--- |
| **Blueprint** | Drift (Plan) | The locked, original intent written in plain English. |
| **Deviation** | Drift (Plan) | The measurable gap between the Blueprint and the current As-Built system (expressed as a % or diff). |
| **Revision** | Drift (Plan) | The formal, logged act of updating the Blueprint, including a human-written reason for the change. |
| **Trend** | Drift (Plan) | The historical graph of Deviation over time. |
| **Foundation** | Engine (Inspect) | Non-negotiable constraints (e.g., "Must be offline-first") that trigger instant alerts if violated. |
| **As-Built** | Engine (Inspect) | The real-time snapshot of the current deployed system (code, DB schema, configs). |
| **Inspect** | Engine (Inspect) | The action of unraveling a specific error or commit to reveal the full causal chain. |

## 2. Feature Modules

### Module A: The Plan Room (Drift)
- **Blueprint Creation:** Rich text editor with versioning.
- **Deviation Dashboard:** Visual chart showing the semantic similarity score (vector embedding) between Blueprint text and recent commit messages/deployment logs.
- **Revision Log:** Immutable timeline of all changes made to the Blueprint, tied to specific commits.

### Module B: The Connector Hub
- **GitHub Connector:** Pulls commit messages, PR descriptions, and file change metadata.
- **Vercel Connector:** Pulls deployment status and environment variables.
- **Sentry Connector:** Pulls stack traces and error frequency.
- **AI Connector:** Pulls prompt history and tool-call reasoning from the development session.

### Module C: The Inspection Deck (Engine)
- **Trace View:** When a user clicks "Inspect" on a Deviation/Error, the engine generates a visual graph: *Intent → Prompt → Code Block → Runtime Error*.
- **Foundation Alerts:** If a commit violates a Foundation rule, a high-priority flag is raised, bypassing standard Deviation metrics.