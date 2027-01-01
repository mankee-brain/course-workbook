# MankeeBrain course workbook

A plain Astro generator for a student's course website. The home page shows progress, completed lessons and the course outline. Each completed lesson has a permanent link based on its ID, even when the author changes the order.

## Build a workbook

Use Node.js 24 and npm. Run these commands in the generator checkout. Point `COURSE_DIR` at the student backup that contains `course.yaml`.

```sh
npm ci
COURSE_DIR="../student-course" WORKBOOK_REPOSITORY="student/course" npm run build
```

The result is a static website in `dist/`. All URLs for pages, assets and downloads are relative, so the same output works under a GitHub Pages project path or at the root of a domain. No base URL or GitHub token is required.

| Environment variable  | Purpose                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `COURSE_DIR`          | Required. Path to the student checkout. Relative paths start at the generator directory.                                       |
| `WORKBOOK_REPOSITORY` | The student's GitHub `owner/repo`. Defaults to `GITHUB_REPOSITORY` in Actions. Without either value the GitHub link is hidden. |
| `WORKBOOK_OWNER`      | Optional display name in the header. Defaults to the repository owner.                                                         |
| `INCLUDE_NOTES`       | Only the exact value `true` includes notes. Omitted by default.                                                                |

## Connect the app

The app and the student's workflow own publishing. Keep the workflow manual and get explicit consent before including notes. The website is public even when the student repository is private. Whether GitHub publishes from a private repository depends on the owner's plan, so the app lets GitHub decide. The generator runs offline after installation and cannot check repository visibility.

1. Check out the student backup and this generator at its `v1` tag in separate directories.
2. Run `npm ci` in the generator directory. Use the generator's `package-lock.json` for npm caching.
3. Restore the generator's `.workbook-cache/` from the last trusted build of the same workbook and notes setting.
4. Run `npm run build` in the generator directory with the environment above. For example, with sibling directories named `generator` and `student`, set `COURSE_DIR=../student`.
5. Save `.workbook-cache/` under a new cache key. Deploy only the generator's `dist/` directory.

Use a unique cache key for each run and a restore prefix scoped to the student repository, generator revision and notes setting. The cache contains rendered HTML, including notes if enabled. Keep the cache outside the public site.

On a warm build, the generator renders only pages whose inputs changed. It assembles a complete site from those pages and cached HTML. Finishing a lesson updates the home page and the shared navigation without rebuilding earlier lessons. Withdrawn pages and their unused media disappear from the next output. The deployment workflow still receives the full site.

## What appears on the website

- The course overview comes from `about.md`. A leading local cover image takes precedence over the light and dark Red Ink banners.
- Only lessons listed in `course.yaml` appear. Drafts are excluded. Unfinished lessons show their title and status without a lesson page.
- A matching `solutions/<id>/progress.json` needs at least one passing attempt. Programming lessons use the student's saved file with the starter's filename. Terminal lessons show the lesson and completion status. No code, setup scripts or tests from the course run during the build.
- Quizzes use saved selections and the app's check fingerprints. Changed selections are marked as unchecked. Typing lessons show the practice code and speed targets.
- When enabled, notes come from `solutions/<id>/notes.md`. Long notes open in a reader with heading navigation. Programming notes can be compared with the student's answer.
- Shiki highlights code at build time. Mermaid runs in the reader's browser on pages that contain diagrams. The site serves its own scripts, JetBrains Mono, icons and course media.

**Publishing is public.** Hiding drafts, notes or incomplete work on the website does not make files in a public GitHub repository private.

## Development

`npm test` runs the course reader, Markdown, quiz and incremental build tests against temporary fixtures. `npm run format` formats the source. Generated pages, the cache and student data stay out of version control.

## Release

The app builds every student's website with the commit the `v1` tag points at. Commits on `main` reach nobody until they are released. A release is a new version tag plus moving `v1` to it. Replace `v1.0.1` with the next version:

```sh
git tag v1.0.1 && git tag -f v1 && git push origin v1.0.1 && git push -f origin v1
```

Students get the release the next time they publish. No app release is needed.
