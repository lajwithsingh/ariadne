# Publish Ariadne

Run these checks with Node 22 in a clean checkout before recording or
publishing. Set `ARIADNE_DATA` to the local data directory if it is outside
the checkout. The Pages workflow serves the committed registry slice of 500 real trials.
The same slice is what the recording uses. [Data setup](../DATA.md) · [Recording script](video-script.md)

```powershell
npm.cmd ci
```

```powershell
$env:ARIADNE_REAL_MESH = '1'
npm.cmd run check
```

```powershell
npm.cmd run results:check
```

On a machine without Playwright’s Chromium build, install it before running
the browser suites.

```powershell
npx.cmd --no-install playwright install chromium
```

```powershell
npm.cmd run test:e2e
```

```powershell
$env:ARIADNE_REGISTRY_TEST = '1'
npx.cmd --no-install playwright test --workers=1
```

The historical suite measures each viewport in a fresh Chromium context with
an empty service worker and HTTP cache, running serially against localhost
without network or CPU throttling. The timer runs from navigation start to
the first rendered trial card. The same suite scans all four screens with axe,
checks horizontal overflow, and counts printed pages. Its generated report is
`results/registry-demo-2021.json`. Run it without other CPU-intensive jobs for
a comparable timing. Its measurements vary by host.

```powershell
npm.cmd run demo
```

The deterministic replay runs the synthetic agent and chatbot fixtures. Run
`npm.cmd run agent -- --mock` and `npm.cmd run claims -- --mock` to replay
them separately. The historical compiler report was reproduced from the
original cache and original evaluator at `cd96ef1`. In a separate checkout
of that revision, point `ARIADNE_DATA` at the prepared data and original
cache, then use the score-only command below. Keep this report separate from
the current deterministic benchmark.

```powershell
$historic = Get-Content results/compiler-v2-2021.json -Raw | ConvertFrom-Json
npm.cmd run compile -- --cohort --score --provider $historic.provider --prompt-hash $historic.identity.promptHash
```

The browser package includes the Relate release's own third-party notices.
[Packaged notices](../web/licenses/NOTICE.txt) · [Relate release notices](https://github.com/relatedb/relate/blob/v1.6.0/THIRDPARTY-NOTICES.md)

## Publish the repository

1. From the repository root, run `git status --short` and `git ls-files -- .env data web/data/seed.json web/data/registry-aura.json`. This command should print nothing. `web/data/registry-2021.json` is meant to be committed. Review the committed changes with `git log --oneline -10`. Check the Git author metadata and audit documents you intend to make public.
2. Open [New repository on GitHub](https://github.com/new). Select your account, enter `ariadne`, choose **Public**, leave the initialization options unchecked, and click **Create repository**. Copy the HTTPS URL from **Quick setup**. [GitHub repository instructions](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository)
3. In PowerShell at the Ariadne repository root, paste the URL when prompted and push the committed branch as `main`.

```powershell
$repoUrl = Read-Host 'Paste the new repository HTTPS URL'
```

```powershell
git push $repoUrl HEAD:refs/heads/main
```

4. Open the new GitHub repository and verify it shows the submitted README and commits. Copy the public repository URL for Devpost.

## Publish the live demo

1. In the GitHub repository, open **Settings → Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**. [GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
2. Open **Actions → Publish demo → Run workflow**, select `main`, then click **Run workflow**. When both jobs succeed, open the URL on the **deploy** job or **Settings → Pages**. The workflow publishes the real registry slice, local assets, and dependency notices under `licenses/`. [GitHub Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
3. In an incognito window, open that URL, click **Sample case 1**, then open **Exercise after breast cancer**. Verify the evidence panel opens and the address is the public Pages URL. Copy it for Devpost.
4. Use the Devpost draft for the project description and upload the separately recorded local walkthrough. Put the public GitHub and Pages URLs into the appropriate submission fields. Check the preview and submit the form. [Devpost draft](devpost.md)

## Attach the local graph release

From the committed submission checkout, run:

```powershell
npm.cmd run release
```

The command prints a new `build/release-*` folder with `ariadne-fixtures.rl`, `manifest.json`, `SHA256SUMS` and `sbom.cdx.json`. The database contains the public synthetic fixture graph. The manifest records the source file, Git revision and artifact fingerprints.

On GitHub, open **Releases → Draft a new release**. Choose the submitted branch as the target, create the `v0.1.0` tag, attach the four files, then publish the release. [GitHub release instructions](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)

## Held-out benchmark

If you approve the held-out run, use Node 22 and the prepared local dataset. Run the freeze on the final source and weights, then run the held-out benchmark once.

```powershell
npm.cmd run bench -- --freeze
```

```powershell
npm.cmd run bench -- --split 2022
```

The report is written to `results/2022.json` and `results/2022.md`.
