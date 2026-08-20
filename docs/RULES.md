# Rule authoring

Rules must emit the shared `Finding` model and separate impact (`severity`) from evidence strength (`confidence`). A string or API occurrence alone is normally `Potential`. `Likely` requires contextual evidence; `Confirmed` requires a direct browser observation such as a duplicate DOM ID or failed HTTP response.

Every finding needs actionable evidence, why the issue matters, and a concrete recommendation. Evidence must be bounded and redacted. Never store request/response bodies, secrets, full DOM snapshots, or a cookie value.

Register typed rules with `RuleEngine<T>`. The engine rejects duplicate IDs and isolates thrown analyzer errors. Rule IDs are stable dotted identifiers because they participate in finding fingerprints and future suppression compatibility.
