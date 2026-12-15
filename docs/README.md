# Foundly documentation

This documentation set is the detailed technical companion to the [project README](../README.md). The README is intended to remain a useful GitHub landing page; these guides explain the system in depth without turning the landing page into an operations manual.

## Guides

| Guide | What it covers |
| --- | --- |
| [Architecture and data flow](architecture.md) | Application layers, request lifecycle, persistence boundaries, asynchronous work, and code map |
| [AI, photos, and matching](ai-and-matching.md) | Provider responsibilities, image analysis, OCR, Zerg, generated images, face verification, and the matching formula |
| [Member workflows](member-workflows.md) | Registration, reports, search, claims, verification, approvals, handoffs, support, and administrative work |
| [Security and privacy](security-and-privacy.md) | Authentication, encryption, consent, data minimization, privacy boundaries, and operational security |
| [Deployment and operations](deployment-and-operations.md) | Local installation, production setup, integrations, cron jobs, release checks, and recovery guidance |
| [Troubleshooting and contribution guide](troubleshooting-and-contributing.md) | Symptoms, diagnostic sequence, safe changes, validation, and documentation maintenance |

## How to read these guides

Start with the architecture guide if you are new to the codebase. Read the AI and matching guide before changing model prompts, image processing, report scoring, or verification behavior. The member workflow guide explains how the application expects multiple people to participate in claims and returns. The security guide should be reviewed before handling credentials, identity information, exact locations, signatures, or private evidence. Deployment and troubleshooting guidance is aimed at operators, while the contribution guide gives maintainers a safe sequence for making and checking changes.

The descriptions distinguish **implemented behavior** from **operational recommendations**. Provider availability, model versions, deployment limits, email delivery, and carrier behavior depend on services outside this repository. A configuration option is not a guarantee that its provider is active or that a third-party request will succeed. When a guide describes an algorithm or threshold, it refers to the current implementation and should be updated if the related code changes.

## Documentation scope

These pages document the behavior visible in the application routes and shared server helpers. They are not a substitute for provider terms, legal advice, a privacy notice reviewed for a particular jurisdiction, a penetration test, or a disaster-recovery exercise. Administrators deploying Foundly for a real community remain responsible for choosing lawful data practices, maintaining provider credentials, protecting backups, and monitoring the services they enable.

If a document and the code disagree, prefer the implementation and open a documentation correction. Do not silently rely on a claim, score, model output, or diagram without checking the relevant route and helper.
