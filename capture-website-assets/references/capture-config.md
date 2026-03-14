# Capture Config

Use a JSON file with `--config <path>` when the generic popup and chat cleanup is not enough.

## Shape

```json
{
  "blockRequestPatterns": ["intercom", "drift"],
  "hideSelectors": ["#hubspot-messages-iframe-container", ".custom-cookie-banner"],
  "clickSelectors": ["#onetrust-accept-btn-handler", ".newsletter-modal button[aria-label='Close']"],
  "waitForSelectors": ["main", "[data-ready='true']"],
  "waitForTimeoutMs": 1500
}
```

## Fields

- `blockRequestPatterns`: Array of substrings matched against request URLs before navigation. Matching requests are aborted.
- `hideSelectors`: Array of selectors removed from the page before capture.
- `clickSelectors`: Array of selectors clicked before cleanup finishes. Use for consent buttons or modal close controls.
- `waitForSelectors`: Array of selectors that must appear before capture continues.
- `waitForTimeoutMs`: Extra wait after the standard load and scroll workflow.

## Notes

- Prefer precise selectors over broad class-name fragments when you know the target site.
- Use request blocking for chat providers or third-party widgets that reinsert themselves after DOM cleanup.
- If a site needs login or authenticated content, this skill is the wrong default because it intentionally avoids the user's active browser session and persistent profile.
