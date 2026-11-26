#!/usr/bin/env bash
# Publish causa-bob-web/dist to the gh-pages branch, independently per source branch.
#
#   main / master  -> <site root>               (keeps branch/ untouched)
#   any other      -> <site root>/branch/<slug>/ (touches nothing else)
#
# Safe under concurrency: several branches can publish at the same time. Each run
# commits only its own folder and retries with fetch + rebase if the push races.
#
# Usage:  deploy-pages.sh <branch-name>
# Env:    DIST_DIR (default: dist)   PAGES_BRANCH (default: gh-pages)   REMOTE (default: origin)
#         GIT_USER_NAME / GIT_USER_EMAIL   COMMIT_MESSAGE
set -euo pipefail

BRANCH="${1:?usage: deploy-pages.sh <branch-name>}"
DIST_DIR="$(cd "${DIST_DIR:-dist}" && pwd)"
PAGES_BRANCH="${PAGES_BRANCH:-gh-pages}"
REMOTE="${REMOTE:-origin}"
USER_NAME="${GIT_USER_NAME:-github-actions[bot]}"
USER_EMAIL="${GIT_USER_EMAIL:-41898282+github-actions[bot]@users.noreply.github.com}"

[ -f "$DIST_DIR/index.html" ] || { echo "error: $DIST_DIR/index.html not found. Run the build first." >&2; exit 1; }
[ "$BRANCH" != "$PAGES_BRANCH" ] || { echo "refusing to publish the $PAGES_BRANCH branch to itself" >&2; exit 1; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SLUG="$("$HERE/slugify.sh" "$BRANCH")"
[ -n "$SLUG" ] || { echo "error: branch name '$BRANCH' produces an empty slug" >&2; exit 1; }

if [ "$BRANCH" = "main" ] || [ "$BRANCH" = "master" ]; then TARGET=""; else TARGET="branch/$SLUG"; fi

WORK="$(mktemp -d)"
cleanup() { rm -rf "$WORK"; git worktree prune >/dev/null 2>&1 || true; git branch -D "$TMP_BRANCH" >/dev/null 2>&1 || true; }
TMP_BRANCH="pages-publish-$$"
trap cleanup EXIT

git config --global --add safe.directory "$(git rev-parse --show-toplevel)" >/dev/null 2>&1 || true

attempt=1
max=6
while :; do
  rm -rf "$WORK/pages"
  if git ls-remote --exit-code --heads "$REMOTE" "$PAGES_BRANCH" >/dev/null 2>&1; then
    git fetch --quiet --depth=1 "$REMOTE" "$PAGES_BRANCH"
    git worktree add --quiet --detach "$WORK/pages" FETCH_HEAD
  else
    # First ever publish: start an orphan branch with no history.
    git worktree add --quiet --detach "$WORK/pages" HEAD
    ( cd "$WORK/pages" && git checkout --quiet --orphan "$TMP_BRANCH" && git rm -rfq . && git clean -fdq )
  fi

  cd "$WORK/pages"
  git config user.name "$USER_NAME"
  git config user.email "$USER_EMAIL"

  if [ -z "$TARGET" ]; then
    # Replace the site root but never touch other branches' previews.
    find . -mindepth 1 -maxdepth 1 ! -name .git ! -name branch -exec rm -rf {} +
    cp -R "$DIST_DIR"/. .
  else
    rm -rf "$TARGET"
    mkdir -p "$TARGET"
    cp -R "$DIST_DIR"/. "$TARGET"/
  fi
  touch .nojekyll

  git add -A
  if git diff --cached --quiet; then
    echo "No changes to publish for '${TARGET:-/}'."
    exit 0
  fi
  git commit --quiet -m "${COMMIT_MESSAGE:-Deploy site for $BRANCH}"

  if git push --quiet "$REMOTE" "HEAD:refs/heads/$PAGES_BRANCH"; then
    echo "Published '$BRANCH' to ${TARGET:-site root} on $PAGES_BRANCH."
    exit 0
  fi

  if [ "$attempt" -ge "$max" ]; then
    echo "error: could not push to $PAGES_BRANCH after $max attempts" >&2
    exit 1
  fi
  echo "Push raced with another deploy (attempt $attempt/$max). Retrying…"
  cd - >/dev/null
  git worktree remove --force "$WORK/pages" >/dev/null 2>&1 || true
  git branch -D "$TMP_BRANCH" >/dev/null 2>&1 || true
  attempt=$((attempt + 1))
  sleep $((RANDOM % 4 + attempt))
done
