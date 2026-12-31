# Network setup

Wholesale Manager runs entirely on the shop's own Wi-Fi. No internet connection
is required at any point - not for the server, not for the phones.

## 1. How the network is used

```
Phones / laptops  ──Wi-Fi──>  Shop router  ──Wi-Fi──>  Shop computer
                                                    ├─ Express API   (port 3000)
                                                    └─ PostgreSQL    (port 5432, localhost only)
```

| Port | Service   | Reachable from the LAN? |
| ---- | --------- | ------------------------ |
| 3000 | API + web | **Yes** - this is the app  |
| 5432 | PostgreSQL| **No** - localhost only    |

Phones never speak to PostgreSQL. They only ever talk to the API.

## 2. Give the shop computer a static address

A dynamic address changes when the router reboots, which breaks the URL staff
have bookmarked and invalidates the HTTPS certificate.

**In the router (preferred):**

1. Open the router admin page (usually `http://192.168.1.1`).
2. Find *DHCP settings* / *Address reservation* / *Static IP*.
3. Reserve the shop computer's MAC address for `192.168.1.10`.

**In Windows (if the router cannot do it):**

```powershell
New-NetIPAddress -InterfaceAlias "Wi-Fi" -IPAddress 192.168.1.10 -PrefixLength 24
New-NetRoute -DestinationPrefix "0.0.0.0/0" -InterfaceAlias "Wi-Fi" -NextHop 192.168.1.1
```

Then set the address statically in the router's DHCP range so it is not handed
to another device.

## 3. Find the address to share

```powershell
cd installer\network
.\get-lan-address.ps1
```

Share this URL with staff:

```
http://192.168.1.10:3000     (development / plain HTTP)
https://192.168.1.10:3000    (production, after step 5)
```

## 4. Firewall

```powershell
cd installer\network
.\configure-firewall.ps1 -Port 3000
```

This allows inbound TCP 3000 from the local subnet only and blocks inbound
TCP 5432 from any remote network.

Make sure the Windows network profile is **Private**, otherwise the rules do
not apply:

```powershell
Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private
```

## 5. Enable local HTTPS (needed for the PWA)

Service workers and offline caching require a secure context. `http://192.168.x.x`
is not one, so the installation uses a self-signed certificate for the shop
computer's LAN address.

```powershell
cd installer\certificates
.\generate-certificate.ps1 -Hosts localhost,127.0.0.1,192.168.1.10
```

Then configure the server:

```dotenv
SSL_KEY_PATH=C:\WholesaleManager\installer\certificates\wholesale-manager.key
SSL_CERT_PATH=C:\WholesaleManager\installer\certificates\wholesale-manager.crt
COOKIE_SECURE=true
```

The server detects both variables and switches to HTTPS automatically.

### Trust the certificate on each phone

| Platform | Steps                                                                                                     |
| -------- | ---------------------------------------------------------------------------------------------------------- |
| Android  | Copy the `.crt` to the phone → Settings → Security → Encryption & credentials → *Install a certificate* → **CA certificate** |
| iOS      | Install the profile, then Settings → General → About → *Certificate Trust Settings* → enable it              |

After trusting, `https://192.168.1.10:3000` must load without a browser warning.

## 6. Verify the installation

From any other device on the same Wi-Fi:

```powershell
cd installer\network
.\test-connection.ps1 -ServerAddress 192.168.1.10
```

Expected output:

```
[1/3] API health endpoint...
      OK - service wholesale-manager-api, database up
[2/3] Public shop configuration...
      OK - Muzamil Wholesale Shop, Larkana
[3/3] PostgreSQL exposure check (must be blocked)...
      OK - port 5432 is not reachable from the LAN
```

**If step 3 reports the port is reachable, the database is exposed. Fix
`listen_addresses` in `postgresql.conf` before using the system** - see
`docs/database.md` section 3.

## 7. Install the app on a phone

1. Connect the phone to the shop Wi-Fi.
2. Open `https://192.168.1.10:3000` in the browser.
3. Android Chrome: menu → *Add to Home screen*.
   iOS Safari: *Share* → *Add to Home Screen*.
4. Launch from the home screen icon. The app opens in standalone mode, works
   offline, and reconnects automatically when the network is available.

> The first launch must happen while connected to the shop Wi-Fi so the
> service worker can cache the application shell.

## 8. Router recommendations

- Use **WPA2-PSK or WPA3** with a password only the staff know.
- **Do not** enable "AP isolation" or "client isolation" - it would block the
  phones from reaching the shop computer.
- **Do** enable it for guest networks, so visitors cannot reach the shop
  system.
- Keep the router's firmware updated.
- A dedicated SSID for the shop devices is optional but helps keep the shop
  system off a guest network that may be switched off at night.

## 9. Troubleshooting

| Symptom                              | Cause                                              | Fix                                                     |
| ------------------------------------ | -------------------------------------------------- | ------------------------------------------------------- |
| Phone cannot open the URL            | Different Wi-Fi network, or client isolation       | Confirm both devices are on the same SSID              |
| `ERR_CERT_AUTHORITY_INVALID`         | The certificate is not trusted on the phone        | Install and trust `wholesale-manager.crt` on the phone |
| "Cannot reach the server" in the app | The API service is stopped                         | `Get-Service WholesaleManager` then `Start-Service`    |
| App works but shows "Offline"         | The service worker is serving a stale shell        | Reload once while online; the banner clears            |
| Port 5432 reachable from the LAN     | `postgresql.conf` still listens on all interfaces  | Set `listen_addresses = 'localhost'` and restart       |
| Login returns "Too many sign-in attempts" | The rate limiter tripped after 20 failures    | Wait 15 minutes, or restart the service                 |

## 10. What does not need the internet

| Feature                      | Needs internet? |
| ---------------------------- | --------------- |
| Signing in                   | No              |
| Dashboard, products, sales   | No              |
| Recording a sale              | No              |
| Installing the PWA            | No              |
| Real-time updates between devices | No          |
| HTTPS certificate            | No (self-signed, generated locally) |
| Software updates             | Yes, and only manually when the shop owner chooses to apply them |
