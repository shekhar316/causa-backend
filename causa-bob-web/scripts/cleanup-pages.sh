#!/usr/bin/env bash
# Remove the preview of a deleted branch from gh-pages.
# Usage: cleanup-pages.sh <branch-name>
set -euo pipefail

BRANCH="${1:?usage: cleanup-pages.sh <branch-name>}"
PAGES_BRANCH="${PAGES_BRANCH:-gh-pages}"
REMOTE="${REMOTE:-origin}"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SLUG="$("$HERE/slugify.sh" "$BRANCH")"
[ -n "$SLUG" ] && [ "$BRANCH" != "main" ] && [ "$BRANCH" != "master" ] || { echo "nothing to clean for '$BRANCH'"; exit 0; }

git ls-remote --exit-code --heads "$REMOTE" "$PAGES_BRANCH" >/dev/null 2>&1 || { echo "no $PAGES_BRANCH branch yet"; exit 0; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

for attempt in 1 2 3 4 5 6; do
  rm -rf "$WORK/pages"
  git fetch --quiet --depth=1 "$REMOTE" "$PAGES_BRANCH"
  git worktree add --quiet --detach "$WORK/pages" FETCH_HEAD
  ( cd "$WORK/pages"
    [ -d "branch/$SLUG" ] || { echo "no preview for '$BRANCH'"; exit 0; }
    git config user.name "${GIT_USER_NAME:-github-actions[bot]}"
    git config user.email "${GIT_USER_EMAIL:-41898282+github-actions[bot]@users.noreply.github.com}"
    git rm -rq "branch/$SLUG"
    git commit --quiet -m "Remove preview for deleted branch $BRANCH"
    git push --quiet "$REMOTE" "HEAD:refs/heads/$PAGES_BRANCH" ) && { echo "Removed preview for '$BRANCH'."; exit 0; } || true
  git worktree remove --force "$WORK/pages" >/dev/null 2>&1 || true
  sleep $((RANDOM % 4 + attempt))
done
echo "error: could not remove preview for '$BRANCH'" >&2
exit 1
