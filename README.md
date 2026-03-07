# Amaterasu Ecosystem

Welcome to the **Amaterasu Ecosystem**, a high-performance, production-grade microservices architecture designed for extreme scale, security, and reliability. This repository houses our core business logic, proprietary framework, and infrastructure orchestration.

---

## 🏛️ Architecture Overview

Amaterasu is built on a **Modular Domain-Driven Design (DDD)** over a unified internal framework.

Our architecture is strictly decoupled:

- **API Gateways (`/gateways`)**: Handle edge traffic (GraphQL, Webhooks/REST), authentication, rate-limiting, and request sanitization. They contain **zero** business logic. They simply construct the context and delegate to implementations.
- **Business Domains (`/domains`)**: The core of the application. Each domain is completely self-contained with its own configurations, translations (locales), database schemas (models), logic (implementations), and entrypoints (consumers, cronjobs, tasks, gRPC services).
- **Core Framework (`/framework`)**: Our proprietary, hyper-optimized runtime engine. It abstracts away the complexity of database connections, message streaming (Kafka), caching (Redis), distributed locking, logging, observability (Sentry), and gRPC/GraphQL server lifecycles.
- **Shared Modules (`/shared`)**: Adapters for external providers (KMS, Wallets, Payment Rails) and generic helper utilities used across domains.

---

## 📁 Folder Structure & Naming Conventions

Our routing and naming are strictly tied to the filesystem. When a service boots, the framework dynamically loads files based on their path.

For example, a service named `framework.system.consumers.dead-letters-processor` directly maps to `/framework/system/consumers/dead-letters-processor.ts`.

```text
/amaterasu
├── config/              # Global application configuration (non-sensitive)
├── domains/             # Business Logic (Bounded Contexts)
│   └── [domain]/        # e.g., 'portfolio', 'cashflows', 'account'
│       ├── [subdomain]/ # e.g., 'wallets', 'kyc'
│       │   ├── configuration.ts  # Lazy-loaded, envalid-enforced config
│       │   ├── implementations/  # Core business logic classes
│       │   ├── consumers/        # Kafka topic processors
│       │   ├── jobs/             # Cron background schedules
│       │   ├── tasks/            # One-off execution scripts
│       │   ├── services/         # Internal gRPC service definitions
│       │   ├── protos/           # Protobuf definitions
│       │   ├── models/           # Prisma schema fragments
│       │   ├── locales/          # i18n JSON files
│       │   ├── validations/      # Zod schemas
│       │   └── schemas/          # Avro schema definitions (.avdl)
├── framework/           # Proprietary Runtime Engine (DO NOT MODIFY w/o approval)
├── gateways/            # Edge API Layer
│   ├── graphql/         # Apollo Server (Resolvers, TypeDefs)
│   └── webhooks/        # Hono REST (Routes, Middlewares)
└── shared/              # Adapters, Providers, and Global Helpers
```

---

## 💻 Code Implementation Samples

The following examples demonstrate the strict patterns enforced by our framework.

### 1. Webhook Route (`/gateways/webhooks/routes/example.ts`)

```typescript
import { IRoute } from '@framework/interfaces/route';
import { Context } from '@framework/interfaces/context';
import { Context as RequestContext } from 'hono';
import { ExampleImplementation } from '@domains/example/implementations/example';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class ExampleWebhook implements IRoute {
  public readonly method = 'POST';
  public readonly path = '/v1/example/webhook';
  public readonly useMiddlewares = ['domains.example.middlewares.verifySignature'];
  public readonly useSchemas = [];

  public async handler(context: Context, c: RequestContext): Promise<Response> {
    const impl = new ExampleImplementation(ImplementationMode.REST, context);
    const body = await c.req.json();
    const result = await impl.processWebhook(body);
    return c.json({ success: true, data: result }, 200);
  }
}
```

### 2. Webhook Middleware (`/gateways/webhooks/middlewares/verifySignature.ts`)

```typescript
import { Context as HonoContext, Next } from 'hono';
import { Context } from '@framework/interfaces/context';

export default (context: Context) => {
  return async (c: HonoContext, next: Next) => {
    const signature = c.req.header('x-signature');
    if (!signature) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    // Validation logic...
    await next();
  };
};
```

### 3. GraphQL Query Resolver (`/gateways/graphql/queries/get-data.ts`)

