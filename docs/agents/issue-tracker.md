# GitHub issue tracker

Issues and specs live in GitHub Issues for `nicelion/sis-toolkit`. Use `gh` from this checkout. Before creating the first issue in a session, verify the target with `gh repo view --json nameWithOwner`.

## Ticket operations

- Publish a ticket or spec with `gh issue create --title "<title>" --body-file <path>`.
- Fetch a ticket with `gh issue view <number> --json number,title,body,labels,comments`.
- List tickets with `gh issue list` and the relevant `--state` and `--label` filters.
- Apply or remove a label with `gh issue edit <number> --add-label "<label>"` or `--remove-label "<label>"`.
- Add a comment with `gh issue comment <number> --body-file <path>`. To close a ticket with an explanation, post the comment first, then run `gh issue close <number>`.

## Issue relationships

- Look up an issue's database ID with `gh api 'repos/{owner}/{repo}/issues/<number>' --jq .id`.
- Attach a child with `gh api --method POST 'repos/{owner}/{repo}/issues/<parent>/sub_issues' -F sub_issue_id=<child-db-id>`. If sub-issues are unavailable, add the child to the parent's task list and put `Part of #<parent>` at the top of the child body.
- Add a blocker with `gh api --method POST 'repos/{owner}/{repo}/issues/<child>/dependencies/blocked_by' -F issue_id=<blocker-db-id>`. If native dependencies are unavailable, put `Blocked by: #<number>` at the top of the child body.
- Check `.issue_dependencies_summary.blocked_by` on the child issue. A ticket is ready when all its blockers are closed. For tickets with a `Blocked by` line, check each referenced issue.

## Pull requests as a triage surface

**PRs as a request surface: no.**

If enabled later, use `gh pr view`, `gh pr diff`, and `gh pr list` to inspect external PRs. Apply the issue triage states with `gh pr edit`. Issues and PRs share a number space, so resolve an ambiguous number before acting.

## Wayfinding

- Use a `wayfinder:map` issue for notes, decisions, and open questions. File tickets as its children and label each `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`, or `wayfinder:task`.
- Pick the first open child in map order with no assignee and no open blockers. Claim it with `gh issue edit <number> --add-assignee @me`.
- Resolve a ticket by posting the answer, closing the ticket, and adding a short decision and issue link to the map.
