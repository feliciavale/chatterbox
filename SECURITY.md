# Security policy

Chatter Box is a personal portfolio project. It is not run as a public service, but security
reports about the code, the Docker images or the CI pipeline are welcome.

## Supported versions

Only the latest code on the `main` branch, and the images built from it
(`ghcr.io/feliciavale/chatterbox-chat-api` and `ghcr.io/feliciavale/chatterbox-frontend`
with the `latest` tag), receive fixes.

## Reporting a vulnerability

Please report security problems privately, not in a public issue or pull request.

1. **Preferred:** open the repository's **Security** tab and click **Report a vulnerability**.
   Only the maintainer can see the report.
2. **Or email** valerinlily17@gmail.com with "Chatter Box security" in the subject.

It helps to include:

- What the problem is and what an attacker could do with it
- Steps to reproduce it, or a short proof of concept
- The commit or image tag you tested

## What happens next

This project is maintained by one person in their own time, so replies are best effort.
You will get an answer once the report has been read, and an update when a fix is released.
If you would like to be credited, say so in the report.

## How the project checks itself

- Every push is linted, tested and built in GitHub Actions, and both Docker images are scanned
  with Trivy. The build fails on HIGH or CRITICAL issues that have a fix.
- Dependabot proposes dependency updates every week and raises alerts for known vulnerabilities.
- GitHub secret scanning watches for passwords, keys and tokens committed by mistake.
