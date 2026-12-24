# Security policy

Version 0.1 accepts local UTF-8 CSV and declarative configuration. It does not execute formulas, custom validators or network/database actions. Resource limits and metadata-only diagnostics are part of its contract; do not disable them to accept an oversized file.

Do not put sensitive CSV content, credentials or exploit details in a public issue. Use the repository's private vulnerability reporting feature when enabled. If it is unavailable, request a private contact channel in a minimal public issue without affected data or technical exploitation details.

For ordinary behavior bugs, provide a minimal synthetic CSV/config and the exact package/runtime version. There is no guaranteed response time or external security certification. A passing test suite is evidence for its tested cases, not a general security guarantee.
