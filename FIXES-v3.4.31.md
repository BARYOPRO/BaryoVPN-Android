# BaryoVPN 3.4.31 Fix Notes

This historical note records the subscription import and layout fixes. It is retained for engineering history; the current release is documented in the main README and release notes.

## Subscription QR scanning
The Add subscription screen accepts subscription URLs from QR codes and validates HTTP/HTTPS input before placing it in the form. The Import server scanner no longer stores a subscription URL as a manual proxy profile; it directs the user to Add subscription instead.

## Duplicate and empty subscriptions
Subscription creation validates the fetched payload before writing metadata or profiles. HTTP errors, invalid payloads and the 15-second timeout therefore do not create empty tabs or profiles. Concurrent requests for the same normalized URL are coalesced, and partial writes are rolled back after storage or scheduling failures.

## Layout corrections
Settings and subscription forms were adjusted for narrow displays and long text. Rows and cards can shrink, controls remain separated from labels, and multi-column options wrap safely.

## Historical validation
The original change was checked with TypeScript validation, tests and lint.
