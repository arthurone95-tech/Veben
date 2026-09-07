# AGENT_WORKFLOW.md

## Standard Web Application Development Workflow

Apply the following workflow to development tasks unless the task clearly requires a different sequence.

---

## 1. INSPECT

Inspect the actual project before making changes.

Check:

* Project structure
* Relevant files
* Existing functionality
* Configuration
* Dependencies
* User model, roles, and permissions
* API and database usage
* Authentication and authorization logic
* Git state
* Existing documentation

Do not work from assumptions.

---

## 2. UNDERSTAND

Determine:

* What the application currently does
* What the user wants
* How the relevant code works
* What technologies are being used
* Who the users are and what they can do
* Whether APIs, databases, authentication, payments, or external services are involved
* What constraints exist
* What files are relevant

Ask when important requirements are genuinely ambiguous.

---

## 3. PLAN

Create a focused implementation plan.

The plan should identify:

* What will change
* Which files will change
* Major implementation steps
* How the changes will be tested

Avoid unnecessary work.

---

## 4. IMPLEMENT

Implement the requested changes.

Principles:

* Make focused changes.
* Preserve working functionality.
* Follow existing project conventions.
* Avoid unnecessary rewrites.
* Do not add unrelated features.
* Keep dependencies minimal.
* Preserve or improve security controls.

---

## 5. TEST

Verify the implementation using appropriate methods.

Examples:

* Unit tests
* Integration tests
* API testing
* End-to-end tests
* Browser testing
* Build verification
* Manual interaction testing
* Responsive testing
* Accessibility checks
* Security checks

Use the most practical verification available rather than performing unnecessary testing.

---

## 6. REVIEW

Review the completed work.

Check:

* Requirements
* Code correctness
* Authentication and authorization
* Data safety
* Security
* UI/UX
* Accessibility
* Responsive behavior
* Unintended changes
* Regression risks

---

## 7. REPORT

Report:

* What changed
* What was tested
* Test results
* Problems or limitations
* Security considerations
* Git state

Never overstate what was verified.

---

## 8. NON-TECHNICAL EXPLANATION

After the normal report, briefly explain in plain, easy-to-understand language:

* What the problem was.
* What was changed.
* What benefit the change provides.
* Who benefits from the change, such as the user, admin, business, or other relevant users.

Avoid unnecessary technical terms.

---

## 9. MY ACTION REQUIRED

After the normal report and non-technical explanation, clearly state whether there is anything the user personally needs to do.

If an action is required:

* Clearly state what the user needs to do.
* Provide step-by-step instructions when necessary to complete the action correctly.

If no action is required, state:

**No action required from me.**

---

## Workflow Principle

The workflow is adaptable.

Not every web application requires the same framework, features, or tests.

Apply the stages according to the actual project.


---

## 10. Veben Phase-Based Design & Development

For the Veben project, development must follow a phase-by-phase approach.

Before implementing a new phase:

1. Understand the requirements of the phase.
2. Identify the screens and functionality required for that phase.
3. Establish the visual design for those screens.
4. Review and confirm the design before implementation.
5. Implement the approved design.
6. Test the implementation.
7. Review the result.
8. Provide the completion report.
9. Clearly state any required User Task.
10. Wait for authorization or the next assigned phase before proceeding.

Do not fully design or implement every future phase before reaching that phase.

A rough overall product map may be maintained to understand the complete application, but detailed screen design should be performed for the current phase.

The standard Veben development cycle is:

**Understand Phase → Design → Approve → Implement → Test → Review → Report**

---

## 11. Veben Product Structure

The agent must maintain awareness of the two major sides of the Veben product:

**Draft Side**

* Defines and manages project intent.
* Includes Blueprint and Foundation-related work.

**Engine Side**

* Examines the implemented system.
* Includes As-Built analysis, Deviation detection, and Inspection.

The agent must understand how these sides connect rather than treating them as unrelated applications.

---

## 12. Phase Boundaries

The agent must work only within the currently authorized phase or task.

Completing one phase does not automatically authorize the next phase.

The agent must not:

* Begin implementing a later phase without authorization.
* Add future-phase functionality merely because it may be useful.
* Design detailed screens for future phases unless specifically requested.
* Treat unfinished future functionality as part of the current phase.

Future dependencies may be identified and reported, but implementation should remain within the current scope.
