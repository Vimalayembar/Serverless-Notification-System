# Serverless Notification System

![Node.js](https://img.shields.io/badge/Node.js-22.x-brightgreen?logo=node.js)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-blue?logo=typescript)
![AWS SAM](https://img.shields.io/badge/IaC-AWS%20SAM-orange?logo=amazon-aws)
![Lambda](https://img.shields.io/badge/Compute-AWS%20Lambda-orange?logo=aws-lambda)
![DynamoDB](https://img.shields.io/badge/Database-DynamoDB-blue?logo=amazon-dynamodb)
![Cognito](https://img.shields.io/badge/Auth-Amazon%20Cognito-orange?logo=amazon-aws)
![SQS](https://img.shields.io/badge/Queue-AWS%20SQS-orange?logo=amazon-aws)
![SNS](https://img.shields.io/badge/Notify-AWS%20SNS-orange?logo=amazon-aws)
![CI/CD](https://img.shields.io/badge/CI%2FCD-GitHub%20Actions-black?logo=github-actions)
![License](https://img.shields.io/badge/License-MIT-green)
![Visitors](https://visitor-badge.laobi.icu/badge?page_id=syedarifiqbal.serverless-notification-system)

A scalable, event-driven notification platform built on AWS serverless infrastructure. Designed around async decoupling, durable message delivery, and per-user data isolation — patterns commonly found in high-throughput production systems.

---

## Architecture Diagram

![Architecture Diagram](docs/architecture.jpg)

---

## System Design

### Core Design Decisions

**Why SQS between Producer and Consumer?**
Decoupling the API layer from the processing layer via a queue means the API always responds fast regardless of downstream load. If SNS is slow or the consumer is throttled, messages queue up safely rather than failing the user's request. This is the foundation of resilient async systems.

**Why DynamoDB with `userId` as partition key?**
Partitioning by `userId` ensures all queries are targeted — no table scans, O(1) lookup per user. Sort key `messageId` (UUID) gives natural uniqueness per notification. This schema scales horizontally without any re-architecture.

**Why a Dead Letter Queue?**
Failed messages (malformed body, SNS timeout, DynamoDB write failure) are retried up to 3 times automatically by SQS. On the 3rd failure, the message is moved to the DLQ for inspection rather than silently dropped. In production, a CloudWatch alarm on DLQ depth would page on-call.

**Why AWS SAM for infrastructure?**
All resources — Lambdas, API Gateway, SQS, SNS, DynamoDB, IAM roles — are defined in a single `template.yaml`. No manual console configuration. Any engineer can clone the repo and deploy a full environment with `sam build && sam deploy`. This is table stakes for production systems.

**Why esbuild over tsc?**
esbuild bundles each Lambda into a single JS file with all dependencies inlined. Smaller bundle = faster cold starts. AWS Lambda charges per GB-second — smaller, faster functions cost less and perform better under traffic spikes.

---

## Architecture

```
Client (Postman / Frontend)
          ↓
    Cognito (Auth)
          ↓
      JWT Token
          ↓
  API Gateway (JWT Authorizer)
          ↓
  ┌────────────────────┐
  │  Lambda: Producer  │
  └────────────────────┘
        ↓         ↓
   SQS Queue   DynamoDB
   (message)   (status: PENDING)
      ↓
  Dead Letter Queue
  (failed messages)
      ↓
  ┌────────────────────┐
  │  Lambda: Consumer  │
  └────────────────────┘
        ↓         ↓
    SNS Topic   DynamoDB
    (publish)   (status: DELIVERED)
        ↓
  Email Subscriber

+ Lambda: Get Notifications → DynamoDB (query by userId)

All logs → CloudWatch
```

---

## AWS Services

| Service | Role in System |
|---------|---------------|
| API Gateway (HTTP API) | Edge layer — routes, throttles, and authenticates requests |
| Lambda (x3) | Stateless compute — producer, consumer, query |
| SQS Standard Queue | Async buffer — decouples API response from notification delivery |
| SQS Dead Letter Queue | Failure isolation — catches unprocessable messages after 3 retries |
| SNS | Fan-out delivery — extensible to email, SMS, push, webhooks |
| DynamoDB | Per-user notification store — partition key design for horizontal scale |
| Cognito User Pool | Auth layer — issues and validates JWTs, no custom auth server needed |
| CloudWatch | Observability — structured logs from all Lambda executions |
| AWS SAM | IaC — entire stack defined in `template.yaml`, deployed in one command |
| GitHub Actions | CI/CD — auto build and deploy to AWS on every push to `main` |

---

## API Reference

### `POST /notify`
Submit a notification request. Message is queued asynchronously — the API returns immediately without waiting for delivery.

**Headers:**
```
Content-Type: application/json
Authorization: Bearer <cognito-jwt-token>
```

**Body:**
```json
{
  "message": "Your order has been confirmed",
  "email": "user@example.com"
}
```

**Response `200`:**
```json
{
  "success": true,
  "messageId": "1ec1f081-4a6a-40d4-b0a1-abc123"
}
```

**Error responses:**
- `400` — missing or invalid request body
- `401` — missing or expired JWT token

---

### `GET /notifications`
Retrieve notification history for the authenticated user. Results are scoped to the caller's identity — users cannot access each other's records.

**Headers:**
```
Authorization: Bearer <cognito-jwt-token>
```

**Response `200`:**
```json
{
  "notifications": [
    {
      "userId": "cognito-sub-uuid",
      "messageId": "1ec1f081-4a6a-40d4-b0a1-abc123",
      "email": "user@example.com",
      "message": "Your order has been confirmed",
      "status": "DELIVERED",
      "createdAt": "2026-04-04T10:00:00.000Z",
      "updatedAt": "2026-04-04T10:00:03.000Z"
    }
  ]
}
```

---

## Notification Lifecycle

![Notification Workflow](docs/notification-workflow.jpg)

```
POST /notify received
      ↓
Producer Lambda validates request
      ↓
DynamoDB ← write { status: PENDING }
      ↓
SQS ← enqueue message
      ↓                          (API returns 200 here — async from this point)
Consumer Lambda triggered by SQS
      ↓
SNS.publish() → email delivered
      ↓
DynamoDB ← update { status: DELIVERED }
```

If Consumer Lambda throws at any point, SQS retries the message up to 3 times before routing to the DLQ. The DynamoDB record remains `PENDING` — a signal that delivery failed, queryable for alerting or retry logic.

---

## Project Structure

```
serverless-notification-system/
│
├── producer/
│   └── handler.ts              # API entry point — validates, queues, logs PENDING
│
├── consumer/
│   └── handler.ts              # SQS worker — publishes via SNS, updates to DELIVERED
│
├── get-notifications/
│   └── handler.ts              # Query handler — returns caller's notification history
│
├── shared/
│   └── types/
│       └── notification.ts     # Shared TypeScript interfaces across all Lambdas
│
├── events/
│   └── test-event.json         # Local SQS event fixture for Lambda testing
│
├── template.yaml               # SAM template — full infrastructure definition
├── tsconfig.json               # TypeScript strict mode config
└── package.json                # Dependencies + esbuild scripts
```

---

## Tech Stack

| Layer | Choice | Rationale |
|-------|--------|-----------|
| Language | TypeScript (strict) | Eliminates runtime type errors, improves maintainability |
| Runtime | Node.js 22.x | Latest Lambda LTS — native `crypto`, ES2020 support |
| Bundler | esbuild | ~100x faster than tsc, single-file output minimizes cold starts |
| IaC | AWS SAM | CloudFormation superset with Lambda-specific abstractions |
| AWS SDK | v3 (`@aws-sdk/*`) | Modular imports — only ship what you use |
| Database | DynamoDB (on-demand) | Zero ops, scales to zero, pay-per-request |
| Auth | Amazon Cognito | Managed JWT issuance and validation — no auth server to operate |
| CI/CD | GitHub Actions | Auto deploy on push to `main` — no manual deploys needed |

---

## DynamoDB Schema

**Table:** `notifications`
**Billing:** PAY_PER_REQUEST (on-demand)

| Attribute | Type | Key | Description |
|-----------|------|-----|-------------|
| `userId` | String | PK | Cognito `sub` — stable user identifier from JWT |
| `messageId` | String | SK | UUID v4 — unique per notification |
| `email` | String | — | Delivery target |
| `message` | String | — | Notification content |
| `status` | Enum | — | `PENDING` \| `DELIVERED` \| `FAILED` |
| `createdAt` | String | — | ISO 8601 timestamp |
| `updatedAt` | String | — | ISO 8601 timestamp of last state transition |

---

## Local Development

**Prerequisites:**
- Node.js 22+
- AWS CLI (`brew install awscli` + `aws configure`)
- AWS SAM CLI (`brew install aws-sam-cli`)
- esbuild (`npm install -g esbuild`)

```bash
# Install dependencies
npm install

# Build all Lambdas
npm run build

# Build and deploy to AWS
sam build && sam deploy
```

---

## CI/CD

![CI/CD Pipeline](docs/cicd-pipeline.jpg)

Every push to `main` automatically triggers the GitHub Actions pipeline:

```
git push origin main
      ↓
GitHub Actions
      ↓
npm ci → sam build → sam deploy
      ↓
AWS Lambda updated
```

AWS credentials are stored as GitHub repository secrets (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`). No credentials are stored in the codebase.

---

## Failure Handling

| Failure Scenario | Behaviour |
|-----------------|-----------|
| Invalid request body | `400` returned before touching queue or DB |
| Missing/expired JWT | `401` rejected at API Gateway — Lambda never invoked |
| Consumer throws | SQS retries up to 3 times automatically |
| 3 consecutive failures | Message routed to DLQ, record stays `PENDING` |
| DLQ depth spike | CloudWatch alarm (recommended) — signals systemic issue |

---

## Cost Estimate

All services used are pay-per-use — zero cost at zero traffic.

| Service | Free Tier | Cost at 100K requests/month |
|---------|-----------|----------------------------|
| Lambda | 1M requests free | ~$0.00 |
| API Gateway | 1M requests free | ~$0.10 |
| SQS | 1M requests free | ~$0.00 |
| SNS | 1M publishes free | ~$0.00 |
| DynamoDB | 25GB + 200M requests free | ~$0.00 |
| Cognito | 50K MAU free | ~$0.00 |
| **Total** | | **~$0.10/month** |

> At 1M requests/month estimated cost is under $2. The system scales to millions of notifications without any infrastructure changes.

---

## Contributing

1. Clone the repo
2. Install dependencies: `npm install`
3. Configure AWS credentials: `aws configure`
4. Deploy your own stack: `sam build && sam deploy --guided`
5. To add a new Lambda — create a new folder, add a `handler.ts`, register it in `template.yaml`

---

## Author

**Arif Iqbal** — Software Engineer

---

> Infrastructure fully defined as code via AWS SAM.
> Designed for operational simplicity: stateless compute, managed services, zero servers to provision or maintain.
