# ⚡ gitpulse

A local-first, cross-platform Git GUI and Merge/Pull Request notification center with a GitKraken-inspired dark UI.

## Features
- **GitKraken-style Commit Graph**: Multi-lane SVG commit DAG, branch/tag/stash sidebar, staging & inline diff inspector.
- **GitLab & GitHub Integration**: Connect personal or company accounts (including self-hosted GitLab & GitHub Enterprise).
- **MR / PR Workflows**: Create MRs/PRs from any branch, tag reviewers with member autocomplete, approve, comment, and merge.
- **Real-time Local Notifications**: Native OS alerts (Fedora `libnotify`, macOS Notification Center, mobile notifications) when MRs are reviewed, approved, have changes requested, or are **ready to merge**.
- **Lightweight Desktop**: Destroy-on-close Electron tray daemon (~30–50 MB idle RAM) + native `git` CLI.
- **Mobile Companion**: React Native (Expo) app sharing `packages/core`.

## Quick Start
```bash
bun install
bun test
bun run dev:desktop
```
