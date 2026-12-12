# Releases

Keep the package version unchanged in development commits. A request to commit and push does not authorize a release.

When asked to publish, follow [Releasing a version](./README.md#releasing-a-version). Use `bun run release` with the requested bump or version so the tag points to a dedicated `chore: release vX.Y.Z` commit. Never move a published tag.
