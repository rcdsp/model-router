# Local model-router proxy

Incremental OpenAI-compatible loopback adapter for GUI clients such as T3 Code.

## Current scope

- `POST /v1/chat/completions`
- `GET /v1/models`
- `GET /healthz`
- `GET /router/status`
- configurable provider base URLs and API keys
- fail-open forwarding when routing is disabled or fails
- streaming responses are passed through unchanged
- non-streaming and final streaming usage events are recorded when a ledger is supplied
- upstream 429 responses record model cooldowns when a ledger is supplied
- malformed requests and upstream transport failures return OpenAI-shaped errors
- routed-provider transport failures retry the originally requested model once
- optional bearer-token authentication protects non-health endpoints
- non-loopback binding requires a bearer token; server shutdown is idempotent

## Example

```ts
import { createProxyServer } from "./src/index.ts";

createProxyServer({
  providers: {
    openrouter: {
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY,
    },
  },
  availableModels: [
    {
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      fullId: "openrouter/openai/gpt-4o-mini",
      isFree: false,
    },
  ],
});
```

The proxy is not yet a production gateway. Provider catalog synchronization and a real upstream smoke test remain before declaring standalone v1 complete. Run its focused suite with `bun run test:proxy`; the root test command intentionally excludes this adapter.
