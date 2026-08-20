# Rule authoring

Rules must emit the shared `Finding` model and separate impact (`severity`) from evidence strength (`confidence`). A string or API occurrence alone is normally `Potential`. `Likely` requires contextual evidence; `Confirmed` requires a direct browser observation such as a duplicate DOM ID or failed HTTP response.

Every finding needs actionable evidence, why the issue matters, and a concrete recommendation. Evidence must be bounded and redacted. Never store request/response bodies, secrets, full DOM snapshots, or a cookie value.

A rule that can match many elements on one page must go through the DOM analyzer's collector (`collector.add(ruleId, build)`) instead of pushing findings directly. The collector builds at most `maxFindingsPerRule` individual findings per rule and appends a single `Info` summary finding carrying `evidence.metadata.totalOccurrences` for the remainder. This keeps the finding list readable, keeps the runtime message under the validator's 5,000-finding limit, and avoids building expensive evidence snippets for elements that would never be shown.

Register typed rules with `RuleEngine<T>`. The engine rejects duplicate IDs and isolates thrown analyzer errors. Rule IDs are stable dotted identifiers because they participate in finding fingerprints and future suppression compatibility.
