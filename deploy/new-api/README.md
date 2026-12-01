# Guangbo New API operations

Production uses the `guangbo-new-api` Compose project in `/opt/guangbo-new-api`. The New API image is pinned to the official release and digest in `.env.example`. PostgreSQL and Redis are private to the project network and persist in named volumes. The only published port is `127.0.0.1:3030`.

From the deployment directory, use `sudo sh run-compose.sh ps` or `sudo sh run-compose.sh up -d --wait`. `.env` defines root-owned secret file paths, which the wrapper resolves at runtime. Keep the contents of `private/` on the server with restrictive permissions. PostgreSQL reads its password from a mounted secret. Redis reads a mounted ACL with the SHA-256 digest of its password. The bootstrap administrator login is stored separately in `private/admin-username` and `private/admin-password`.

The 1Panel API site's `proxy/root.conf` is installed from `openresty/root.conf`, with `guangbo-upstream.inc` next to it and the WebSocket map in OpenResty's `http.d`. The two files in `bridge/` are served from the API site directory at `/guangbo-account-bridge/`. Validate OpenResty configuration before a reload. The public setup endpoint permits reads only. Run `bootstrap.py` from the Compose deployment directory on the server to perform initial setup through loopback.

The initial proxy backup is `/opt/1panel/www/sites/api.lightwavetech.cn/proxy/root.conf.bak.new-api-20261201`. To restore the original API virtual-host behavior, copy that backup over `proxy/root.conf`, check with `sudo docker exec openresty openresty -t`, then reload with `sudo docker exec openresty openresty -s reload`. The extra map and include are safe to leave in place during rollback. Keep the setup write guard active if the database is being initialized.

The website account integration depends on the native New API auth contract of this pinned version. For an upgrade, verify registration, login, summary, and logout on both origins before promoting the new image. The account summary is sent to the canonical website origin, and dashboard credentials remain on the API origin.
