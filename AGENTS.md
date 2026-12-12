# Repository Agent Instructions

## GitHub progress rule

After completing a meaningful project milestone, publish the progress to GitHub.
Examples include a working implementation step, a passing focused test, a
resolved bug, or an otherwise stable and reviewable change.

- Commit and push only completed work from the current task.
- Before committing, review `git status`, the diff, and run the smallest relevant
  validation for the changed code.
- Commit only explicit files changed for the current task. Never include pre-existing
  unrelated changes or accidentally stage an entire worktree.
- Do not commit `.env`, `.env.*`, credentials, secrets, private keys, tokens,
  generated build output, data folders, virtual environments, caches, or other
  files excluded by the repository `.gitignore`.
- Keep commits atomic and descriptive. Use a conventional commit subject when
  practical, and include this trailer:
  `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`
- Push the current feature branch to `origin`. Do not use force-push or amend an
  existing commit.
- If the branch or remote has diverged, stop and ask the user before rebasing,
  resetting, merging, or choosing a non-standard push.
- If authentication, validation, or repository safety prevents a commit or push,
  report the exact blocker and leave the worktree intact. Do not silently claim
  that progress was published.

