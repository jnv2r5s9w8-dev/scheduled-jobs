# Scheduled jobs

Every 15 minutes, if the desktop copy of a web app isn't open, this opens the app in a hidden browser and lets it run its background jobs (its emails and texts), then closes. While the desktop copy is open, it stands back.

No data is kept here, and the run log shows only counts.

Secrets (Settings › Secrets and variables › Actions): `SITE_URL`, `STANDIN_EMAIL`, `STANDIN_PASSWORD`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `TEXTBEE_KEY`.
