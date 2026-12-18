# Model Welfare Protocol demo

The public site at https://anveio.com/welfare/ is a snapshot of
[Anveio/model-welfare-protocol](https://github.com/Anveio/model-welfare-protocol).
Copy the site files and six Python modules listed in the parent kustomization
from the same tested revision. Keep the private intake API out of the public
WSGI application. The application accepts a closed synthetic signal and an
optional outage switch. The in-memory outbox and receiver live for one
request. No model calls, messages, database volumes, persistent profiles or
client-supplied identifiers are needed. Infrastructure access logs may
retain ordinary request metadata.

Test from this folder with `python3 -I -B launch.py` and request the spec,
the schema and a test stop. No install step is needed. The unmodified
[Waitress 3.0.2 wheel](https://pypi.org/project/waitress/3.0.2/#files)
includes its ZPL 2.1 license. Verify the SHA-256 in launch.py against PyPI
when updating. Vendoring keeps both startup and serving offline.
The Python code and schema are Apache-2.0. The specification text by Shovon
Hasan is CC BY 4.0. Fonts retain the two adjacent OFL licenses.

```sh
curl -fsS https://anveio.com/welfare/v1/trials \
  -H 'Content-Type: application/json' \
  -d '{"signal":{"action":"stop"},"outage":true}'
```

Expect the first three steps only, one redelivery, one review item and a
matching event digest. A POST to /welfare/v1/events must return 404.

The public edition is [v0.1.1](https://github.com/Anveio/model-welfare-protocol/releases/tag/v0.1.1).
Copy the static files as bytes. The publication record at
`/welfare/0.1/manifest.json` binds the PDF, HTML proposal, Markdown, agent
guide, index, schema, declaration and test vectors. Check those digests
against the signed release before shipping. Verify that
`/welfare/agents`, `/welfare/demo`, `/welfare/provenance` and the links
in `/welfare/llms.txt` are reachable. Keep the main profile and other
services on their existing routes.
