# Releasing

Maintainer runbook. Publishing is triggered by creating a GitHub Release in the web UI; nothing runs from a laptop.

## Who can release

- Creating a GitHub Release requires **write** access to this repository.
- `.github/workflows/publish.yml` only runs for Releases created in this repository (forks cannot trigger it).
- npm authenticates the workflow via trusted publishing (OIDC): the `@jaeungkim/gantt-chart` package is bound to `jaeungkim/gantt-chart` + workflow file `publish.yml`. No npm token exists anywhere.
- Optional hardening: a tag ruleset on `v*` restricting create/update/delete to repository admins means even collaborators with write access cannot cut a release. If a second maintainer joins, add a GitHub Environment `npm` with a required reviewer, add `environment: npm` to the `publish` job in `publish.yml`, and set "Environment name" to `npm` in the npm trusted-publisher config — both sides must match.

## One-time setup (web UI, no CLI)

### npmjs.com

1. Account → Two-Factor Authentication: enabled.
2. Package `@jaeungkim/gantt-chart` → Settings → Trusted Publisher → GitHub Actions:
   - Organization or user: `jaeungkim`
   - Repository: `gantt-chart`
   - Workflow filename: `publish.yml` (filename only, with extension, case-sensitive)
   - Environment name: leave blank
   - Allowed actions: `npm publish`

   npm does not validate this on save; a typo shows up as `E404` / `ENEEDAUTH` at publish time.
3. After the first successful OIDC publish: Settings → Publishing access → "Require two-factor authentication and disallow tokens", then revoke any leftover automation tokens.

### GitHub

1. Settings → Advanced Security → Private vulnerability reporting → Enable (SECURITY.md links to it).
2. Settings → General → Pull Requests: only "Allow squash merging"; default commit message "Pull request title"; "Automatically delete head branches".
3. Settings → Rules → Rulesets → New branch ruleset `main`, target = default branch:
   - Restrict deletions, Block force pushes
   - Require a pull request before merging (0 approvals)
   - Require status checks to pass → `build` (from the CI workflow)
   - No bypass list. Every change, including the maintainer's, goes through a PR — auto-generated release notes only see merged PRs.
4. Optional: New tag ruleset, target `v*`: Restrict creations / updates / deletions; bypass = Repository admin.
5. Issues → Labels → New label:
   - `breaking` `#b60205` — "Changes the public API or behavior; bumps the major version"
   - `skip-changelog` `#cfd3d7` — "Hide from release notes (CI, tooling, release chores)"
6. Repo home page → About (gear icon): website `https://gantt.jaeungkim.com`, topics `react gantt gantt-chart timeline typescript`.
7. Settings → Actions → General → Workflow permissions: check "Allow GitHub Actions to create and approve pull requests". The `Refresh lockfile` workflow opens its PR with the built-in token.

## Cutting a release (example: 1.8.0)

The `/release` Claude Code command (a maintainer-side file in `~/.claude/commands/`) runs this section end to end, deriving the bump from the merged PR titles or taking one as an argument. The steps below are what it does, and the fallback when doing it by hand.

1. Version bump PR:

   ```bash
   git switch main && git pull
   git switch -c release/v1.8.0
   pnpm version minor --no-git-tag-version   # patch / minor / major; a breaking change bumps major
   git commit -am "chore: release v1.8.0"
   git push -u origin release/v1.8.0
   ```

   Open the PR (the `release/` prefix auto-labels it `skip-changelog`), wait for CI, squash-merge.

2. GitHub → Releases → **Draft a new release**:
   - Choose a tag: type `v1.8.0` → "Create new tag on publish", target `main`
   - Release title: `v1.8.0`
   - Click **Generate release notes** (sections come from `.github/release.yml`; edit freely)
   - **Publish release**

3. The `Publish` workflow runs: checks the tag matches `package.json` `version`, builds, `npm publish` with OIDC. Provenance is attached automatically.

4. Verify <https://www.npmjs.com/package/@jaeungkim/gantt-chart> shows the new version with the provenance badge.

## Dependencies

| What | How it updates |
|---|---|
| Security fixes | Dependabot opens one grouped PR. Merge it soon: while it is open, Dependabot opens no PR for later advisories. |
| Minor and patch versions, direct and transitive | The `Refresh lockfile` workflow opens one PR on the 1st of each month. Run it early from Actions → Refresh lockfile → Run workflow. |
| GitHub Actions | Dependabot opens a weekly PR, 7 days after a release. |
| Major versions, TypeScript minors, `@types/node` majors | By hand. TypeScript is held by its `~` range, and `@types/node` follows the Node version the code runs on. |
| `peerDependencies` | By hand. Changing them changes what users can install. |

- GitHub holds CI on the refresh PR until someone with write access clicks **Approve workflows to run**, because the built-in token opened it.
- GitHub turns the schedule off after 60 days without repository activity. Turn it back on from the workflow's page in Actions.
- `zustand` and `dayjs` are bundled into `dist/`, with their licenses in `dist/THIRD-PARTY-LICENSES.md`, so check the playground when the refresh PR moves either one.
- `pnpm-workspace.yaml` blocks versions less than a day old. To take a fix sooner, add it to `minimumReleaseAgeExclude` as `name@version`.
- When an advisory is held back by a parent's range, add a `pnpm.overrides` entry in `package.json`, and remove it once the parent catches up.

## If something fails

- Tag/version mismatch: the workflow fails before publishing. Delete the Release and tag, fix, redo step 2.
- npm `E404` / `ENEEDAUTH`: trusted-publisher config mismatch (owner, repo, filename, environment; case-sensitive). Fix on npmjs.com, then Actions → the failed run → Re-run all jobs.
- `EPUBLISHCONFLICT`: that version is already on npm. Nothing to do.
- Publish succeeded but the Release body needs a fix: edit the Release in the UI; it does not re-trigger the workflow (only `published` does).
