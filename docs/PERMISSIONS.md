# Permissions

| Permission | Why Nuvo needs it |
|---|---|
| `storage` | Settings, block list, expiring cache, statistics, and per-tab status |
| `webNavigation` | Learn when a page starts and finishes loading (and SPA route changes), so it can be scanned |
| `declarativeNetRequest` | Stop dangerous and Focus-blocked sites before they load |
| `alarms` | Expire the cache, temporary overrides, blocks and Focus sessions |
| Host access `http://*/*`, `https://*/*` | Read the **address** of each page you open and apply blocking. Page content is never read or changed |

Nuvo has no content scripts, no `tabs`, `history`, `cookies`, `scripting` or `webRequest` permission, and no `web_accessible_resources`. An automated test checks that the service worker only uses APIs covered by these permissions.
