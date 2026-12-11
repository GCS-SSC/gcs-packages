# GCS shared packages

These Bun workspaces contain the reusable packages extracted from GCS-SSC's Administration and Portal workspace at commit `0cb12ba`. The repository supports anonymous Git checkout. Extracted code retains its existing licensing terms. The forms vendor source retains its [MIT notice](forms/src/vendor/LICENSE) and [provenance](forms/src/source-provenance.json). The extraction grants no blanket license.

| Workspace | Owns |
| --- | --- |
| `api-errors` | JSON error contracts and client decoding. The `/h3` subpath is server-only. |
| `audit` | Request and transaction attribution, PostgreSQL adapters, and audit SQL. |
| `gcs-common-authorization` | Grant evaluation, GCS-SSC scope coverage, and Admin and Portal policy through `/portal`. Applications own identity and enforcement. |
| [`forms`](forms/README.md) | Vue form authoring and rendering, definitions, validation, and money utilities. |
| `record-ids` | Entity prefixes and Sqid formatting. |
| [`eslint-plugin`](eslint-plugin/README.md) | ESLint checks and the source comment inventory. |

Use Node.js 24 and Bun 1.3.13. From a standalone clone, run `bun install --frozen-lockfile` and `bun run test`. The app integration suite exercises the audit SQL and adapter against PostgreSQL.

Consumers can pin this repository as a submodule, add the package paths they need to their Bun workspaces, and declare those dependencies with `workspace:*`. The package manifests define package identities and exported subpaths. The consuming workspace owns its own lockfile.
