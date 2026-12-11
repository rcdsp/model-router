# Local model-router proxy

Minimal OpenAI-compatible loopback adapter for GUI clients such as T3 Code.

## Current scope

- `POST /v1/chat/completions`
- `GET /v1/models`
- `GET /healthz`
- `GET /router/status`
- configurable provider base URLs and API keys
- fail-open forwarding when routing is disabled or fails
- streaming responses are passed through unchanged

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

The proxy is an adapter scaffold, not yet a production gateway. Authentication policy, provider catalog synchronization, usage extraction for streamed responses, and graceful shutdown are still required before exposing it beyond loopback.
