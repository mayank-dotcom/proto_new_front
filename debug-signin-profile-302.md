# Debug Session: signin-profile-302

Status: OPEN

Symptom:
- After extension sign-in, profile fetch fails with `HTTP 302` and an HTML redirect page.

Initial hypotheses:
- The extension is calling the wrong backend host for profile fetch.
- `claw.serverUrl` is configured to a non-API origin that redirects to a bare IP/http endpoint.
- The backend/proxy redirects unauthenticated or malformed profile requests instead of returning JSON.
- Source and built `dist` code have mismatched defaults, so the running extension uses stale URLs.

Files of interest:
- `claw-code-extension/src/backend/client.js`
- `claw-code-extension/src/extension.js`
- `claw-code-extension/package.json`

Next steps:
- Trace actual profile URL construction in source and built output.
- Verify default and configured backend/frontend URLs.
- Add instrumentation before any logic fix if runtime confirmation is needed.