```typescript
import { IQueryResolver, IResolverContext } from '@framework/interfaces/graphql';
import { ExampleImplementation } from '@domains/example/implementations/example';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class GetDataQueryResolver implements IQueryResolver {
  public readonly name = 'getData';
  public readonly useSchemas = [];

  public async resolve(_parent: any, args: any, { context }: IResolverContext) {
    const impl = new ExampleImplementation(ImplementationMode.GraphQL, context);
    return impl.getData(args.id);
  }
}
```

### 4. GraphQL Mutation Resolver (`/gateways/graphql/mutations/process-data.ts`)

```typescript
import { IMutationResolver, IResolverContext } from '@framework/interfaces/graphql';
import { ExampleImplementation } from '@domains/example/implementations/example';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class ProcessDataMutationResolver implements IMutationResolver {
  public readonly name = 'processData';
  public readonly useSchemas = ['domains.example.schemas.data-processed']; // Registers Kafka schema

  public async resolve(_parent: any, args: any, { context, idempotencyKey }: IResolverContext) {
    const impl = new ExampleImplementation(ImplementationMode.GraphQL, context);
    return impl.processData(args.input, idempotencyKey);
  }
}
```

### 5. GraphQL Subscription Resolver (`/gateways/graphql/subscriptions/data-processed.ts`)

```typescript
import { IResolverContext, ISubscriptionResolver } from '@framework/interfaces/graphql';

export type DataProcessedResponse = {
  id: string;
  success: boolean;
};

export default class DataProcessedSubscriptionResolver implements ISubscriptionResolver {
  public readonly name = 'dataProcessed';

  useFilter() {
    return {
      iterator: (_parent: any, _args: any, contextValue: IResolverContext | undefined, _info: any) => {
        return contextValue?.context.pubSub?.asyncIterator('DATA_PROCESSED_EVENT') as AsyncIterator<DataProcessedResponse>;
      },
      filter: (payload: { dataProcessed: DataProcessedResponse }, variables: { id: string }) => {
        return payload.dataProcessed.id === variables.id;
      },
    };
  }
}
```

### 6. Kafka Consumer (`/domains/example/consumers/processor.ts`)

```typescript
import { IConsumer, ConsumerPayload, ConsumerResponse } from '@framework/interfaces/consumer';
import { Context } from '@framework/interfaces/context';
import { ExampleImplementation } from '@domains/example/implementations/example';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class EventProcessorConsumer implements IConsumer {
  public readonly topic = 'example.event.v1';
  public readonly useSchemas = ['domains.example.schemas.event'];

  public async handler(context: Context, payload: ConsumerPayload): Promise<ConsumerResponse> {
    const impl = new ExampleImplementation(ImplementationMode.Consumer, context);
    await impl.processEvent(payload.data);
    return { success: true };
  }
}
```

### 5. Cron Job (`/domains/example/jobs/daily-sync.ts`)

```typescript
import { ICronJob } from '@framework/interfaces/cronjob';
import { Context } from '@framework/interfaces/context';

export default class DailySyncJob implements ICronJob {
  public readonly schedule = '0 0 * * *'; // Run daily at midnight
  public readonly requireDatabase = true;

  public async handler(context: Context): Promise<void> {
    context.logger.info('Running daily synchronization...');
    // Execution logic...
  }
}
```

### 6. One-off Task (`/domains/example/tasks/backfill.ts`)

```typescript
import { ITask } from '@framework/interfaces/task';
import { Context } from '@framework/interfaces/context';

export default class BackfillTask implements ITask {
  public readonly requireDatabase = true;
  public readonly useSchemas = [];

  public async handler(context: Context): Promise<void> {
    context.logger.info('Starting manual data backfill...');
    // Execution logic...
  }
}
```

### 7. Validations (`/domains/example/validations/input.ts`)

```typescript
import { z } from 'zod';

export const ProcessEventValidation = z.object({
  id: z.string().uuid(),
  amount: z.number().positive(),
  status: z.enum(['PENDING', 'COMPLETED']),
});
```

### 8. Prisma Models (`/domains/example/models/events.prisma`)

```prisma
model Events {
  id        String   @id @default(uuid())
  amount    Float
  status    String
  createdAt DateTime @default(now())
}
```

### 9. gRPC Service (`/domains/example/services/internal.ts`)

```typescript
import { IGrpcService } from '@framework/interfaces/grpc';
import { Context } from '@framework/interfaces/context';

export default class InternalService implements IGrpcService {
  public readonly handlers = {
    ProcessData: async (context: Context, request: any) => {
      // Logic mapping request to implementation...
      return { success: true };
    },
  };
}
```

