# Subscription Import and Refresh Report

**Status:** Completed and validated
**Date:** 2026-09-24

## Result
Import and refresh now handle subscriptions containing multiple profiles without allowing one malformed entry to invalidate valid entries. URI profiles, Xray JSON outbounds, and Clash/Mihomo YAML proxies are evaluated independently. Valid profiles are saved when at least one exists; an entirely invalid payload does not create a new subscription and does not replace the previous refresh snapshot.

Import success does not mean connectivity success. New profiles are marked `Imported · Not tested` until the user runs Test server or Ping all.

## Implemented behavior
The parser returns structured counts including `importedCount`, `skippedCount`, `duplicateCount`, `unsupportedCount`, `invalidCount`, `totalCount`, and `skippedReasons`. Skip reasons include unsupported protocol, invalid URI, missing host, invalid port, missing UUID/password, invalid JSON/YAML, duplicate profile, and profile limit exceeded.

Manual import and refresh surfaces show the counts and expandable skip reasons. Refresh parses the payload before replacement, stores secure payloads before committing metadata, rolls back staged secrets on failure, and preserves the previous profiles for empty, invalid, timed-out or HTTP-error responses.

## Regression scenarios
The regression fixtures cover six supported URI protocols, invalid UUID/password data, unsupported schemes, duplicate profiles and malformed payloads. Fixture counts are not claims about any particular provider.
