# GCS shared packages

These Bun workspaces contain the reusable packages extracted from GCS-SSC's Administration and Portal workspace at commit `0cb12ba`. The repository supports anonymous Git checkout. Extracted code retains its existing licensing terms. The forms vendor source retains its [MIT notice](portal-portail-forms/src/vendor/LICENSE) and [provenance](portal-portail-forms/src/source-provenance.json). The extraction grants no blanket license.

| Workspace | Owns |
| --- | --- |
| `gcs-common-api-errors` | JSON error contracts and client decoding. The `/h3` subpath is server-only. |
| `gcs-common-audit` | Request and transaction attribution, PostgreSQL adapters, and audit SQL. |
| `gcs-common-authorization` | Grant matching, scope coverage, and policy evaluation. Applications define their roles and rules and own identity and enforcement. |
| [`portal-portail-forms`](portal-portail-forms/README.md) | TypeScript form definitions, builder operations, branching, validation, JSON and money utilities. |
| `portal-portail-record-ids` | Entity prefixes and Sqid formatting. |
| [`gcs-common-lint`](gcs-common-lint/README.md) | ESLint checks and the source comment inventory. |

Use Node.js 24 and Bun 1.3.13. In a standalone clone, run `git submodule update --init --recursive` to populate the required `gcs-ssc-extensions` workspace before running `bun install --frozen-lockfile` and `bun run test`. The app integration suite exercises the audit SQL and adapter against PostgreSQL.

Consumers can pin this repository as a submodule, add the package paths they need to their Bun workspaces, and declare those dependencies with `workspace:*`. The package manifests define package identities and exported subpaths. The consuming workspace owns its own lockfile.
