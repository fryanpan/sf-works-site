# Contributing

Thanks for helping. Corrections to our data or math are the most useful thing you can send.

- **Found a wrong number?** [Open an issue](https://github.com/fryanpan/sf-works-site/issues). Say which page, what it says, and the source that says otherwise.
- **Want to fix something?** Open a pull request. The [guide to Part 1](docs/part-1.md) shows which script makes which chart.
- **Found a security problem?** See [SECURITY.md](SECURITY.md).

## Before you open a pull request

1. Follow [Getting started](README.md#getting-started), then run `npm run check` in `site/`.
2. If you fixed a mistake, add a test that would've caught it.
3. Change the script, not the file it writes. The next run overwrites the file.
4. If you added a dataset, say where it's from and what license it has in [docs/data-licenses.md](docs/data-licenses.md), and list it in [datapackage.json](datapackage.json).
5. Leave out personal information, like private email addresses.

GitHub also runs these checks, and a few more, on every pull request.

By contributing, you agree to share your work under this project's [license](README.md#license).
