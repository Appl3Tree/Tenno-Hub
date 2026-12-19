# Account validation reconciliation

## Test discovery

The complete current non-optimizer command passed 1,170 tests in 76 files. The preceding `src`-only discovery found 1,138 in 68 files. The complete run includes 29 tests in seven `scripts` files, one new exact-event regression and two synthetic storage-scope tests. The prior 1,143/74 result was recorded by a dot-only reporter and has no saved name-level discovery snapshot. Thus its five-test difference from the earlier `src` count cannot be attributed to five specific deleted tests. No tracked test files are deleted. Current and merge-base discovery were compared by full name. Names changed across independent Build Planner work, so a title change alone does not establish lost coverage.

The clean merge base `c7d80574715104bc2e62924e1caff46857488493` passed 640 non-optimizer tests in 52 files. Current and base use the same Vitest executable, dependency installation and worker setting. The two trees contain substantially different features, so their test totals are not directly comparable as account coverage.

## Lint

The full merge-base lint reported 885 errors and 19 warnings. The post-correction comparison reported 835 errors and 13 warnings. Comparing diagnostic messages by file, rule and severity found zero added and 56 removed diagnostics. Remaining inherited diagnostics are listed in [the lint comparison](account-lint-baseline.md).
