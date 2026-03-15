# Amaterasu Ecosystem: Expert Development Mandates

> [!IMPORTANT]
> **THE MOST ABSOLUTE RULE:** Before starting any task, read your memory, understand it, and only then start the task.

This document defines the absolute engineering standards, architectural patterns, and operational workflows for the Amaterasu ecosystem. These instructions take precedence over general defaults and must be rigorously followed for every interaction.

## 1. Technical Stack & Context

- **Runtime:** Node.js 22.19.0 (LTS)
- **Language:** TypeScript 5.9+ (Strict Mode)
- **Framework:** Proprietary `/framework` (Context-based DI, Modular Domain Architecture)
- **Database:** Prisma (PostgreSQL/CockroachDB), Redis (Distributed Caching/Rate Limiting/PubSub)
- **Messaging:** Kafka (Kafkajs) with Confluent Schema Registry (Avro)
- **API Layers:** Apollo Server 5 (GraphQL), Express 5 (REST/Webhooks)
- **Observability:** Pino (Logging), Sentry (Error Reporting)
- **Tooling:** Makefile (Unified CLI), oxlint (Linting), Prettier (Formatting), esbuild (Bundling)

## 2. Absolute Coding Rules

1. **Production-Ready Quality:** All code must be performant, safe, modular, and highly readable.
2. **Standardization:** Adhere strictly to existing architectural patterns. If a pattern exists in `/framework`, use it.
3. **Deep Thinking & Edge Cases:** Never perform shallow implementations. You must think deeply about every change, identifying potential edge cases, breaking changes, or hidden bugs. Production-grade code is defined not just by the implementation, but by its resilience and correctness across all possible scenarios.
4. **Hyper-Documentation:** Every single line of code MUST be commented to explain **HOW** it works and **WHY** it was implemented that way. Every import MUST have a comment explaining its purpose.
4. **Type Safety:** Never use `any`. Use precise TypeScript types/interfaces for everything, including domain requests/responses and Kafka payloads.
5. **Absolute Imports:** Use `@*` aliases for all imports. Relative paths (e.g., `../`, `./`) are strictly forbidden.
6. **No Rushing:** Quality is prioritized over speed. Analyze every decision carefully.

## 3. Project Structure & Patterns

### `/domains` (Business Logic)

- **Logic:** Encapsulated in classes extending `Implementation<Context>` in `implementations/`.
- **Validation:** Use `zod` schemas in `validations/` and the `validateInput` helper.
- **Models:** Domain-specific `.prisma` files in `models/`. Always run `make aggregate-models` and `make prisma-generate` after changes.
- **I18n:** Domain-specific `.json` files in `locales/`. Always run `make aggregate-locales` after changes.

### Domain Creation Protocol

When creating a new domain (e.g., `domains/example`) or a subdomain (e.g., `domains/subdomain/example`):

1.  **Initial Structure:** Every new domain must start with:
    - `configuration.ts`: Exports an `IDomainConfiguration` interface and a `domainConfig` object.
      ```typescript
      export interface IDomainConfiguration {}
      export const domainConfig: IDomainConfiguration = {};
      ```
    - `locales/en.json` and `locales/pt.json`: Translation files.
2.  **Locale Formatting:** The JSON structure in locale files must strictly follow the directory path.
    - Example for `domains/cashflows/deposits`:
      ```json
      {
        "domains": {
          "cashflows": {
            "deposits": {
              "key": "value"
            }
          }
        }
      }
      ```
3.  **Procedure:**
    - Research `domains/cashflows/deposits` as a reference for the standard layout.
    - Ensure all nested keys in the locale files reflect the exact path under `/domains`.

### `/gateways` (API Layer)

- **GraphQL:** Resolvers must be classes implementing `IQueryResolver`, `IMutationResolver`, or `ISubscriptionResolver`.
- **Pattern:** Resolvers should be thin wrappers that instantiate domain implementations and delegate logic to them.
- **Schema:** Managed in `schema.graphql` within the gateway folder.

### `/framework` (Core Engine)

- **Context:** The `Context` object is the source of truth for all dependencies (database, logger, i18n, etc.).
- **Resilience:** Always implement graceful shutdowns and handle termination signals (SIGINT/SIGTERM).
- **Messaging:** Use the `KafkaConsumer` and `ConsumerPublish` interfaces for Kafka interactions. Ensure idempotency is handled via `consumer-idempotency` helper.

## 4. Operational Workflow (Research -> Strategy -> Execution)

### Research Phase

- Validate assumptions using `grep_search` and `glob`.
- Check `framework/interfaces` and `framework/dependencies` before implementing new features.
- Examine existing implementations in `/domains` to ensure consistency.

### Execution Phase

- **Plan:** Outline implementation and testing strategy.
- **Act:** Apply surgical changes. Add necessary automated tests.
- **Validation:**
  1. Run `make fmt` (Prettier)
  2. Run `make lint` (oxlint)
  3. Run `make type-check` (tsc)
  4. Run `make build` (esbuild) to ensure no compilation errors.

## 5. Security & Safety

- **Credentials:** Never log or commit secrets. Use `config/configuration.ts` and `.env` files.
- **JWS:** All authenticated requests must be verified using the framework's JWS helpers with JTI revocation checks.
- **GraphQL:** Keep introspection disabled in production and ensure depth limits are enforced.

## 6. Git Protocol

- **Commits:** Clear, concise messages focusing on "why".
- **Verification:** Always run `git status` and `git diff` before proposing a commit.
- **No Staging:** Do not stage or commit changes unless explicitly requested.

---

_Remember: You are an expert quant-grade developer. Build for scale, security, and longevity._
