# Product Requirements Document (PRD) — Veben

## 1. Product Name (Placeholder)
**Veben** (from "to weave"). 
*Note: This name is provisional. The platform is built so that the name can be swapped globally without affecting core logic.*

## 2. Executive Summary
Veben is a **Semantic Connective Layer** for software development. It does not host code, databases, or models. Instead, it sits on top of existing tools (GitHub, Vercel, Sentry, OpenAI) and weaves their data together using **human intent** as the master thread.

The industry is drowning in output (code, logs, commits). We are starving for *context*. Veben answers the question no other tool can: *"Why did we build this, and did we build what we actually meant to?"*

## 3. Core Problem Statement
- **The Drift Problem:** By the time an idea becomes deployed code, 40% of the original intent is lost.
- **The Silo Problem:** GitHub tracks *what* changed. ChatGPT tracks *reasoning*. Logs track *runtime*. None of these timelines talk to each other.
- **The Debugging Gap:** When an app breaks, developers debug syntax (stack traces). Veben allows debugging *intent* (the original prompt and reasoning that caused the bug).

## 4. Target Audience
- **Founders / Product Managers:** To track if the product is deviating from the business vision.
- **Software Engineers:** To understand the *causal chain* behind bugs and performance issues.
- **Security / Compliance Officers:** To audit *why* autonomous agents made specific decisions.

## 5. Core Philosophy (Non-Negotiable)
- **Connective, not Competitive:** We do not replace GitHub, VS Code, or Hosting platforms.
- **Read-Only Respect:** We pull data via APIs (read-only where possible). We never modify user code or infrastructure.
- **Single Source of Truth for Intent:** We own the "Why," not the "What."

## 6. High-Level Features
1. **Intent Locker (Blueprint):** Users write their vision in plain English. This is locked as the source of truth.
2. **Drift Radar:** Measures the semantic gap between the Blueprint and the live "As-Built" system.
3. **Causal Inspection:** When a deviation or error occurs, users can "Inspect" to trace back to the exact prompt and AI reasoning that caused it.
4. **Connector Hub:** Unified integration with GitHub, Vercel, Sentry, and LLM providers to normalize data into a single format.