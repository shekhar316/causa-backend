#!/usr/bin/env bash
# Print a URL- and path-safe slug for a git branch name.  feature/Foo_Bar -> feature-foo-bar
printf '%s' "${1:?usage: slugify.sh <branch-name>}" | tr '[:upper:]' '[:lower:]' | sed -E 's#[/_ ]+#-#g; s#[^a-z0-9.-]+#-#g; s#-+#-#g; s#^-|-$##g'
