---
name: redbelt-integrations
description: Provider-independent integration ports for payment gateways, WhatsApp, email and a future accounting system. Use when adding a provider adapter, webhook endpoint, outbound message, template, or external sync.
---

# Red Belt integrations

## Ports (interfaces in `apps/api/src/integrations/<port>`)

- `PaymentGateway`: createIntent, getStatus, refund, verifyWebhook, parseWebhook.
- `MessageChannel` (WhatsApp, email, SMS): send(templateKey, locale, recipient, vars) → providerMessageId.
- `AccountingExport`: exportJournals(period) → file/API push. No provider dependency in core finance.

Each port has a `sandbox`/`fake` adapter used in tests and dev. **Fakes must be labelled as fakes in the UI
and docs — never presented as working integrations.**

## Payments

- Payment is `pending` until a **verified webhook** (signature + timestamp tolerance + replay protection)
  or a server-to-server status check confirms it. Browser redirect only shows "processing".
- Store raw webhook payloads (`webhook_events`, unique on provider event id) before processing; process
  asynchronously with retries; idempotent.
- Daily reconciliation job compares provider settlement report with ledger.

## Messaging

- WhatsApp only via the official WhatsApp Business Platform (Cloud API or approved BSP) with pre-approved
  templates. No unofficial automation.
- Respect opt-in/opt-out per guardian and channel; log every send (`notification_log`).
- Never send real customer messages without owner approval; dev/staging use allow-listed test numbers.

## Secrets

Provider keys only in the secrets manager / env, per environment. Never in code, logs or the frontend.
