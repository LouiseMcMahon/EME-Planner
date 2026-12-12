# Start the EME Planner backend for use behind a tunnel (Tailscale Serve / Cloudflare Tunnel).
# Listens on this PC only (127.0.0.1); the tunnel is the only way in from outside.
$env:HOST = '127.0.0.1'
$env:PORT = '8788'
$env:EME_TRUST_PROXY = '1'
Set-Location $PSScriptRoot
node server/server.js
