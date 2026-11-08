# Incident Memory (Forge app)

This folder is the Forge app. See the [project README](../README.md) for what it does, how it works and how to install it, and [docs/TESTING_GUIDE.md](../docs/TESTING_GUIDE.md) for a step-by-step test.

Quick commands (Node.js 22.23.4+ or 24.22.1+, Forge CLI installed and logged in):

```bash
npm install
forge lint
forge deploy -e development --non-interactive
forge install -e development --site <your-site>.atlassian.net -p Jira --non-interactive
forge logs -e development -s 15m
```