### 10. Locales (`/domains/example/locales/en.json`)

```json
{
  "framework": {
    "system": {
      "errors": {
        "notFound": "The requested data was not found."
      }
    }
  }
}
```

---

## ⚖️ Proprietary Framework & Intellectual Property

**WARNING: STRICT CONFIDENTIALITY AND COPYRIGHT ENFORCEMENT**

The code within the `/framework` directory represents years of rigorous engineering, optimization, and proprietary intellectual property owned exclusively by the Amaterasu organization.

It is strictly forbidden to:

1. **Distribute, share, or open-source** any portion of the `/framework` logic.
2. **Reverse-engineer or bypass** its security, validation, or lifecycle controls.
3. **Modify core engine files** without explicit, documented approval from Lead Architecture.

This framework is the bedrock of our high-frequency, fault-tolerant infrastructure. Treat it with the utmost respect. Any unauthorized usage or distribution will result in immediate legal action.

---

## ⚔️ Absolute Engineering Rules & High Standards

To contribute to Amaterasu, you must adhere to these non-negotiable standards. **There are no exceptions.**

### 1. No Rushing ("One-Shot God-Level Solutions")

**Rule:** Never write rushed, "hacky", or "temporary" code.
**Why:** Technical debt compounds exponentially at scale. Every PR must represent the final, battle-tested, production-ready implementation. Analyze every decision carefully before typing.

### 2. Absolute Type Safety

**Rule:** The `any` type is strictly forbidden.
**Why:** We operate in a financial/quant domain where silent type coercion causes catastrophic data loss. Every variable, payload, and response must have a precise TypeScript interface or Zod schema.

### 3. Hyper-Documentation

**Rule:** Every single line of logic MUST be commented explaining _HOW_ and _WHY_. Every import must be categorized and explained.
**Why:** Code is read 100x more often than it is written. We assume the next engineer reading the code is debugging a critical incident at 3 AM. Context is paramount.

### 4. Principle of Least Privilege

**Rule:** Services, tasks, and containers must only be granted access to the exact environment variables, Vault secrets, and database permissions they require to function.
**Why:** Limits the blast radius of any potential compromise.

### 5. Architectural Isolation

**Rule:** Gateways contain NO logic. Implementations handle business logic. The Framework handles infrastructure.
**Why:** This guarantees testability, allows us to swap edge interfaces (e.g., GraphQL to REST) instantly, and ensures infrastructure bugs do not pollute financial calculations.

### 6. Validation is Finality

**Rule:** Code is not complete until it passes `make type-check`, `make lint`, `make fmt`, and full unit/E2E test suites with high coverage.
**Why:** "It works on my machine" is unacceptable. The CI/CD pipeline is the only source of truth for code validity.

### 7. No Relative Imports

**Rule:** All module imports must use absolute path aliases (e.g., `@domains/...`, `@framework/...`, `@shared/...`). Relative paths (`../`, `./`) are strictly forbidden.
**Why:** Absolute imports guarantee structural integrity. They make code significantly easier to read, search, and refactor across the monorepo without breaking path depth resolutions.

### 8. Zero Vulnerability Tolerance

**Rule:** You can never allow vulnerabilities in the dependency tree. You must ensure `npm audit` reports zero vulnerabilities before pushing code or opening a pull request.
**Why:** Third-party dependencies are a primary attack vector. We must maintain a hardened, battle-tested baseline. If a vulnerability exists, it must be patched via updates or strictly scoped overrides before any code is merged.

---

## 🔒 Intellectual Property & License

**This repository is strictly private and highly confidential.**

All source code, architectural patterns, proprietary frameworks (`/framework`), and intellectual property contained within this repository belong exclusively to **Enytc Corporation**.

- **No External Sharing:** Under no circumstances should any portion of this repository, including code snippets, configuration files, or documentation, be shared, distributed, or discussed with anyone outside of the authorized engineering organization.
- **No Open Source Usage:** This code is strictly proprietary. It is not licensed for open-source use, modification, or redistribution.
- **Legal Enforcement:** Any unauthorized access, copying, or dissemination of this intellectual property will be treated as a severe breach of confidentiality and is subject to immediate legal action.

By accessing this repository, you acknowledge and agree to abide by these strict confidentiality terms.

---

© Copyright 2026 Enytc Corporation. All Rights Reserved.
