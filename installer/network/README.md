# Network configuration helper

This folder holds scripts that inspect and configure the shop computer for
local network use.

## `get-lan-address.ps1`

Prints the IPv4 addresses of the shop computer so the correct URL can be
shared with staff phones. The address should be assigned as a **static**
(DHCP reservation) address on the Wi-Fi router.

## `test-connection.ps1`

Checks, from another device on the same Wi-Fi, that:

- the shop server responds on the API health endpoint,
- the port is reachable from outside the shop computer,
- the database port (5432) is **not** exposed to the LAN.

The last check is a safety requirement: PostgreSQL must only be reachable from
the shop computer itself.

## Firewall rule

The Windows Firewall must allow inbound traffic on the API port from the local
subnet only. `configure-firewall.ps1` creates that rule and explicitly blocks
PostgreSQL from the LAN.
