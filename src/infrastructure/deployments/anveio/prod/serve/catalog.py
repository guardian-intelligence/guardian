"""Public model discovery and a separate, unpublished OpenRouter provider feed."""

MODEL = "coset/qwen3-4b"
CONTEXT = 512
MAX_OUTPUT = 64
_CREATED = 1797033600  # Local alias introduced on 2026-12-12 UTC.


def models():
    """OpenAI-compatible GET /v1/models."""
    return {
        "object": "list",
        "data": [
            {"id": MODEL, "object": "model", "created": _CREATED, "owned_by": "coset"}
        ],
    }


def provider_models():
    """GET /models, using the closed ModelDocumentV2 schema.

    https://openrouter.ai/docs/assets/provider-monitor-schema-v2.openapi.json
    Only the weighted instance publishes the provider document.
    """
    limit = {"type": "integer", "min": 1, "max": MAX_OUTPUT, "unit": "token"}
    model = {
        "schema_version": "2.4",
        "id": MODEL,
        "name": "Coset Qwen3 4B Thinking 2507",
        "hugging_face_id": "Qwen/Qwen3-4B-Thinking-2507",
        "created": _CREATED,
        "description": (
            "Ashburn CPU research pilot. Greedy text only. Both regular and "
            "streaming responses include token usage."
        ),
        "is_ready": False,
        "datacenters": [{"country_code":"US","region":"Ashburn, VA"}],
        "is_free": True,
        "input_modalities": [{
            "type": "text",
            "supported_inputs": {
                "max_context_length": {"value": CONTEXT, "unit": "token"},
            },
            "pricing": [{"type": "prompt", "unit": "token", "cost_usd": "0"}],
        }],
        "output_modalities": [{
            "type": "text",
            "max_length": {"value": MAX_OUTPUT, "unit": "token"},
            "streaming": True,
            "supported_parameters": {
                "temperature": {"type": "range", "min": 0, "max": 0, "default": 0},
                "max_tokens": limit,
                "max_completion_tokens": limit.copy(),
            },
            "pricing": [{"type": "completion", "unit": "token", "cost_usd": "0"}],
        }],
    }
    return {"data": [model]}
