# Security Policy

The Amaterasu Ecosystem takes security, data integrity, and architectural resilience as its highest priorities. Operating in a domain handling custodial wallets, financial ledgers, and KYC data, we enforce rigorous, quant-grade security standards across our entire stack.

## Supported Versions

Amaterasu is a continuously deployed, high-frequency microservices ecosystem. We maintain a strict "forward-only" support model. Security patches are applied immediately to the `main` branch and deployed continuously.

| Version / Branch    | Status             | Description                                                                                                            |
| ------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **`main` (Latest)** | :white_check_mark: | Fully supported. All security patches, dependency audits, and infrastructure hardening are applied here.               |
| **`develop`**       | :warning:          | Active development. May contain experimental features or unpatched dependencies undergoing review. Not for production. |
| **Historical Tags** | :x:                | We do not backport security fixes to older tags. All production clusters must run the latest validated `main` release. |

### Core Infrastructure Support

We strictly align our support with the LTS (Long Term Support) lifecycle of our core infrastructure.

- **Runtime:** Node.js v22.19.0 (LTS)
- **Database:** Prisma ORM v6.x
- **Secrets:** Infisical (Managed Service)

---

## Reporting an Internal Vulnerability

Security is a collective responsibility for all engineers on the Amaterasu team. If you discover a vulnerability during development, code review, or through automated scanning, it must be treated as a **Critical** incident.

### 1. How to Report

Do **not** leave comments in public GitHub Discussions or open Slack channels that explicitly detail how to exploit the vulnerability, as this unnecessarily widens the internal attack surface before a patch is ready.

Instead, report the vulnerability directly to the Lead Architect via a secure direct message on Slack:
👉 **DM `@chrisenytc` on Slack**

**Please include the following in your report:**

- A detailed description of the vulnerability and its potential impact on our infrastructure or user data.
- The specific component affected (e.g., `gateways/graphql`, `domains/portfolio/wallets`, `framework/helpers/jws.ts`).
- Steps to reproduce the vulnerability (scripts, PoC code, or HTTP requests).
- Any potential mitigations or architectural fixes you suggest.

### 2. What to Expect (Internal SLA)

- **Triage:** The Lead Architect will triage the report immediately (within 24 hours).
- **Tracking:** A secure, restricted-access internal document or private Slack thread will be created to track the resolution.
- **Resolution:** A hotfix branch will be created. You may be asked to assist in writing a regression test that proves the vulnerability existed and is now patched.
- **Deployment:** The patch will bypass standard feature sprint cycles and be pushed directly to `main` for immediate deployment.

---

## Internal Security Posture Reminder

To understand our threat model and why certain PRs might be rejected, please review the absolute rules governing this repository (detailed in `README.md`):

1.  **Zero Vulnerability Tolerance:** Our CI/CD pipeline enforces a strict zero-tolerance policy. Code cannot be merged or deployed if `npm audit` flags any vulnerabilities. You are responsible for patching dependencies on your branches.
2.  **Cryptographic Isolation:** JWS signing keys and external provider secrets (e.g., Magic, Bridge) are strictly isolated using Infisical's environment and project scoping. Services are only provisioned with Infisical Machine Identity credentials that grant access to the exact subset of secrets required for their specific domain. Do not attempt to bypass these restrictions.
3.  **Principle of Least Privilege:** Production containers execute as unprivileged users (`node`), use hardened base images (`bookworm-slim`), and mount only the specific secrets required.
4.  **No Any Types:** Absolute type safety is enforced across the codebase to prevent silent coercion and prototype pollution attacks.
