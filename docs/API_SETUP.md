# Optional: Google Safe Browsing key

Nuvo works without a key (on-device scan, hollow green tick). A key lets Google confirm sites, which earns the **solid green tick** and catches threats Nuvo cannot see on its own.

## Get a key

1. Open Google Cloud Console and sign in. Create or pick a project.
2. **APIs & Services > Library**, search for **Safe Browsing API**, click **Enable**.
3. **APIs & Services > Credentials > Create credentials > API key**, copy it.
4. Recommended: edit the key and, under **API restrictions**, restrict it to **Safe Browsing API**.
5. In Nuvo: click the shield > Settings > "Full verification with Google" > paste the key > **Save key**.

## What happens when you save

Nuvo tests the key with one harmless lookup of `https://www.google.com/`.

| Result | What you see |
|---|---|
| Works | "Key works." Open tabs are re-scanned |
| Google says invalid (HTTP 400) | Rejected and **not stored**: "Google says this key isn't valid" |
| Google refuses (HTTP 403) | Rejected: check that the API is enabled and the key's restrictions |
| Google unreachable | Key kept, marked unconfirmed, checked again on your next page visit |

If a stored key stops working later, pages fall back to the hollow tick and Settings says so.

## Limits, cost, rules

- Free for **non-commercial** use. For a commercial product use Google Web Risk instead.
- Google applies its own quota (see your project). Nuvo adds its own caps: 30 lookups per minute, 1,000 per day, and Google's back-off rule after failures.
- Warning pages show "Advisory provided by Google" when Google was the source.
- Terms and quotas change. Check Google's current pages. Whether Google asks for billing setup was not verified.
- The key is stored only on your device and is never part of the extension files.
