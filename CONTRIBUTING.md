# Contributing

Thank you for helping improve structured-data-check. Clone the repository, then work from its root. You need Node.js 20 or newer; there are no dependencies to install.

Run the CLI against a page or site:

```sh
node bin/structured-data-check.js --page https://example.com/article
```

Run the test suite with:

```sh
npm test
```

The tests use local servers and mocks, and never access the real internet. CI runs the tests on Node.js 20, 22 and 24. Please run the tests before opening a pull request and include tests for the behaviour you change.

Use ES modules, two-space indentation, single quotes, semicolons and UK spelling. Follow the existing code where it gives a more specific example. Keep pull requests small and focused so they are easier to review.

Use example.com in examples. Do not include credentials or private site details in code, tests, documentation or pull requests. If you find a security issue, follow [SECURITY.md](SECURITY.md).
